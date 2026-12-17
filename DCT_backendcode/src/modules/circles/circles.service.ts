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
  fields: ['circle_name', 'zone_id', 'country', 'legal_entity_id'],
};

const CIRCLE_SELECT = `
  SELECT c.*,
         z.zone_name,
         le.name AS legal_entity_name
  FROM circles c
  LEFT JOIN zones z ON z.id = c.zone_id
  LEFT JOIN legal_entities le ON le.id = c.legal_entity_id
`;

export class CirclesService extends CrudService {
  constructor() {
    super(CIRCLES_MODULE);
  }

  private normalizePayload(payload: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...payload };
    for (const key of ['zone_id', 'legal_entity_id']) {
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
      whereSql = ' WHERE c.circle_name LIKE ? OR z.zone_name LIKE ? OR c.country LIKE ? OR le.name LIKE ?';
      const pattern = `%${q}%`;
      args.push(pattern, pattern, pattern, pattern);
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

  override async create(payload: Record<string, unknown>, actor: string) {
    return super.create(this.normalizePayload(payload), actor);
  }

  override async update(id: number, payload: Record<string, unknown>, actor: string) {
    return super.update(id, this.normalizePayload(payload), actor);
  }

  async getLookups() {
    const [zones] = await masterDb.query(
      'SELECT id, zone_name FROM zones ORDER BY zone_name ASC LIMIT 500'
    );
    const [legalEntities] = await masterDb.query(
      'SELECT id, name, type FROM legal_entities ORDER BY name ASC LIMIT 500'
    );
    return { zones, legalEntities };
  }
}

export const circlesService = new CirclesService();
