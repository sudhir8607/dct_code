import { masterDb } from '../../config/db';
import { CrudService } from '../../shared/crud/crud.service';
import { ListOptions, ModuleConfig, PaginatedResult } from '../../shared/crud/crud.types';
import { AppError } from '../../shared/middleware/errorHandler';

export const ASSETS_MODULE: ModuleConfig = {
  key: 'assets',
  table: 'assets',
  label: 'Assets',
  requiredFields: ['serial_no', 'part_code_id', 'account_id'],
  requiredError: 'Serial number, part code and account are required',
  fields: [
    'serial_no',
    'part_code_id',
    'account_id',
    'primary_account_id',
    'site_id',
    'status',
    'plant',
    'remark',
    'purchase_date',
    'install_date',
    'warranty_from_dod_months',
    'warranty_from_install_months',
    'warranty_expiry_date',
    'circle_id',
  ],
};

function addMonths(dateStr: string, months: number): string | null {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return null;
  date.setMonth(date.getMonth() + months);
  return date.toISOString().slice(0, 10);
}

const ASSET_SELECT = `
  SELECT a.*,
         p.part_code,
         p.product_description,
         acc.account_name,
         pacc.account_name AS primary_account_name,
         s.site_id AS site_code,
         s.site_name,
         CASE
           WHEN a.warranty_expiry_date IS NULL THEN 'Unknown'
           WHEN a.warranty_expiry_date >= CURDATE() THEN 'Under Warranty'
           ELSE 'Out of Warranty'
         END AS warranty_status
  FROM assets a
  LEFT JOIN products p ON p.id = a.part_code_id
  LEFT JOIN accounts acc ON acc.id = a.account_id
  LEFT JOIN accounts pacc ON pacc.id = a.primary_account_id
  LEFT JOIN sites s ON s.id = a.site_id
`;

export class AssetsService extends CrudService {
  constructor() {
    super(ASSETS_MODULE);
  }

  normalizePayload(payload: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...payload };
    for (const key of ['site_id', 'primary_account_id', 'purchase_date', 'install_date', 'warranty_expiry_date']) {
      if (clean[key] === '') {
        clean[key] = null;
      }
    }
    for (const key of ['part_code_id', 'account_id', 'primary_account_id', 'site_id', 'warranty_from_dod_months', 'warranty_from_install_months']) {
      if (clean[key] !== undefined && clean[key] !== null && clean[key] !== '') {
        clean[key] = Number(clean[key]);
      }
    }

    // Warranty Expiry Date is a formula field (Master Data sheet / Manual Asset Creation Form):
    // worked out from Install Date + months, or Purchase (dispatch) Date + months.
    // When both are given, the earlier date applies. Typed-in dates are kept only when it cannot be worked out.
    const fromInstall =
      clean.install_date && Number(clean.warranty_from_install_months) > 0
        ? addMonths(String(clean.install_date), Number(clean.warranty_from_install_months))
        : null;
    const fromDispatch =
      clean.purchase_date && Number(clean.warranty_from_dod_months) > 0
        ? addMonths(String(clean.purchase_date), Number(clean.warranty_from_dod_months))
        : null;
    const computed = [fromInstall, fromDispatch].filter(Boolean).sort()[0];
    if (computed) clean.warranty_expiry_date = computed;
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
      whereSql = ' WHERE a.serial_no LIKE ? OR p.part_code LIKE ? OR acc.account_name LIKE ? OR s.site_name LIKE ? OR a.status LIKE ?';
      const pattern = `%${q}%`;
      args.push(pattern, pattern, pattern, pattern, pattern);
    }

    const [countRows]: any = await masterDb.query(
      `SELECT COUNT(*) AS total
       FROM assets a
       LEFT JOIN products p ON p.id = a.part_code_id
       LEFT JOIN accounts acc ON acc.id = a.account_id
       LEFT JOIN sites s ON s.id = a.site_id${whereSql}`,
      args
    );
    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await masterDb.query(
      `${ASSET_SELECT}${whereSql} ORDER BY a.id DESC LIMIT ${limit} OFFSET ${offset}`,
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
    const [rows]: any = await masterDb.query(`${ASSET_SELECT} WHERE a.id = ?`, [id]);
    if (!rows.length) {
      throw new AppError(404, 'Asset not found');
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
    const [products] = await masterDb.query(
      'SELECT id, part_code, product_description FROM products WHERE is_active = 1 ORDER BY part_code ASC LIMIT 500'
    );
    const [accounts] = await masterDb.query(
      'SELECT id, account_name FROM accounts WHERE is_active = 1 ORDER BY account_name ASC LIMIT 500'
    );
    const [sites] = await masterDb.query(
      'SELECT id, site_id, site_name, account_id FROM sites WHERE is_active = 1 ORDER BY site_name ASC LIMIT 500'
    );
    return { products, accounts, sites };
  }
}

export const assetsService = new AssetsService();
