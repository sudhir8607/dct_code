import { Router } from 'express';
import { createCrudController } from './crud.controller';
import { CrudService } from './crud.service';
import { ModuleConfig } from './crud.types';

export function createCrudRouter(config: ModuleConfig, service = new CrudService(config)): Router {
  const router = Router();
  const controller = createCrudController(service);

  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:id', controller.getById);
  router.patch('/:id', controller.update);
  router.get('/:id/history', controller.history);

  return router;
}
