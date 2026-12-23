import { NextFunction, Request, Response, Router } from 'express';
import { allLists, listTypes } from './lov.service';

/** Any signed-in user can read the lists (they fill dropdowns). Changing them needs rights on Reference Values. */
const router = Router();
const wrap = (fn: () => Promise<unknown>) => (_req: Request, res: Response, next: NextFunction) => fn().then((d) => res.json(d)).catch(next);

router.get('/', wrap(allLists));
router.get('/types', wrap(listTypes));

export default router;
