import { NextFunction, Request, Response, Router } from 'express';
import { can } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import * as svc from './call-centre.service';

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).then((data) => { if (!res.headersSent) res.json(data); }).catch(next);

const need = (req: Request, object: string, action: 'view' | 'create' | 'edit') => {
  if (!can(req.user, object, action)) throw new AppError(403, `You do not have ${action} access to ${object}`);
};
const seesAll = (req: Request, object: string) => !!(req.user?.isAdmin || req.user?.objects[object]?.viewAll);
const idParam = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw new AppError(400, 'Invalid id');
  return id;
};

/** Phase 3 – Call Centre case opening */
const router = Router();

router.get('/options', wrap(async (req) => { need(req, 'cases', 'create'); return svc.options(); }));
router.get('/lookup', wrap(async (req) => { need(req, 'cases', 'create'); return svc.lookup(String(req.query.q || '')); }));
router.post('/assets', wrap(async (req) => { need(req, 'cases', 'create'); return svc.createManualAsset(req.body, req.user!); }));
router.post('/sites', wrap(async (req) => { need(req, 'cases', 'create'); return svc.createSite(req.body, req.user!); }));
router.post('/calls', wrap(async (req) => { need(req, 'cases', 'create'); return svc.handleCall(req.body || {}, req.user!); }));

// Drafts: the engineer of the site decides; SCH / anyone with edit on pre-registration can decide any
router.get('/drafts', wrap(async (req) => svc.listDrafts(req.user!, seesAll(req, 'pre_registration_cases'))));
router.post('/drafts/:id/decision', wrap(async (req) =>
  svc.decideDraft(idParam(req), String(req.body?.decision || ''), String(req.body?.remarks || ''), req.user!, can(req.user, 'pre_registration_cases', 'edit'))
));

// Exceptional cases waiting for the SCH
router.get('/exceptional', wrap(async (req) => { need(req, 'cases', 'view'); return svc.listExceptional(req.user!, seesAll(req, 'cases')); }));
router.post('/cases/:id/confirm-asset', wrap(async (req) => {
  need(req, 'cases', 'edit');
  return svc.confirmExceptional(idParam(req), Number(req.body?.asset_id), String(req.body?.remarks || ''), req.user!);
}));
router.get('/cases/:id/history', wrap(async (req) => { need(req, 'cases', 'view'); return svc.caseHistory(idParam(req)); }));

export default router;
