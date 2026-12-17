import { CrudService } from '../../shared/crud/crud.service';
import { ModuleConfig } from '../../shared/crud/crud.types';

export const CASES_MODULE: ModuleConfig = {
  key: 'cases',
  table: 'cases',
  label: 'Cases',
  serialPrefix: 'CS',
  serialField: 'case_number',
  requiredFields: ['subject'],
  requiredError: 'Case subject is required',
  fields: [
    'subject',
    'description',
    'case_type',
    'case_origin',
    'priority',
    'status',
    'account_id',
    'contact_id',
    'asset_id',
    'site_id',
    'circle_id',
    'owner_user_id',
    'reported_at',
    'resolution',
  ],
};

/**
 * Dedicated Cases service; extend here for custom DCT case workflow rules.
 */
export class CasesService extends CrudService {
  constructor() {
    super(CASES_MODULE);
  }
}

export const casesService = new CasesService();
