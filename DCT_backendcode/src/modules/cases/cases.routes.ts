import { createCrudRouter } from '../../shared/crud/crud.routes';
import { CASES_MODULE, casesService } from './cases.service';

const router = createCrudRouter(CASES_MODULE, casesService);

export default router;
