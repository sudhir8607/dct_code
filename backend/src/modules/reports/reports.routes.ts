import { NextFunction, Request, Response, Router } from 'express';
import * as rs from './reports.service';

/** Phase 14 – dashboards and reports */
const router = Router();
const wrap =
  (fn: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req).then((d) => res.json(d)).catch(next);
const filters = (req: Request) => ({
  from: req.query.from ? String(req.query.from) : undefined,
  to: req.query.to ? String(req.query.to) : undefined,
  zone_id: req.query.zone_id ? Number(req.query.zone_id) : undefined,
  circle_id: req.query.circle_id ? Number(req.query.circle_id) : undefined,
});

router.get('/dashboard', wrap((req) => rs.dashboard(req.user!)));
router.get('/', wrap((req) => rs.catalogue(req.user!)));
router.get('/:key', wrap((req) => rs.run(req.user!, String(req.params.key), filters(req))));
router.get('/:key/excel', (req, res, next) => {
  rs.excel(req.user!, String(req.params.key), filters(req))
    .then((x) => {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${x.name}"`);
      res.send(x.buffer);
    })
    .catch(next);
});

export default router;
