import express, { NextFunction, Request, Response, Router } from 'express';
import ExcelJS from 'exceljs';
import { masterDb } from '../../config/db';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { actorOf, can } from '../../shared/auth/auth.middleware';
import { ModuleConfig } from '../../shared/crud/crud.types';
import { ALL_MODULES } from '../modules.registry';
import { assetsService } from '../assets/assets.service';
import { circlesService } from '../circles/circles.service';
import { contactsService } from '../contacts/contacts.service';

/**
 * Phase 2 step 2.13 – Excel upload for master data.
 *
 *  GET  /api/import/:module/template          -> Excel template (one column per field)
 *  POST /api/import/:module?mode=check|save   -> body = the .xlsx / .csv file
 *
 * The whole file is checked first. If any row has a problem nothing is saved.
 * Linked fields accept a readable name (e.g. account name, zone name, part code) instead of an id.
 */

export const IMPORTABLE_MODULES = [
  'accounts', 'contacts', 'sites', 'products', 'price_books', 'assets', 'locations',
  'zones', 'circles', 'cities', 'legal_entities', 'grades', 'service_resources',
  'gl_codes', 'business_places', 'ssa', 'reference_values',
];

const MAX_ROWS = 5000;

/** Linked fields: column -> where to find the id from a name. */
const LOOKUPS: Record<string, { table: string; by: string[] }> = {
  account_id: { table: 'accounts', by: ['account_name', 'sap_customer_no'] },
  primary_account_id: { table: 'accounts', by: ['account_name', 'sap_customer_no'] },
  parent_account_id: { table: 'accounts', by: ['account_name', 'sap_customer_no'] },
  zone_id: { table: 'zones', by: ['zone_name'] },
  circle_id: { table: 'circles', by: ['circle_name', 'sap_circle_name', 'bp_code'] },
  legal_entity_id: { table: 'legal_entities', by: ['name'] },
  grade_id: { table: 'grades', by: ['name'] },
  location_id: { table: 'locations', by: ['name'] },
  parent_location_id: { table: 'locations', by: ['name'] },
  part_code_id: { table: 'products', by: ['part_code'] },
  site_id: { table: 'sites', by: ['site_id', 'site_name'] },
  service_resource_id: { table: 'service_resources', by: ['name'] },
  contact_id: { table: 'contacts', by: ['email_id', 'mobile'] },
  user_id: { table: 'users', by: ['user_id'] },
  battery_manager_id: { table: 'users', by: ['user_id'] },
  power_manager_id: { table: 'users', by: ['user_id'] },
  ev_manager_id: { table: 'users', by: ['user_id'] },
};

/** Module-specific preparation and checks, same as saving from the screen. */
const PREPARE: Record<string, (row: Record<string, unknown>) => Record<string, unknown>> = {
  assets: (r) => assetsService.normalizePayload(r),
  contacts: (r) => contactsService.normalizePayload(r),
  circles: (r) => {
    const clean = circlesService.normalizePayload(r);
    circlesService.checkManagers(clean);
    return clean;
  },
};

function moduleOf(key: string): ModuleConfig {
  if (!IMPORTABLE_MODULES.includes(key)) throw new AppError(400, `Excel upload is not available for "${key}"`);
  const mod = ALL_MODULES.find((m) => m.key === key);
  if (!mod) throw new AppError(404, 'Unknown module');
  return mod;
}

/** In the sites table "site_id" is the site's own code, not a link. */
function isLink(mod: ModuleConfig, field: string): boolean {
  if (mod.key === 'sites' && field === 'site_id') return false;
  if (mod.key === 'service_resources' && field === 'user_id') return true;
  if (field === 'user_id') return false;
  return field in LOOKUPS;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as any;
    if ('result' in o) return cellText(o.result);
    if ('text' in o) return String(o.text);
    if ('richText' in o) return o.richText.map((t: any) => t.text).join('');
    return '';
  }
  return String(v).trim();
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cur.trim()); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur.trim()); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

export async function readRows(buf: Buffer, filename: string): Promise<string[][]> {
  if (/\.csv$/i.test(filename)) return parseCsv(buf.toString('utf8').replace(/^\uFEFF/, ''));
  if (!/\.xlsx$/i.test(filename)) throw new AppError(400, 'Please upload an Excel (.xlsx) or CSV (.csv) file');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as any);
  } catch {
    throw new AppError(400, 'The file could not be read as Excel (.xlsx)');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new AppError(400, 'The Excel file has no sheet');
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (r) => {
    const vals: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) vals.push(cellText(r.getCell(c).value));
    if (vals.some((v) => v !== '')) rows.push(vals);
  });
  return rows;
}

