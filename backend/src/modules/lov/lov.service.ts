import { masterDb } from '../../config/db';
import { CrudService } from '../../shared/crud/crud.service';
import { AppError } from '../../shared/middleware/errorHandler';

/**
 * List master (LOV). Every dropdown in the system comes from here.
 *  - lov_types:        one row per list (header)
 *  - reference_values: the values of each list
 * Rules in code use value_code (fixed). People see display_value, which the admin may rename.
 */

export interface LovItem {
  code: string;
  label: string;
  parent: string | null;
}

/** Lists read live from other master tables, so there is one source for each item */
const VIRTUAL: Record<string, string> = {
  ZONE: `SELECT CAST(id AS CHAR) AS code, zone_name AS label, NULL AS parent FROM zones WHERE is_active=1 ORDER BY zone_name`,
  BUSINESS_PLACE: `SELECT bp_code AS code, CONCAT(bp_code, '-', location_name) AS label, zone_name AS parent FROM business_places WHERE is_active=1 ORDER BY bp_code`,
  LOV_TYPE: `SELECT code, code AS label, module AS parent FROM lov_types WHERE is_active=1 ORDER BY code`,
  PROFILE: `SELECT CAST(id AS CHAR) AS code, name AS label, NULL AS parent FROM user_profiles ORDER BY name`,
  ACTIVE_USER: `SELECT CAST(id AS CHAR) AS code, CONCAT(TRIM(CONCAT_WS(' ', first_name, last_name)), ' (', user_id, ')') AS label, profile_name AS parent FROM users WHERE is_active=1 ORDER BY first_name`,
  WORKFLOW_TYPE: `SELECT code, name AS label, object_type AS parent FROM workflow_types WHERE is_active=1 ORDER BY id`,
};

/** All active lists, keyed by list code */
export async function allLists(): Promise<Record<string, LovItem[]>> {
  const [rows]: any = await masterDb.query(
    `SELECT r.domain_code, r.value_code AS code, r.display_value AS label, r.parent_code AS parent
       FROM reference_values r JOIN lov_types t ON t.code = r.domain_code AND t.is_active = 1
      WHERE r.is_active = 1 ORDER BY r.domain_code, r.sequence_no, r.id`
  );
  const out: Record<string, LovItem[]> = {};
  for (const r of rows) (out[r.domain_code] ||= []).push({ code: r.code, label: r.label, parent: r.parent });
  for (const [k, sql] of Object.entries(VIRTUAL)) {
    try {
      const [v]: any = await masterDb.query(sql);
      out[k] = v;
    } catch {
      out[k] = []; // a missing source table must not break all dropdowns
    }
  }
  return out;
}

export async function listTypes() {
  const [rows] = await masterDb.query('SELECT code, name, module, source, description, is_system FROM lov_types WHERE is_active=1 ORDER BY module, name');
  return rows;
}

/** Active values of one list, in order */
export async function lov(domain: string): Promise<{ code: string; label: string }[]> {
  const [rows]: any = await masterDb.query(
    'SELECT value_code AS code, display_value AS label FROM reference_values WHERE domain_code=? AND is_active=1 ORDER BY sequence_no, id',
    [domain]
  );
  return rows;
}

/** Display name for a code; uses the fallback only if the master row is missing */
export async function lovLabel(domain: string, code: string, fallback: string): Promise<string> {
  const [rows]: any = await masterDb.query('SELECT display_value FROM reference_values WHERE domain_code=? AND value_code=?', [domain, code]);
  return rows[0]?.display_value || fallback;
}

/** Code for a display name (reverse lookup) */
export async function lovCode(domain: string, label: string): Promise<string | null> {
  const [rows]: any = await masterDb.query('SELECT value_code FROM reference_values WHERE domain_code=? AND display_value=?', [domain, label]);
  return rows[0]?.value_code || null;
}

/**
 * Reference values screen: the list must exist; system values (used by rules) keep their code and cannot be switched off.
 */
export class ReferenceValuesService extends CrudService {
  private async checkDomain(domain: unknown) {
    if (!domain) return;
    const [r]: any = await masterDb.query('SELECT 1 FROM lov_types WHERE code=?', [domain]);
    if (!r.length) throw new AppError(400, `List "${domain}" does not exist. Create it first in List Types.`);
  }

  override async create(payload: Record<string, unknown>, actor: string) {
    await this.checkDomain(payload.domain_code);
    const p = { ...payload, value_code: String(payload.value_code || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_') };
    delete (p as any).is_system;
    return super.create(p, actor);
  }

  override async update(id: number, payload: Record<string, unknown>, actor: string) {
    const [rows]: any = await masterDb.query('SELECT * FROM reference_values WHERE id=?', [id]);
    const cur = rows[0];
    if (!cur) throw new AppError(404, 'Value not found');
    const p = { ...payload };
    delete (p as any).is_system;
    if (cur.is_system) {
      if (p.value_code !== undefined && p.value_code !== cur.value_code) throw new AppError(400, 'This value is used by system rules: its code cannot change (you can rename the display value)');
      if (p.domain_code !== undefined && p.domain_code !== cur.domain_code) throw new AppError(400, 'This value is used by system rules: it cannot move to another list');
      if (p.is_active !== undefined && !Number(p.is_active)) throw new AppError(400, 'This value is used by system rules and cannot be made inactive');
    }
    await this.checkDomain(p.domain_code);
    return super.update(id, p, actor);
  }
}
