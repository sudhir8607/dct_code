import { NextFunction, Request, Response } from 'express';
import { masterDb } from '../../config/db';
import { AppError } from '../middleware/errorHandler';
import { hashToken } from './password';

/** Log out after this long with no activity. */
export const IDLE_TIMEOUT_MINUTES = Number(process.env.SESSION_IDLE_MINUTES || 30);
/** Every login ends after this long, even if active. */
export const MAX_SESSION_HOURS = Number(process.env.SESSION_MAX_HOURS || 12);

export interface ObjectPermission {
  view: boolean;
  viewAll: boolean;
  create: boolean;
  edit: boolean;
}

export interface AuthUser {
  id: number;
  userId: string;
  name: string;
  profileId: number | null;
  profileName: string | null;
  roleId: number | null;
  roleName: string | null;
  isAdmin: boolean;
  circleId: number | null;
  zoneId: number | null;
  locationId: number | null;
  mustChangePassword: boolean;
  sessionId: number;
  objects: Record<string, ObjectPermission>;
  navigation: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function displayName(u: { first_name?: string; last_name?: string; user_id?: string }): string {
  return [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || String(u.user_id || 'user');
}

export async function loadPermissions(profileId: number | null) {
  const objects: Record<string, ObjectPermission> = {};
  const navigation: string[] = [];
  if (!profileId) return { objects, navigation };
  const [objRows]: any = await masterDb.query(
    'SELECT object_name, can_view, can_view_all, can_create, can_edit FROM profile_object_permissions WHERE profile_id=?',
    [profileId]
  );
  for (const r of objRows) {
    objects[r.object_name] = {
      view: !!r.can_view,
      viewAll: !!r.can_view_all,
      create: !!r.can_create,
      edit: !!r.can_edit,
    };
  }
  const [navRows]: any = await masterDb.query(
    'SELECT module_name FROM profile_navigation_permissions WHERE profile_id=? AND is_accessible=1',
    [profileId]
  );
  for (const r of navRows) navigation.push(r.module_name);
  return { objects, navigation };
}

/** Checks the login token on every request (except the public ones). */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw new AppError(401, 'Please log in');

    const [rows]: any = await masterDb.query(
      `SELECT s.id AS session_id, s.revoked_at,
              TIMESTAMPDIFF(SECOND, s.last_seen_at, NOW()) AS idle_seconds,
              (s.expires_at < NOW()) AS is_expired,
              u.*, p.name AS p_name, p.is_admin AS p_is_admin, r.name AS r_name
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN user_profiles p ON p.id = u.profile_id
         LEFT JOIN user_roles r ON r.id = u.role_id
        WHERE s.token_hash = ?`,
      [hashToken(token)]
    );
    const row = rows[0];
    if (!row || row.revoked_at) throw new AppError(401, 'Session ended, please log in again');
    // Time checks are done by the database clock, so server time zones never matter
    if (Number(row.is_expired)) throw new AppError(401, 'Session expired, please log in again');
    if (Number(row.idle_seconds) > IDLE_TIMEOUT_MINUTES * 60) {
      await masterDb.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE id=?', [row.session_id]);
      throw new AppError(401, 'Logged out after inactivity, please log in again');
    }
    if (!row.is_active || row.locked || row.expired) {
      throw new AppError(401, 'Your account is not active. Contact the administrator.');
    }

    await masterDb.query('UPDATE auth_sessions SET last_seen_at=NOW() WHERE id=?', [row.session_id]);

    const perms = await loadPermissions(row.profile_id);
    req.user = {
      id: row.id,
      userId: row.user_id,
      name: displayName(row),
      profileId: row.profile_id,
      profileName: row.p_name || row.profile_name || null,
      roleId: row.role_id,
      roleName: row.r_name || row.role_name || null,
      isAdmin: !!row.p_is_admin,
      circleId: row.circle_id ?? null,
      zoneId: row.zone_id ?? null,
      locationId: row.location_id ?? null,
      mustChangePassword: !!row.must_change_password,
      sessionId: row.session_id,
      ...perms,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export type Action = 'view' | 'create' | 'edit';

export function can(user: AuthUser | undefined, objectName: string, action: Action): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  const p = user.objects[objectName];
  if (!p) return false;
  if (action === 'view') return p.view || p.viewAll;
  return p[action];
}

/** Blocks the request if the user's profile lacks the right on this screen. */
export function requirePermission(objectName: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const action: Action = req.method === 'GET' ? 'view' : req.method === 'POST' ? 'create' : 'edit';
    if (can(req.user, objectName, action)) return next();
    next(new AppError(403, `You do not have ${action} access to ${objectName}`));
  };
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.isAdmin) return next();
  next(new AppError(403, 'Only an administrator can do this'));
}

/** Name recorded in the change history. */
export function actorOf(req: Request): string {
  return req.user ? `${req.user.name} (${req.user.userId})` : 'system';
}
