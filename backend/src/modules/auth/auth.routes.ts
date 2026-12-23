import { NextFunction, Request, Response, Router } from 'express';
import { masterDb } from '../../config/db';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import {
  displayName,
  IDLE_TIMEOUT_MINUTES,
  MAX_SESSION_HOURS,
  requireAuth,
} from '../../shared/auth/auth.middleware';
import { hashPassword, hashToken, newSessionToken, passwordProblem, verifyPassword } from '../../shared/auth/password';

/** Wrong passwords allowed before the account is locked. */
export const MAX_FAILED_LOGINS = Number(process.env.MAX_FAILED_LOGINS || 5);

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

function meResponse(req: Request) {
  const u = req.user!;
  return {
    id: u.id,
    userId: u.userId,
    name: u.name,
    profileName: u.profileName,
    roleName: u.roleName,
    isAdmin: u.isAdmin,
    mustChangePassword: u.mustChangePassword,
    idleTimeoutMinutes: IDLE_TIMEOUT_MINUTES,
    objects: u.objects,
    navigation: u.navigation,
  };
}

const router = Router();

/** Step 1.2 – Login with user ID and password. Locks after repeated wrong tries. */
router.post(
  '/login',
  wrap(async (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    const password = String(req.body?.password || '');
    if (!userId || !password) throw new AppError(400, 'Enter your user ID and password');

    const [rows]: any = await masterDb.query('SELECT * FROM users WHERE user_id=? LIMIT 1', [userId]);
    const user = rows[0];
    const wrong = new AppError(401, 'Wrong user ID or password');
    if (!user) throw wrong;
    if (user.locked) throw new AppError(423, 'Your account is locked. Contact the administrator.');
    if (!user.is_active || user.expired) throw new AppError(403, 'Your account is not active. Contact the administrator.');

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      const failed = Number(user.failed_login_count || 0) + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await masterDb.query('UPDATE users SET failed_login_count=?, locked=? WHERE id=?', [failed, lock ? 1 : 0, user.id]);
      if (lock) {
        await recordAudit('ACCOUNT_LOCKED', 'users', user.id, 'system', null, { reason: 'too many wrong passwords' });
        throw new AppError(423, 'Too many wrong attempts. Your account is now locked. Contact the administrator.');
      }
      const left = MAX_FAILED_LOGINS - failed;
      throw new AppError(401, `Wrong user ID or password. ${left} attempt${left === 1 ? '' : 's'} left.`);
    }

    const token = newSessionToken();
    await masterDb.query(
      `INSERT INTO auth_sessions (token_hash, user_id, expires_at, ip_address)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR), ?)`,
      [hashToken(token), user.id, MAX_SESSION_HOURS, req.ip || null]
    );
    await masterDb.query('UPDATE users SET failed_login_count=0, last_login_at=NOW() WHERE id=?', [user.id]);
    await recordAudit('LOGIN', 'users', user.id, `${displayName(user)} (${user.user_id})`, null, null);
    res.json({ token });
  })
);

// Everything below needs a logged-in user
router.use(requireAuth);

/** Who am I, and what can I open? */
router.get('/me', (req, res) => {
  res.json(meResponse(req));
});

/** Step 1.3 – Logout */
router.post(
  '/logout',
  wrap(async (req, res) => {
    await masterDb.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE id=?', [req.user!.sessionId]);
    res.json({ ok: true });
  })
);

/** Step 1.5 – User changes their own password */
router.post(
  '/change-password',
  wrap(async (req, res) => {
    const current = String(req.body?.currentPassword || '');
    const next = req.body?.newPassword;
    const problem = passwordProblem(next);
    if (problem) throw new AppError(400, problem);
    const [rows]: any = await masterDb.query('SELECT password_hash FROM users WHERE id=?', [req.user!.id]);
    if (!(await verifyPassword(current, rows[0]?.password_hash))) throw new AppError(400, 'Current password is wrong');
    if (current === next) throw new AppError(400, 'New password must be different');
    await masterDb.query(
      'UPDATE users SET password_hash=?, password_changed_at=NOW(), must_change_password=0 WHERE id=?',
      [await hashPassword(String(next)), req.user!.id]
    );
    // End every other login of this user
    await masterDb.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=? AND id<>? AND revoked_at IS NULL', [
      req.user!.id,
      req.user!.sessionId,
    ]);
    await recordAudit('PASSWORD_CHANGED', 'users', req.user!.id, `${req.user!.name} (${req.user!.userId})`, null, null);
    res.json({ ok: true });
  })
);

export default router;
