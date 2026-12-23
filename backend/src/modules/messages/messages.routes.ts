import { NextFunction, Request, Response, Router } from 'express';
import { requireAdmin } from '../../shared/auth/auth.middleware';
import * as ms from './messages.service';

/** Phase 13 – bell, templates, message log */
const router = Router();
const wrap =
  (fn: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req).then((d) => res.json(d)).catch(next);

router.get('/notifications', wrap((req) => ms.myNotifications(req.user!, req.query.unread === '1')));
router.post('/notifications/read', wrap((req) => ms.markRead(req.user!, req.body?.id === 'all' ? 'all' : Number(req.body?.id))));
router.get('/templates', requireAdmin, wrap(() => ms.listTemplates()));
router.put('/templates/:id', requireAdmin, wrap((req) => ms.saveTemplate(Number(req.params.id), req.body || {}, req.user!)));
router.get('/outbox', requireAdmin, wrap((req) => ms.outbox(req.user!, req.query.status ? String(req.query.status) : undefined)));
router.post('/outbox/send', requireAdmin, wrap(() => ms.flushOutbox(200)));

export default router;
