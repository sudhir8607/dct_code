import { createCrudController } from '../../shared/crud/crud.controller';
import { casesService } from './cases.service';

export const casesController = createCrudController(casesService);
