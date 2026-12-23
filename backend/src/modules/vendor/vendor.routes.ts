import express, { NextFunction, Request, Response, Router } from 'express';
import { AppError } from '../../shared/middleware/errorHandler';
import * as vc from './vendor.service';

/** Phase 12 – Vendor claims (WCC / annexure, GRN, invoice) */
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

router.get('/options', wrap(() => vc.options()));
router.get('/claimable', wrap((req) => vc.claimable(req.user!)));
router.post('/wcc', wrap((req) => vc.createWcc(req.body || {}, req.user!)));
router.get('/invoices', wrap((req) => vc.list(req.user!)));
router.get('/attachments/:id', async (req, res, next) => {
  try {
    const f = await vc.attachmentFile(id(req), req.user!);
    res.setHeader('Content-Type', f.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.name || 'file')}"`);
    res.sendFile(f.full);
  } catch (e) {
    next(e);
  }
});
router.get('/invoices/:id', wrap((req) => vc.get(id(req), req.user!)));
router.put('/invoices/:id', wrap((req) => vc.saveInvoice(id(req), req.body || {}, req.user!)));
router.post(
  '/invoices/:id/files/:kind',
  express.raw({ type: ['image/*', 'application/pdf'], limit: '8mb' }),
  wrap((req) => vc.attach(id(req), req.params.kind === 'tds' ? 'tds' : 'invoice', req.body as Buffer, String(req.headers['content-type'] || '').split(';')[0],
    String(req.headers['x-file-name'] || ''), req.user!))
);
router.post('/invoices/:id/submit', wrap((req) => vc.submit(id(req), req.body || {}, req.user!)));
router.post('/invoices/:id/grn', wrap((req) => vc.grn(id(req), req.body || {}, req.user!)));
router.post('/invoices/:id/finance', wrap((req) => vc.finance(id(req), req.body || {}, req.user!)));
router.post('/invoices/:id/post', wrap((req) => vc.postSap(id(req), req.body || {}, req.user!)));

export default router;
