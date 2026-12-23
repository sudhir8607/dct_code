import { NextFunction, Request, Response, Router } from 'express';
import { requireAdmin } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import * as pm from './pm.service';

/** Phase 8 – Preventive Maintenance */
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

router.get('/options', wrap((req) => pm.formOptions(req.user!, req.query.account_id ? Number(req.query.account_id) : null)));
router.get('/contracts', wrap((req) => pm.listContracts(req.user!)));
router.get('/contracts/:id', wrap((req) => pm.getContract(id(req), req.user!)));
router.post('/contracts', wrap((req) => pm.saveContract(null, req.body || {}, req.user!)));
router.put('/contracts/:id', wrap((req) => pm.saveContract(id(req), req.body || {}, req.user!)));
router.post('/contracts/:id/activate', wrap((req) => pm.activate(id(req), req.user!)));
router.post('/contracts/:id/cancel', wrap((req) => pm.cancel(id(req), String(req.body?.reason || ''), req.user!)));
router.get('/due', wrap((req) => pm.dueVisits(req.user!, Math.min(Math.max(Number(req.query.days ?? 30), 0), 400))));
router.post('/schedule/:id/open-case', wrap((req) => pm.openPmCase(id(req), req.user!)));
router.get('/bills', wrap((req) => pm.bills(req.user!, req.query.status ? String(req.query.status) : undefined)));
router.post('/bills/:id/invoice', wrap((req) => pm.invoiceBill(id(req), req.body || {}, req.user!)));
router.post('/visits/:id/fault-found', wrap((req) => pm.faultDuringPm(id(req), req.body || {}, req.user!)));
router.post('/reminders/run', requireAdmin, wrap(() => pm.pmReminders()));

export default router;
