import { Router } from 'express';
import { contactsController } from './contacts.controller';

const router = Router();

router.get('/lookups', contactsController.lookups);
router.get('/', contactsController.list);
router.post('/', contactsController.create);
router.get('/:id', contactsController.getById);
router.patch('/:id', contactsController.update);
router.get('/:id/history', contactsController.history);

export default router;
