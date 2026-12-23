import { masterDb } from '../../config/db';
import { CrudService } from '../../shared/crud/crud.service';
import { ListOptions, ModuleConfig, PaginatedResult } from '../../shared/crud/crud.types';
import { AppError } from '../../shared/middleware/errorHandler';

export const CONTACTS_MODULE: ModuleConfig = {
  key: 'contacts',
  table: 'contacts',
  label: 'Contacts',
  requiredFields: ['first_name'],
  requiredError: 'First name is required',
  fields: [
    'account_id',
    'employee_code',
    'salutation',
    'first_name',
    'middle_name',
    'last_name',
    'contact_type',
    'mobile',
    'phone',
    'fax',
    'email_id',
    'department',
    'designation',
    'grade_id',
    'legal_entity_id',
    'business_place',
    'address',
    'street',
    'city',
    'country',
    'state',
    'postal_code', 'is_active'],
};

const CONTACT_SELECT = `
  SELECT c.*,
         acc.account_name,
         g.name AS grade_name,
         le.name AS legal_entity_name
  FROM contacts c
  LEFT JOIN accounts acc ON acc.id = c.account_id
  LEFT JOIN grades g ON g.id = c.grade_id
  LEFT JOIN legal_entities le ON le.id = c.legal_entity_id
`;

export class ContactsService extends CrudService {
  constructor() {
    super(CONTACTS_MODULE);
  }

  normalizePayload(payload: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...payload };
    for (const key of ['account_id', 'grade_id', 'legal_entity_id']) {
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
      whereSql =
        ' WHERE c.first_name LIKE ? OR c.last_name LIKE ? OR c.employee_code LIKE ? OR c.mobile LIKE ? OR c.email_id LIKE ? OR acc.account_name LIKE ? OR c.designation LIKE ?';
      const pattern = `%${q}%`;
      args.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    const [countRows]: any = await masterDb.query(
      `SELECT COUNT(*) AS total
       FROM contacts c
       LEFT JOIN accounts acc ON acc.id = c.account_id${whereSql}`,
      args
    );
    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await masterDb.query(
      `${CONTACT_SELECT}${whereSql} ORDER BY c.id DESC LIMIT ${limit} OFFSET ${offset}`,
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
    const [rows]: any = await masterDb.query(`${CONTACT_SELECT} WHERE c.id = ?`, [id]);
    if (!rows.length) {
      throw new AppError(404, 'Contact not found');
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
    const [accounts] = await masterDb.query(
      'SELECT id, account_name FROM accounts WHERE is_active = 1 ORDER BY account_name ASC LIMIT 500'
    );
    const [grades] = await masterDb.query(
      'SELECT id, name FROM grades WHERE is_active = 1 ORDER BY name ASC LIMIT 500'
    );
    const [legalEntities] = await masterDb.query(
      'SELECT id, name, type FROM legal_entities WHERE is_active = 1 ORDER BY name ASC LIMIT 500'
    );
    return { accounts, grades, legalEntities };
  }
}

export const contactsService = new ContactsService();
