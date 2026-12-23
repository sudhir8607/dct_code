import { masterDb } from '../../config/db';
import { CrudService } from '../../shared/crud/crud.service';
import { ListOptions, ModuleConfig, PaginatedResult } from '../../shared/crud/crud.types';
import { AppError } from '../../shared/middleware/errorHandler';

export const CIRCLES_MODULE: ModuleConfig = {
  key: 'circles',
  table: 'circles',
  label: 'Circles',
  requiredFields: ['circle_name', 'zone_id', 'country'],
  requiredError: 'Circle name, zone and country are required',
  fields: [
    'circle_name', 'zone_id', 'country', 'legal_entity_id',
    'bp_code', 'sap_circle_name', 'location_name', 'is_active',
    'battery_manager_id', 'power_manager_id', 'ev_manager_id',
  ],
};

const CIRCLE_SELECT = `
  SELECT c.*,
         z.zone_name,
         le.name AS legal_entity_name,
         TRIM(CONCAT_WS(' ', bm.first_name, bm.last_name)) AS battery_manager_name,
         TRIM(CONCAT_WS(' ', pm.first_name, pm.last_name)) AS power_manager_name,
         TRIM(CONCAT_WS(' ', em.first_name, em.last_name)) AS ev_manager_name
  FROM circles c
  LEFT JOIN zones z ON z.id = c.zone_id
  LEFT JOIN legal_entities le ON le.id = c.legal_entity_id
  LEFT JOIN users bm ON bm.id = c.battery_manager_id
  LEFT JOIN users pm ON pm.id = c.power_manager_id
  LEFT JOIN users em ON em.id = c.ev_manager_id
`;
const MANAGER_KEYS = ['battery_manager_id', 'power_manager_id', 'ev_manager_id'];

export class CirclesService extends CrudService {
  constructor() {
    super(CIRCLES_MODULE);
  }

  normalizePayload(payload: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...payload };
    for (const key of ['zone_id', 'legal_entity_id', ...MANAGER_KEYS]) {
      if (clean[key] === '') {
        clean[key] = null;
      } else if (clean[key] !== undefined && clean[key] !== null) {
        clean[key] = Number(clean[key]);
      }
    }
    return clean;
  }

  override async list(options: ListOptions = {}): Promise<PaginatedResult> {
    const q = (options.q || '').trim();
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(Math.max(1, Number(options.limit) || 20), 500);
    const offset = (page - 1) * limit;

    let whereSql = '';
    const args: unknown[] = [];

    if (q) {
      whereSql = ' WHERE c.circle_name LIKE ? OR z.zone_name LIKE ? OR c.country LIKE ? OR le.name LIKE ? OR c.bp_code LIKE ?';
      const pattern = `%${q}%`;
      args.push(pattern, pattern, pattern, pattern, pattern);
    }

    const [countRows]: any = await masterDb.query(
      `SELECT COUNT(*) AS total
       FROM circles c
       LEFT JOIN zones z ON z.id = c.zone_id
       LEFT JOIN legal_entities le ON le.id = c.legal_entity_id${whereSql}`,
      args
    );
    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await masterDb.query(
      `${CIRCLE_SELECT}${whereSql} ORDER BY c.id DESC LIMIT ${limit} OFFSET ${offset}`,
      args
    );

    return {
      data: rows as unknown[],
      pagination: { page, limit, total, totalPages },
    };
  }

  override async getById(id: number): Promise<Record<string, unknown>> {
    if (!Number.isInteger(id) || id < 1) {
      throw new AppError(400, 'Invalid id');
    }
    const [rows]: any = await masterDb.query(`${CIRCLE_SELECT} WHERE c.id = ?`, [id]);
    if (!rows.length) {
      throw new AppError(404, 'Circle not found');
    }
    return rows[0];
  }

  /** Master Data sheet: choose at least one Circle Manager (Battery, Power or EV division). */
  checkManagers(row: Record<string, unknown>): void {
    if (!MANAGER_KEYS.some((k) => row[k])) {
      throw new AppError(400, 'Choose at least one Circle Manager (Battery, Power or EV division)');
    }
  }

  override async create(payload: Record<string, unknown>, actor: string) {
    const clean = this.normalizePayload(payload);
    this.checkManagers(clean);
    return super.create(clean, actor);
  }

  override async update(id: number, payload: Record<string, unknown>, actor: string) {
    const clean = this.normalizePayload(payload);
    if (MANAGER_KEYS.some((k) => k in clean)) {
      const current = await this.getById(id);
      this.checkManagers({ ...current, ...clean });
    }
    return super.update(id, clean, actor);
  }

  async getLookups() {
    const [zones] = await masterDb.query(
      'SELECT id, zone_name FROM zones WHERE is_active = 1 ORDER BY zone_name ASC LIMIT 500'
    );
    const [legalEntities] = await masterDb.query(
      'SELECT id, name, type FROM legal_entities WHERE is_active = 1 ORDER BY name ASC LIMIT 500'
    );
    const [managers] = await masterDb.query(
      `SELECT id, user_id, TRIM(CONCAT_WS(' ', first_name, last_name)) AS name
         FROM users WHERE is_active = 1 ORDER BY first_name ASC LIMIT 1000`
    );
    return { zones, legalEntities, managers };
  }
}

export const circlesService = new CirclesService();
