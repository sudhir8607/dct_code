import express, { NextFunction, Request, Response, Router } from 'express';
import * as g from './golive.service';

/** Phase 17 – go-live (admin) */
const router = Router();
const wrap =
  (fn: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req).then((d) => res.json(d)).catch(next);

router.get('/check', wrap((req) => g.readiness(req.user!)));
router.put('/live-circles', wrap((req) => g.setLiveCircles(req.user!, req.body?.circle_ids)));
router.get('/:kind/template', (req, res, next) => {
  g.template(req.user!, String(req.params.kind)).then((x) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${x.name}"`);
    res.send(x.buffer);
  }).catch(next);
});
router.post('/:kind', express.raw({ type: () => true, limit: '10mb' }), wrap((req) =>
  g.upload(req.user!, String(req.params.kind), req.body as Buffer, String(req.query.filename || ''), req.query.mode === 'save')));

export default router;
