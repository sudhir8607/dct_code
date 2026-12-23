import express, { NextFunction, Request, Response, Router } from 'express';
import { requireAuth } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import * as sap from './sap.service';
import * as feeds from './sap-feeds.service';

/** Phase 15 – SAP link. /inbound is called by SAP itself with the SAP_INBOUND_KEY, everything else needs a login */
const router = Router();
const wrap =
  (fn: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req).then((d) => res.json(d)).catch(next);
const pdf = express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '15mb' });

// 15.5 – SAP sends the challan / invoice PDF: header x-sap-key, x-reference (transfer or challan no.), x-kind (CHALLAN / INVOICE)
router.post('/inbound/document', pdf, (req, res, next) => {
  const key = process.env.SAP_INBOUND_KEY;
  if (!key || req.header('x-sap-key') !== key) return next(new AppError(401, 'Wrong or missing SAP key'));
  sap.attachFromSap(String(req.header('x-reference') || ''), String(req.header('x-kind') || ''), String(req.header('x-file-name') || ''), req.body as Buffer, null)
    .then((d) => res.json(d)).catch(next);
});

// SAP sends master / document data itself (same rows as the Excel templates): header x-sap-key, body { rows: [...] }
router.post('/inbound/feed/:feed', express.json({ limit: '20mb' }), (req, res, next) => {
  const key = process.env.SAP_INBOUND_KEY;
  if (!key || req.header('x-sap-key') !== key) return next(new AppError(401, 'Wrong or missing SAP key'));
  feeds.push(String(req.params.feed), req.body).then((d) => res.json(d)).catch(next);
});

router.use(requireAuth);
// SAP holding tables (until SAP is connected: Excel / CSV export from SAP)
router.get('/data', wrap((req) => feeds.overview(req.user!)));
router.get('/data/runs', wrap((req) => feeds.runs(req.user!)));
router.get('/data/:feed/template', (req, res, next) => {
  feeds.template(req.user!, String(req.params.feed)).then((x) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${x.name}"`);
    res.send(x.buffer);
  }).catch(next);
});
router.get('/data/:feed/rows', wrap((req) => feeds.rows(req.user!, String(req.params.feed), { status: req.query.status ? String(req.query.status) : undefined, search: req.query.search ? String(req.query.search) : undefined })));
router.post('/data/:feed/reapply', wrap((req) => feeds.reapply(req.user!, String(req.params.feed))));
router.post('/data/:feed', express.raw({ type: () => true, limit: '20mb' }), wrap((req) =>
  feeds.uploadFile(req.user!, String(req.params.feed), req.body as Buffer, String(req.query.filename || ''), req.query.mode === 'save')));
router.get('/documents', wrap((req) => sap.list(req.user!, { status: req.query.status ? String(req.query.status) : undefined, doc_type: req.query.doc_type ? String(req.query.doc_type) : undefined })));
router.post('/documents/:id/settle', wrap((req) => sap.settle(req.user!, Number(req.params.id), req.body || {})));
router.post('/documents/:id/retry', wrap((req) => sap.retry(req.user!, Number(req.params.id))));
router.post('/send', wrap(async (req) => {
  if (!req.user!.isAdmin) throw new AppError(403, 'Only the admin');
  return sap.sendQueue(200);
}));
// the store can also attach the SAP PDF by hand
router.post('/transfers/:ref/files', pdf, wrap((req) => sap.attachFromSap(String(req.params.ref), String(req.query.kind || ''), String(req.header('x-file-name') || ''), req.body as Buffer, req.user!.id)));
router.get('/transfers/:id/files', wrap((req) => sap.transferFiles(Number(req.params.id))));
router.get('/files/:id', (req, res, next) => {
  sap.fileOf(Number(req.params.id)).then((f) => res.download(f.path, f.name.replace(/[^\w.\- ]/g, '_'))).catch(next);
});

export default router;
