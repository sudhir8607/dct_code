import { NextFunction, Request, Response, Router } from 'express';
import { AppError } from '../../shared/middleware/errorHandler';
import * as rp from './repair.service';

/** Phase 10 – Faulty stock and Repair Centre (NRC) */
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

router.post('/return-orders', wrap((req) => rp.returnOrder(req.body || {}, req.user!)));
router.post('/service-orders', wrap((req) => rp.serviceOrder(req.body || {}, req.user!)));
router.get('/customer-items', wrap((req) => rp.customerItems(req.user!, req.query.open === '1')));
router.post('/customer-items', wrap((req) => rp.customerIn(req.body || {}, req.user!)));
router.post('/customer-items/:id/out', wrap((req) => rp.customerOut(id(req), req.body || {}, req.user!)));
router.get('/jobs', wrap((req) => rp.jobs(req.user!, (['pending', 'repaired', 'all'].includes(String(req.query.view)) ? req.query.view : 'pending') as any)));
router.get('/jobs/:id', wrap((req) => rp.getJob(id(req), req.user!)));
router.post('/jobs/:id/assign', wrap((req) => rp.assign(id(req), Number(req.body?.user_id), req.user!)));
router.post('/jobs/:id/repair', wrap((req) => rp.repair(id(req), req.body || {}, req.user!)));
router.post('/jobs/:id/qc', wrap((req) => rp.qualityCheck(id(req), req.body || {}, req.user!)));
router.post('/jobs/:id/correct', wrap((req) => rp.correct(id(req), req.body || {}, req.user!)));
router.post('/send-back', wrap((req) => rp.sendBack(req.body || {}, req.user!)));
router.get('/store-faulty', wrap((req) => rp.storeFaulty(req.user!)));
router.post('/ber-reissue', wrap((req) => rp.berReissue(req.body || {}, req.user!)));
router.get('/scrap', wrap((req) => rp.scrapCandidates(req.user!, req.query.location_id ? Number(req.query.location_id) : null)));
router.get('/scrap/batches', wrap((req) => rp.scrapBatches(req.user!)));
router.post('/scrap/batches', wrap((req) => rp.createScrapBatch(req.body || {}, req.user!)));
router.get('/bom', wrap((req) => rp.bomOf(String(req.query.part_code || ''))));
router.post('/bom', wrap((req) => rp.saveBom(req.body || {}, req.user!)));

export default router;
