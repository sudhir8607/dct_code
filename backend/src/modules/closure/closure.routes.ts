import { NextFunction, Request, Response, Router } from 'express';
import { AppError } from '../../shared/middleware/errorHandler';
import * as closure from './closure.service';
import * as claims from './claims.service';

/** Phase 6 – case closure and claims */
const router = Router();
const wrap =
  (fn: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req).then((d) => res.json(d)).catch(next);
const id = (req: Request, key = 'id') => {
  const n = Number(req.params[key]);
  if (!Number.isInteger(n) || n < 1) throw new AppError(400, 'Invalid id');
  return n;
};

// claims (6.1 – 6.4, 6.6)
router.get('/to-review', wrap((req) => claims.toReview(req.user!)));
router.get('/my-claims', wrap((req) => claims.myClaims(req.user!)));
router.post('/visits/:id/review', wrap((req) => claims.review(id(req), req.body, req.user!)));
router.post('/visits/:id/resubmit', wrap((req) => claims.resubmitClaim(id(req), req.body, req.user!)));
router.post('/visits/:id/normal-claim', wrap((req) => claims.normalClaim(id(req), req.body, req.user!)));

// closure (6.5)
router.get('/documents', wrap((req) => closure.documentsQueue(req.user!)));
router.post('/cases/:id/document-stage', wrap((req) =>
  closure.setDocumentStage(id(req), String(req.body?.stage || ''), String(req.body?.remarks || ''), req.user!)
));
router.get('/to-invoice', wrap((req) => closure.toInvoiceQueue(req.user!)));
router.post('/cases/:id/invoice', wrap((req) => closure.enterInvoice(id(req), req.body, req.user!)));
router.get('/foc', wrap((req) => closure.focQueue(req.user!)));
router.post('/cases/:id/foc-billed', wrap((req) => closure.markFocBilled(id(req), req.body, req.user!)));

// posting of approved claims in SAP
router.get('/to-post', wrap((req) => closure.toPostQueue(req.user!)));
router.post('/claims/:kind/:id/sap-posted', wrap((req) => closure.markPosted(String(req.params.kind), id(req), req.body, req.user!)));

export default router;
