import { NextFunction, Request, Response } from 'express';
import { CrudService } from './crud.service';
import { actorOf } from '../auth/auth.middleware';

export function createCrudController(service: CrudService) {
  return {
    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await service.list({
          q: String(req.query.q || ''),
          page: Number(req.query.page) || 1,
          limit: Number(req.query.limit) || 20,
          scope: res.locals.rowScope,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },

    getById: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const row = await service.getById(Number(req.params.id), res.locals.rowScope);
        res.json(row);
      } catch (err) {
        next(err);
      }
    },

    create: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = actorOf(req);
        const created = await service.create(req.body || {}, actor, req.user?.id);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },

    update: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = actorOf(req);
        const updated = await service.update(Number(req.params.id), req.body || {}, actor);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    },

    history: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rows = await service.getHistory(String(req.params.id));
        res.json(rows);
      } catch (err) {
        next(err);
      }
    },
  };
}
