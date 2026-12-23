import { NextFunction, Request, Response, Router } from 'express';
import { AppError } from '../../shared/middleware/errorHandler';
import { requireAdmin } from '../../shared/auth/auth.middleware';
import { masterDb } from '../../config/db';
import * as pr from './paid-repair.service';

/** Phase 7 – Paid Repair */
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

router.get('/waiting', wrap((req) => pr.waitingForQuote(req.user!)));
router.get('/quotes', wrap((req) => pr.listQuotes(req.user!, req.query.status ? String(req.query.status) : undefined)));
router.get('/quotes/:id', wrap((req) => pr.getQuote(id(req), req.user!)));
router.get('/quotes/:id/document', (req, res, next) => {
  pr.quoteDocument(id(req), req.user!).then((html) => res.type('html').send(html)).catch(next);
});
router.get('/price', wrap((req) =>
  pr.priceLookup(String(req.query.part_code || ''), req.query.price_book_id ? Number(req.query.price_book_id) : null)
));
router.get('/price-books', wrap(async () => (await masterDb.query('SELECT id, name, is_standard FROM price_books WHERE is_active=1 ORDER BY is_standard DESC, name'))[0]));
router.get('/templates', wrap(async () => (await masterDb.query('SELECT id, name FROM quote_templates WHERE is_active=1 ORDER BY name'))[0]));
router.post('/cases/:id/quote', wrap((req) => pr.saveQuote(id(req), req.body, req.user!)));
router.post('/quotes/:id/submit', wrap((req) => pr.submitQuote(id(req), String(req.body?.remarks || ''), req.user!)));
router.post('/quotes/:id/send', wrap((req) => pr.sendQuote(id(req), req.body, req.user!)));
router.post('/quotes/:id/po', wrap((req) => pr.receivePo(id(req), req.body, req.user!)));
router.post('/quotes/:id/lost', wrap((req) => pr.markLost(id(req), req.body, req.user!)));

/** Admin: run the 45 / 60-day PO reminder check now (it also runs every 15 minutes) */
router.post('/reminders/run', requireAdmin, wrap(async () => ({ sent: await pr.poReminders() })));

export default router;
