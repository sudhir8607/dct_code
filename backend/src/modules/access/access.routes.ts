import { NextFunction, Request, Response, Router } from 'express';
import { masterDb } from '../../config/db';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { actorOf, requireAdmin } from '../../shared/auth/auth.middleware';
import { hashPassword, passwordProblem } from '../../shared/auth/password';

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const idOf = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw new AppError(400, 'Invalid id');
  return id;
};

/**
 * Admin-only access management:
 *  - profile permissions (Object Access + Navigation Access, as in the Master Data sheet)
 *  - user password reset, lock / unlock
 */
const router = Router();
router.use(requireAdmin);

/** Read a profile's permissions */
router.get(
  '/profiles/:id/permissions',
  wrap(async (req, res) => {
    const id = idOf(req);
    const [p]: any = await masterDb.query('SELECT id, name, description, is_admin FROM user_profiles WHERE id=?', [id]);
    if (!p.length) throw new AppError(404, 'Profile not found');
    const [objects] = await masterDb.query(
      'SELECT object_name, can_view, can_view_all, can_create, can_edit FROM profile_object_permissions WHERE profile_id=?',
      [id]
    );
    const [navigation] = await masterDb.query(
      'SELECT module_name, is_accessible FROM profile_navigation_permissions WHERE profile_id=?',
      [id]
    );
    res.json({ profile: p[0], objects, navigation });
  })
);

/** Save a profile's permissions (replaces the whole set) */
router.put(
  '/profiles/:id/permissions',
  wrap(async (req, res) => {
    const id = idOf(req);
    const objects: any[] = Array.isArray(req.body?.objects) ? req.body.objects : [];
    const navigation: any[] = Array.isArray(req.body?.navigation) ? req.body.navigation : [];
    const conn = await masterDb.getConnection();
    try {
      await conn.beginTransaction();
      const [before]: any = await conn.query('SELECT * FROM profile_object_permissions WHERE profile_id=?', [id]);
      await conn.query('DELETE FROM profile_object_permissions WHERE profile_id=?', [id]);
      await conn.query('DELETE FROM profile_navigation_permissions WHERE profile_id=?', [id]);
      for (const o of objects) {
        if (!o?.object_name) continue;
        await conn.query(
          'INSERT INTO profile_object_permissions (profile_id, object_name, can_view, can_view_all, can_create, can_edit) VALUES (?,?,?,?,?,?)',
          [id, String(o.object_name), o.can_view ? 1 : 0, o.can_view_all ? 1 : 0, o.can_create ? 1 : 0, o.can_edit ? 1 : 0]
        );
      }
      for (const n of navigation) {
        if (!n?.module_name) continue;
        await conn.query(
          'INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible) VALUES (?,?,?)',
          [id, String(n.module_name), n.is_accessible ? 1 : 0]
        );
      }
      if (typeof req.body?.is_admin !== 'undefined') {
        await conn.query('UPDATE user_profiles SET is_admin=? WHERE id=?', [req.body.is_admin ? 1 : 0, id]);
      }
      await conn.commit();
      await recordAudit('PERMISSIONS_UPDATED', 'user_profiles', id, actorOf(req), before, { objects, navigation });
      res.json({ ok: true });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  })
);

/** Admin sets a new password for a user (user must change it at next login) */
router.post(
  '/users/:id/reset-password',
  wrap(async (req, res) => {
    const id = idOf(req);
    const problem = passwordProblem(req.body?.password);
    if (problem) throw new AppError(400, problem);
    const [r]: any = await masterDb.query(
      'UPDATE users SET password_hash=?, password_changed_at=NOW(), must_change_password=1, failed_login_count=0, locked=0 WHERE id=?',
      [await hashPassword(String(req.body.password)), id]
    );
    if (!r.affectedRows) throw new AppError(404, 'User not found');
    await masterDb.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL', [id]);
    await recordAudit('PASSWORD_RESET', 'users', id, actorOf(req), null, null);
    res.json({ ok: true });
  })
);

/** Lock or unlock a user */
router.post(
  '/users/:id/lock',
  wrap(async (req, res) => {
    const id = idOf(req);
    const locked = req.body?.locked ? 1 : 0;
    if (locked && id === req.user!.id) throw new AppError(400, 'You cannot lock your own account');
    const [r]: any = await masterDb.query('UPDATE users SET locked=?, failed_login_count=0 WHERE id=?', [locked, id]);
    if (!r.affectedRows) throw new AppError(404, 'User not found');
    if (locked) await masterDb.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL', [id]);
    await recordAudit(locked ? 'ACCOUNT_LOCKED' : 'ACCOUNT_UNLOCKED', 'users', id, actorOf(req), null, null);
    res.json({ ok: true });
  })
);

export default router;
