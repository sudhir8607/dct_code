import { NextFunction, Request, Response } from 'express';
import { createCrudController } from '../../shared/crud/crud.controller';
import { assetsService } from './assets.service';

const baseController = createCrudController(assetsService);

export const assetsController = {
  ...baseController,

  lookups: async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await assetsService.getLookups();
      res.json(data);
    } catch (err) {
      next(err);
    }
  },
};
