import express, { NextFunction, Request, Response, Router } from 'express';
import { AppError } from '../../shared/middleware/errorHandler';
import * as ex from './expenses.service';

/** Phase 11 – Expense Management */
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

router.get('/options', wrap((req) => ex.options(req.user!)));
router.get('/', wrap((req) => ex.list(req.user!, String(req.query.box || 'mine'))));
router.post('/', wrap((req) => ex.create(req.body || {}, req.user!)));
router.get('/attachments/:id', async (req, res, next) => {
  try {
    const f = await ex.attachmentFile(id(req), req.user!);
    res.setHeader('Content-Type', f.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.name || 'file')}"`);
    res.sendFile(f.full);
  } catch (e) {
    next(e);
  }
});
router.get('/:id', wrap((req) => ex.get(id(req), req.user!)));
router.put('/:id', wrap((req) => ex.update(id(req), req.body || {}, req.user!)));
router.post('/:id/visits', wrap((req) => ex.saveVisit(id(req), req.body || {}, req.user!)));
router.post('/:id/lines', wrap((req) => ex.saveLine(id(req), req.body || {}, req.user!)));
router.post(
  '/:id/attachments',
  express.raw({ type: ['image/*', 'application/pdf'], limit: '8mb' }),
  wrap((req) => ex.attach(id(req), req.body as Buffer, String(req.headers['content-type'] || '').split(';')[0], String(req.headers['x-file-name'] || ''), req.user!))
);
router.post('/:id/submit', wrap((req) => ex.submit(id(req), req.body || {}, req.user!)));
router.post('/:id/finance', wrap((req) => ex.financeAdjust(id(req), req.body || {}, req.user!)));

export default router;
