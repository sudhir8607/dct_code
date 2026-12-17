import { NextFunction, Request, Response } from 'express';
import { createCrudController } from '../../shared/crud/crud.controller';
import { circlesService } from './circles.service';

const baseController = createCrudController(circlesService);

export const circlesController = {
  ...baseController,

  lookups: async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await circlesService.getLookups();
      res.json(data);
    } catch (err) {
      next(err);
    }
  },
};
