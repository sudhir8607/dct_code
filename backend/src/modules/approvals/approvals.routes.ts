import { NextFunction, Request, Response, Router } from 'express';
import { can, requireAdmin } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { masterDb } from '../../config/db';
import * as eng from './approvals.service';

const OWNER_COLUMNS = ['engineer_user_id', 'claimant_user_id', 'created_by_user_id', 'owner_user_id'];
async function ownsRecord(table: string, objectId: number, userId: number): Promise<boolean> {
  if (!['service_appointments', 'expenses', 'vendor_invoices', 'quotes', 'wcc_headers'].includes(table)) return false;
  const [cols]: any = await masterDb.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN (${OWNER_COLUMNS.map(() => '?').join(',')})`,
    [table, ...OWNER_COLUMNS]
  );
  if (!cols.length) return false;
  const [r]: any = await masterDb.query(
    `SELECT 1 FROM \`${table}\` WHERE id=? AND (${cols.map((c: any) => `\`${c.COLUMN_NAME}\`=?`).join(' OR ')})`,
    [objectId, ...cols.map(() => userId)]
  );
  return r.length > 0;
}

/** Phase 5 – approval engine API */
const router = Router();
const wrap =
  (fn: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req).then((d) => res.json(d)).catch(next);
const id = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw new AppError(400, 'Invalid id');
  return n;
};

router.get('/mine', wrap((req) => eng.myApprovals(req.user!)));
router.get('/my-requests', wrap((req) => eng.myRequests(req.user!)));
router.get('/rules', wrap(() => eng.rules()));
router.get('/requests', requireAdmin, wrap((req) => eng.allRequests({ status: req.query.status as string, code: req.query.code as string })));
router.get('/requests/:id', wrap((req) => eng.getRequest(id(req))));
router.get('/timeline/:type/:objectId', wrap((req) => eng.timeline(String(req.params.type), Number(req.params.objectId))));

/** Start a request: the user needs create or edit rights on the screen the rule belongs to */
router.post('/start', wrap(async (req) => {
  const code = String(req.body?.workflow_code || '');
  const objectId = Number(req.body?.object_id);
  if (!code || !Number.isInteger(objectId) || objectId < 1) throw new AppError(400, 'workflow_code and object_id are required');
  const [t]: any = await masterDb.query('SELECT module_key, object_type FROM workflow_types WHERE code=?', [code]);
  if (!t[0]) throw new AppError(400, 'Unknown approval rule');
  // allowed: create/edit rights on the screen, or the owner of the record (e.g. the engineer of the visit, the claimant)
  if (!can(req.user, t[0].module_key, 'create') && !can(req.user, t[0].module_key, 'edit') && !(await ownsRecord(t[0].object_type, objectId, req.user!.id))) {
    throw new AppError(403, 'You cannot raise this request');
  }
  const r = await eng.inTx((c) => eng.start(c, code, objectId, req.user!, req.body?.remarks));
  await eng.audit('APPROVAL_START', r.id, req.user!, { code, objectId });
  return r;
}));

router.post('/requests/:id/act', wrap(async (req) => {
  const action = String(req.body?.action || '').toUpperCase();
  if (!['APPROVE', 'REJECT', 'SEND_BACK'].includes(action)) throw new AppError(400, 'Action must be APPROVE, REJECT or SEND_BACK');
  const r = await eng.inTx((c) => eng.act(c, id(req), action as any, String(req.body?.remarks || ''), req.user!));
  await eng.audit(`APPROVAL_${action}`, id(req), req.user!, r);
  return r;
}));

router.post('/requests/:id/resubmit', wrap(async (req) => {
  const r = await eng.inTx((c) => eng.resubmit(c, id(req), String(req.body?.remarks || ''), req.user!));
  await eng.audit('APPROVAL_RESUBMIT', id(req), req.user!, r);
  return r;
}));

/** Admin: run the reminder check now (it also runs on its own every 15 minutes) */
router.post('/reminders/run', requireAdmin, wrap(async () => ({ sent: await eng.sendReminders() })));

export default router;