/** Header "account_name *" or "Account Name" -> "account_name" */
export function headerKey(h: string): string {
  return h.replace(/\*/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

async function resolveLink(field: string, value: string, cache: Map<string, number | null>): Promise<number | null> {
  if (/^\d+$/.test(value)) return Number(value);
  const key = `${field}:${value.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key)!;
  const { table, by } = LOOKUPS[field];
  const [rows]: any = await masterDb.query(
    `SELECT id FROM \`${table}\` WHERE ${by.map((b) => `\`${b}\` = ?`).join(' OR ')} LIMIT 2`,
    by.map(() => value)
  );
  const id = rows.length === 1 ? Number(rows[0].id) : rows.length > 1 ? -1 : null;
  cache.set(key, id);
  return id;
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const router = Router();

router.get(
  '/modules',
  (req, res) => {
    res.json(IMPORTABLE_MODULES.filter((k) => can(req.user, k, 'create')));
  }
);

router.get(
  '/:module/template',
  wrap(async (req, res) => {
    const mod = moduleOf(String(req.params.module));
    if (!can(req.user, mod.key, 'view')) throw new AppError(403, `You do not have view access to ${mod.key}`);
    const required = new Set(mod.requiredFields || []);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(mod.label.slice(0, 31));
    ws.addRow(mod.fields.map((f) => (required.has(f) ? `${f} *` : f)));
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 22));
    const help = wb.addWorksheet('How to fill');
    help.addRows([
      [`${mod.label} – upload template`],
      [],
      ['1. Fill one record per row in the first sheet. Keep the header row as it is.'],
      ['2. Columns marked * are required.'],
      ['3. Dates: YYYY-MM-DD (e.g. 2026-12-21). Yes/No columns (is_active etc.): 1 = yes, 0 = no.'],
      ['4. Linked columns (ending in _id) accept the name instead of a number:'],
      ...mod.fields
        .filter((f) => isLink(mod, f))
        .map((f) => [`     ${f}: ${LOOKUPS[f].table} → ${LOOKUPS[f].by.join(' or ')}`]),
      ['5. The whole file is checked first. If any row has a problem, nothing is saved and the problems are listed.'],
    ]);
    help.getColumn(1).width = 110;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${mod.key}_template.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  })
);

router.post(
  '/:module',
  express.raw({ type: () => true, limit: '10mb' }),
  wrap(async (req, res) => {
    const mod = moduleOf(String(req.params.module));
    if (!can(req.user, mod.key, 'create')) throw new AppError(403, `You do not have create access to ${mod.key}`);
    const save = req.query.mode === 'save';
    const filename = String(req.query.filename || '');
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, 'No file received');

    const rows = await readRows(buf, filename);
    if (rows.length < 2) throw new AppError(400, 'The file has no data rows under the header');
    if (rows.length - 1 > MAX_ROWS) throw new AppError(400, `Too many rows. Upload at most ${MAX_ROWS} at a time`);

    const headers = rows[0].map(headerKey);
    const unknown = headers.filter((h) => h && !mod.fields.includes(h));
    const required = mod.requiredFields || [];
    const missingCols = required.filter((f) => !headers.includes(f));
    const errors: { row: number; message: string }[] = [];
    if (missingCols.length) errors.push({ row: 1, message: `Required column(s) missing: ${missingCols.join(', ')}` });

    const cache = new Map<string, number | null>();
    const records: Record<string, unknown>[] = [];
    for (let i = 1; i < rows.length && !missingCols.length; i++) {
      const excelRow = i + 1;
      const rec: Record<string, unknown> = {};
      headers.forEach((h, c) => {
        if (!h || !mod.fields.includes(h)) return;
        const v = (rows[i][c] ?? '').trim();
        if (v !== '') rec[h] = v;
      });
      const missing = required.filter((f) => !rec[f]);
      if (missing.length) {
        errors.push({ row: excelRow, message: `Missing ${missing.join(', ')}` });
        continue;
      }
      let bad = false;
      for (const f of Object.keys(rec)) {
        if (!isLink(mod, f)) continue;
        const id = await resolveLink(f, String(rec[f]), cache);
        if (id === null) {
          errors.push({ row: excelRow, message: `${f}: "${rec[f]}" not found in ${LOOKUPS[f].table}` });
          bad = true;
        } else if (id === -1) {
          errors.push({ row: excelRow, message: `${f}: "${rec[f]}" matches more than one record – use the number id` });
          bad = true;
        } else rec[f] = id;
      }
      if (bad) continue;
      try {
        records.push({ __row: excelRow, ...(PREPARE[mod.key] ? PREPARE[mod.key](rec) : rec) });
      } catch (err: any) {
        errors.push({ row: excelRow, message: err?.message || String(err) });
      }
    }

    const summary = { module: mod.key, rows: rows.length - 1, valid: records.length, errors, ignoredColumns: unknown };
    if (!save || errors.length) {
      res.status(save && errors.length ? 400 : 200).json({ ...summary, saved: 0 });
      return;
    }

    // Save everything in one transaction: all rows or none
    const conn = await masterDb.getConnection();
    const ids: number[] = [];
    try {
      await conn.beginTransaction();
      for (const r of records) {
        const { __row, ...body } = r;
        const fields = Object.keys(body).filter((f) => mod.fields.includes(f));
        try {
          const [result]: any = await conn.query(
            `INSERT INTO \`${mod.table}\` (${fields.map((f) => `\`${f}\``).join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
            fields.map((f) => body[f])
          );
          ids.push(result.insertId);
        } catch (err: any) {
          throw new AppError(400, `Row ${__row}: ${err?.sqlMessage || err?.message || err}. Nothing was saved.`);
        }
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    await recordAudit('BULK_IMPORT', mod.key, ids.length ? `${ids[0]}-${ids[ids.length - 1]}` : '-', actorOf(req), null, {
      file: filename,
      rows: ids.length,
    });
    res.json({ ...summary, saved: ids.length });
  })
);

export default router;
