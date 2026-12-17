import { masterDb } from '../../config/db';
import { AppError } from '../middleware/errorHandler';
import { recordAudit } from '../utils/audit';
import { generateSerial } from '../utils/serial';
import { ListOptions, ModuleConfig, PaginatedResult } from './crud.types';

const SEARCHABLE_FIELDS = new Set([
  'subject',
  'case_number',
  'account_name',
  'site_name',
  'serial_no',
  'name',
  'invoice_number',
  'wcc_number',
  'appointment_number',
  'work_order_number',
  'request_number',
  'return_order_number',
  'part_code',
  'quote_number',
]);

/**
 * Reusable CRUD service for MySQL-backed ENGAGE modules with PostgreSQL audit mirroring.
 */
export class CrudService {
  constructor(public readonly config: ModuleConfig) {}

  protected filterAllowedFields(payload: Record<string, unknown>): Record<string, unknown> {
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(payload || {})) {
      if (this.config.fields.includes(key)) {
        clean[key] = payload[key];
      }
    }
    return clean;
  }

  async list(options: ListOptions = {}): Promise<PaginatedResult> {
    const q = (options.q || '').trim();
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(Math.max(1, Number(options.limit) || 20), 500);
    const offset = (page - 1) * limit;

    let whereSql = '';
    let args: unknown[] = [];

    if (q) {
      const searchable = this.config.fields.filter((f) => SEARCHABLE_FIELDS.has(f));
      if (searchable.length) {
        whereSql = ' WHERE ' + searchable.map((f) => `\`${f}\` LIKE ?`).join(' OR ');
        args = searchable.map(() => `%${q}%`);
      }
    }

    const [countRows]: any = await masterDb.query(
      `SELECT COUNT(*) AS total FROM \`${this.config.table}\`${whereSql}`,
      args
    );
    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await masterDb.query(
      `SELECT * FROM \`${this.config.table}\`${whereSql} ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`,
      args
    );

    return {
      data: rows as unknown[],
      pagination: { page, limit, total, totalPages },
    };
  }

  async getById(id: number): Promise<Record<string, unknown>> {
    if (!Number.isInteger(id) || id < 1) {
      throw new AppError(400, 'Invalid id');
    }
    const [rows]: any = await masterDb.query(
      `SELECT * FROM \`${this.config.table}\` WHERE id=?`,
      [id]
    );
    if (!rows.length) {
      throw new AppError(404, 'Record not found');
    }
    return rows[0];
  }

  async create(payload: Record<string, unknown>, actor: string): Promise<{ id: number; record: Record<string, unknown> }> {
    const body = this.filterAllowedFields(payload);
    if (!Object.keys(body).length) {
      throw new AppError(400, 'No valid fields supplied');
    }

    if (this.config.requiredFields?.length) {
      const missing = this.config.requiredFields.some((f) => !body[f]);
      if (missing) {
        throw new AppError(400, this.config.requiredError || 'Required fields missing');
      }
    }

    if (this.config.serialPrefix && this.config.serialField && !body[this.config.serialField]) {
      body[this.config.serialField] = generateSerial(this.config.serialPrefix);
    }

    const conn = await masterDb.getConnection();
    try {
      await conn.beginTransaction();
      const fields = Object.keys(body);
      const [result]: any = await conn.query(
        `INSERT INTO \`${this.config.table}\` (${fields.map((f) => `\`${f}\``).join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
        fields.map((f) => body[f])
      );
      await conn.commit();
      await recordAudit('CREATE', this.config.table, result.insertId, actor, null, body);
      return { id: result.insertId, record: { id: result.insertId, ...body } };
    } catch (err) {
      await conn.rollback();
      throw new AppError(400, 'Record could not be saved', String(err));
    } finally {
      conn.release();
    }
  }

  async update(
    id: number,
    payload: Record<string, unknown>,
    actor: string
  ): Promise<Record<string, unknown>> {
    if (!Number.isInteger(id) || id < 1) {
      throw new AppError(400, 'Invalid id');
    }
    const body = this.filterAllowedFields(payload);
    if (!Object.keys(body).length) {
      throw new AppError(400, 'No valid fields supplied');
    }

    const conn = await masterDb.getConnection();
    try {
      await conn.beginTransaction();
      const [oldRows]: any = await conn.query(
        `SELECT * FROM \`${this.config.table}\` WHERE id=? FOR UPDATE`,
        [id]
      );
      if (!oldRows.length) {
        await conn.rollback();
        throw new AppError(404, 'Record not found');
      }
      const fields = Object.keys(body);
      await conn.query(
        `UPDATE \`${this.config.table}\` SET ${fields.map((f) => `\`${f}\`=?`).join(',')} WHERE id=?`,
        [...fields.map((f) => body[f]), id]
      );
      const [newRows]: any = await conn.query(
        `SELECT * FROM \`${this.config.table}\` WHERE id=?`,
        [id]
      );
      await conn.commit();
      await recordAudit('UPDATE', this.config.table, id, actor, oldRows[0], newRows[0]);
      return newRows[0];
    } catch (err) {
      await conn.rollback();
      if (err instanceof AppError) throw err;
      throw new AppError(400, 'Record could not be updated', String(err));
    } finally {
      conn.release();
    }
  }

  async getHistory(id: string): Promise<unknown[]> {
    try {
      const [rows] = await masterDb.query(
        'SELECT * FROM audit_events WHERE entity_name=? AND entity_id=? ORDER BY event_time DESC LIMIT 200',
        [this.config.key, id]
      );
      return rows as unknown[];
    } catch (err) {
      throw new AppError(503, 'Audit store unavailable', String(err));
    }
  }
}
