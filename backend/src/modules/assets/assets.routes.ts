import { Router } from 'express';
import { assetsController } from './assets.controller';

const router = Router();

router.get('/lookups', assetsController.lookups);
router.get('/', assetsController.list);
router.post('/', assetsController.create);
router.get('/:id', assetsController.getById);
router.patch('/:id', assetsController.update);
router.get('/:id/history', assetsController.history);

export default router;
