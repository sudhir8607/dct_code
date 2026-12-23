import { masterDb } from '../../config/db';
import { CrudService } from '../../shared/crud/crud.service';
import { ModuleConfig } from '../../shared/crud/crud.types';

export const CASES_MODULE: ModuleConfig = {
  key: 'cases',
  table: 'cases',
  label: 'Cases',
  serialPrefix: 'CS',
  serialField: 'case_number',
  searchFields: ['case_number', 'reported_serial_no', 'caller_mobile', 'stage'],
  requiredFields: ['subject'],
  requiredError: 'Case subject is required',
  // New cases are opened through Case Registration (call centre flow); here only follow-up fields can be changed
  fields: ['subject', 'description', 'priority', 'status', 'stage', 'resolution', 'remarks'],
};

/**
 * Dedicated Cases service; extend here for custom DCT case workflow rules.
 */
export class CasesService extends CrudService {
  constructor() {
    super(CASES_MODULE);
  }

  /** Adds readable names (site, account, asset, circle, SCH, engineer) to the list */
  override async list(options: any = {}) {
    const res: any = await super.list(options);
    const ids = (res.data || []).map((r: any) => r.id);
    if (!ids.length) return res;
    const [extra]: any = await masterDb.query(
      `SELECT k.id, s.site_id AS site_code, s.site_name, ac.account_name, a.serial_no AS asset_serial_no, c.circle_name,
              TRIM(CONCAT_WS(' ', su.first_name, su.last_name)) AS sch_name, TRIM(CONCAT_WS(' ', eu.first_name, eu.last_name)) AS engineer_name
         FROM cases k LEFT JOIN sites s ON s.id = k.site_id LEFT JOIN accounts ac ON ac.id = k.account_id LEFT JOIN assets a ON a.id = k.asset_id
         LEFT JOIN circles c ON c.id = k.circle_id LEFT JOIN users su ON su.id = k.sch_user_id LEFT JOIN users eu ON eu.id = k.engineer_user_id
        WHERE k.id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    const byId = new Map(extra.map((e: any) => [e.id, e]));
    res.data = res.data.map((r: any) => ({ ...r, ...(byId.get(r.id) as any) }));
    return res;
  }
}

export const casesService = new CasesService();
