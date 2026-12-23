import { NextFunction, Request, Response } from 'express';
import { createCrudController } from '../../shared/crud/crud.controller';
import { contactsService } from './contacts.service';

const baseController = createCrudController(contactsService);

export const contactsController = {
  ...baseController,

  lookups: async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await contactsService.getLookups();
      res.json(data);
    } catch (err) {
      next(err);
    }
  },
};
