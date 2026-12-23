import express, { NextFunction, Request, Response, Router } from 'express';
import { can } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import * as svc from './field-service.service';

/** Phase 4 – engineer visits. SCH needs edit on service_appointments; engineers act only on their own visits. */
const router = Router();
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).then((d) => { if (!res.headersSent) res.json(d); }).catch(next);
const id = (req: Request, key = 'id') => {
  const n = Number(req.params[key]);
  if (!Number.isInteger(n) || n < 1) throw new AppError(400, 'Invalid id');
  return n;
};
const seesAll = (req: Request) => !!(req.user?.isAdmin || req.user?.objects['service_appointments']?.viewAll);
const needEdit = (req: Request) => {
  if (!can(req.user, 'service_appointments', 'edit')) throw new AppError(403, 'You do not have edit access to service appointments');
};

// Engineer
router.get('/my-jobs', wrap(async (req) => svc.myJobs(req.user!, req.query.all === '1')));
router.get('/my-stock', wrap(async (req) => svc.myStock(req.user!)));
router.get('/exceptional', wrap(async (req) => svc.exceptionalForEngineer(req.user!)));
router.post('/cases/:id/visit-without-sa', wrap(async (req) => svc.visitWithoutSa(id(req), req.user!)));
router.post('/visits/:id/phone-fix', wrap(async (req) => svc.phoneFix(id(req), String(req.body?.remarks || ''), req.user!)));
router.post('/visits/:id/complete', wrap(async (req) => svc.complete(id(req), req.body || {}, req.user!)));
router.post('/visits/:id/not-done', wrap(async (req) => svc.notDone(id(req), req.body || {}, req.user!)));
router.post(
  '/visits/:id/report-photo',
  express.raw({ type: ['image/*', 'application/pdf'], limit: '8mb' }),
  wrap(async (req) =>
    svc.saveReportPhoto(id(req), req.body as Buffer, String(req.headers['content-type'] || '').split(';')[0], String(req.query.filename || ''), req.user!)
  )
);

// Everyone with access to the visit
router.get('/visits/:id', wrap(async (req) => svc.getVisit(id(req), req.user!, seesAll(req))));
router.get('/attachments/:id', async (req, res, next) => {
  try {
    const f = await svc.attachmentFile(id(req), req.user!, seesAll(req));
    res.setHeader('Content-Type', f.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.name || 'file')}"`);
    res.sendFile(f.full);
  } catch (e) {
    next(e);
  }
});

// SCH dispatch board
router.get('/board', wrap(async (req) => { needEdit(req); return svc.board(req.user!, seesAll(req), req.query.open !== '0'); }));
router.get('/engineers', wrap(async (req) => { needEdit(req); return svc.engineersFor(req.query.circle_id ? Number(req.query.circle_id) : null); }));
router.post('/visits/:id/assign', wrap(async (req) => {
  needEdit(req);
  return svc.assign(id(req), Number(req.body?.engineer_user_id), req.body?.scheduled_start || null, req.user!);
}));

// 2nd visit approvals (SCH, then Zonal Head)
router.get('/revisits', wrap(async (req) => svc.revisitQueue(req.user!)));
router.post('/visits/:id/revisit-decision', wrap(async (req) =>
  svc.decideRevisit(id(req), req.body?.decision === 'APPROVE', String(req.body?.remarks || ''), req.user!)
));

export default router;
