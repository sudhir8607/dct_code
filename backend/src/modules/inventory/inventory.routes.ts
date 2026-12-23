import { NextFunction, Request, Response, Router } from 'express';
import { requireAdmin } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import * as inv from './inventory.service';

/** Phase 9 – Inventory (good stock) */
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
const q = (req: Request, k: string) => (req.query[k] ? Number(req.query[k]) : null);

router.get('/places', wrap((req) => inv.myPlaces(req.user!)));
router.get('/places/all', wrap((req) => inv.allPlaces(req.user!)));
router.post('/places', wrap((req) => inv.savePlace(req.body || {}, req.user!)));
router.get('/stock', wrap((req) => inv.stock(req.user!, q(req, 'location_id'))));
router.get('/movements', wrap((req) => inv.movements(req.user!, q(req, 'location_id'), req.query.part_code ? String(req.query.part_code) : null)));
router.post('/adjust', wrap((req) => inv.adjust(req.body || {}, req.user!)));
router.get('/requests', wrap((req) => inv.listRequests(req.user!, (['mine', 'to_me', 'all'].includes(String(req.query.box)) ? req.query.box : 'mine') as any)));
router.get('/requests/:id', wrap((req) => inv.getRequest(id(req), req.user!)));
router.post('/requests', wrap((req) => inv.createRequest(req.body || {}, req.user!)));
router.post('/requests/:id/reject', wrap((req) => inv.rejectRequest(id(req), String(req.body?.reason || ''), req.user!)));
router.post('/requests/:id/cancel', wrap((req) => inv.cancelRequest(id(req), req.user!)));
router.get('/transfers', wrap((req) => inv.listTransfers(req.user!, (['in', 'out', 'all'].includes(String(req.query.box)) ? req.query.box : 'in') as any)));
router.get('/transfers/:id', wrap((req) => inv.getTransfer(id(req), req.user!)));
router.get('/transfers/:id/challan', (req, res, next) => { inv.challan(id(req), req.user!).then((h) => res.type('html').send(h)).catch(next); });
router.post('/transfers', wrap((req) => inv.dispatch(req.body || {}, req.user!)));
router.post('/transfers/:id/receive', wrap((req) => inv.receive(id(req), req.body || {}, req.user!)));
router.get('/grns', wrap((req) => inv.listGrns(req.user!)));
router.post('/grns', wrap((req) => inv.grn(req.body || {}, req.user!)));
router.get('/levels', wrap((req) => inv.levels(req.user!, Number(req.query.location_id))));
router.post('/levels', wrap((req) => inv.saveLevel(req.body || {}, req.user!)));
router.post('/msl/run', requireAdmin, wrap(() => inv.mslRun(true)));
router.get('/part-code-changes', wrap((req) => inv.partCodeChanges(req.user!)));

export default router;
