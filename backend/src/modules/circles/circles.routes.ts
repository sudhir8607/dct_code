import { Router } from 'express';
import { circlesController } from './circles.controller';

const router = Router();

router.get('/lookups', circlesController.lookups);
router.get('/', circlesController.list);
router.post('/', circlesController.create);
router.get('/:id', circlesController.getById);
router.patch('/:id', circlesController.update);
router.get('/:id/history', circlesController.history);

export default router;
