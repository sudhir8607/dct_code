import ExcelJS from 'exceljs';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { localToday } from '../../shared/utils/date';
import { nm, one, onHand } from '../inventory/stock.service';
import { readRows, headerKey } from '../import/import.routes';
import { AssetsService } from '../assets/assets.service';
import { enterInvoice } from '../closure/closure.service';
import { collectClaims, writeBack } from './sap.service';

/**
 * SAP holding tables – until ENGAGE is connected to SAP.
 * Data from SAP (Excel / CSV export now, sent by SAP itself later on /api/sap/inbound/feed/:feed) is kept in sap_* tables
 * exactly as SAP sent it, then applied to ENGAGE:
 *   Customers  → Accounts (by SAP customer no.)          Materials → Products (by part code, incl. price)
 *   Dispatch   → Assets (by serial no.; warranty worked out from the dispatch date)
 *   Stock      → compared with ENGAGE stock at the matching store (SAP does not change ENGAGE stock)
 *   Documents  → challan no. on the transfer / invoice no. on the case (case goes to Invoiced)
 *   Postings   → claim, expense or vendor bill gets its SAP number and "Posted in SAP"
 * Rows that cannot be applied stay "Not matched" with the reason, and can be applied again after the master is fixed.
 */

type Row = Record<string, string>;
type Col = { key: string; label: string; required?: boolean; kind?: 'date' | 'number' | 'int' | 'yesno' };
type Feed = { code: string; table: string; key: string[]; cols: Col[]; help: string[] };

const FEEDS: Record<string, Feed> = {
  customers: {
    code: 'CUSTOMERS', table: 'sap_customers', key: ['customer_no'],
    cols: [
      { key: 'customer_no', label: 'SAP customer no.', required: true }, { key: 'name', label: 'Name', required: true },
      { key: 'category', label: 'Category (Battery / Power / EV / Customer)' }, { key: 'gst_no', label: 'GST no.' },
      { key: 'address', label: 'Address' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' },
      { key: 'postal_code', label: 'PIN code' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' },
    ],
    help: ['One row per SAP customer. A new customer number adds a customer in ENGAGE; a known one updates its name, GST and address.'],
  },
  materials: {
    code: 'MATERIALS', table: 'sap_materials', key: ['part_code'],
    cols: [
      { key: 'part_code', label: 'Material / part code', required: true }, { key: 'description', label: 'Description', required: true },
      { key: 'price', label: 'Price', kind: 'number' }, { key: 'unit_of_measure', label: 'Unit (EA, NOS…)' },
      { key: 'product_family', label: 'Family' }, { key: 'product_sub_family', label: 'Sub-family' },
      { key: 'serialized', label: 'Serial-numbered (1 / 0)', kind: 'yesno' },
    ],
    help: ['One row per material. A new part code adds a product; a known one updates description, price, unit and family.'],
  },
  dispatch: {
    code: 'DISPATCH', table: 'sap_dispatch', key: ['serial_no'],
    cols: [
      { key: 'serial_no', label: 'Serial no.', required: true }, { key: 'part_code', label: 'Part code', required: true },
      { key: 'dispatch_date', label: 'Dispatch date', required: true, kind: 'date' }, { key: 'customer_no', label: 'SAP customer no.' },
      { key: 'plant', label: 'Plant' }, { key: 'sap_invoice_no', label: 'SAP invoice no.' },
      { key: 'warranty_months', label: 'Warranty from dispatch (months)', kind: 'int' },
    ],
    help: ['One row per serial number dispatched. A new serial adds an asset; a known one gets the dispatch date, customer and plant.',
      'Warranty end = dispatch date + months (or install date + months when the engineer records the install, whichever is earlier).'],
  },
  stock: {
    code: 'STOCK', table: 'sap_stock', key: ['plant', 'storage_location', 'part_code'],
    cols: [
      { key: 'plant', label: 'Plant', required: true }, { key: 'storage_location', label: 'Storage location' },
      { key: 'part_code', label: 'Part code', required: true }, { key: 'qty', label: 'Unrestricted qty', required: true, kind: 'number' },
      { key: 'stock_date', label: 'Stock date', kind: 'date' },
    ],
    help: ['Stock as SAP shows it. It is only COMPARED with ENGAGE (ENGAGE stock is not changed).',
      'The store is found by its SAP plant + storage location (Inventory → Places), or by its ENGAGE place code.'],
  },
  documents: {
    code: 'DOCUMENTS', table: 'sap_documents_in', key: ['doc_kind', 'sap_doc_no'],
    cols: [
      { key: 'doc_kind', label: 'Kind (Challan / Invoice)', required: true }, { key: 'sap_doc_no', label: 'SAP document no.', required: true },
      { key: 'doc_date', label: 'Document date', required: true, kind: 'date' },
      { key: 'reference', label: 'ENGAGE reference (transfer no. for a challan, case no. for an invoice)', required: true },
      { key: 'amount', label: 'Amount', kind: 'number' },
    ],
    help: ['Challan: the number is written on the ENGAGE stock transfer. Invoice: the case gets the invoice number and date and goes to Invoiced (documents must be received first).'],
  },
  postings: {
    code: 'POSTINGS', table: 'sap_postings', key: ['reference'],
    cols: [
      { key: 'reference', label: 'ENGAGE reference (expense, visit or vendor invoice no.)', required: true },
      { key: 'sap_doc_no', label: 'SAP document no.', required: true }, { key: 'posting_date', label: 'Posting date', required: true, kind: 'date' },
      { key: 'amount', label: 'Amount', kind: 'number' },
    ],
    help: ['Only for claims, expenses and vendor bills already approved by Finance. Each gets its SAP number and "Posted in SAP"; the person is told.'],
  },
};
const feedOf = (f: string): Feed => { const x = FEEDS[f]; if (!x) throw new AppError(404, 'Unknown SAP data type'); return x; };
const STATUS = (c: string) => nm('SAP_APPLY_STATUS', c);
const who = (u: AuthUser) => `${u.name} (${u.userId})`;

function mayLoad(u: AuthUser, feed: string) {
  if (u.isAdmin) return;
  const money = ['documents', 'postings', 'customers'];
  if (u.profileName === 'Finance' && money.includes(feed)) return;
  if (u.profileName === 'Main Store (Inventory)' && !money.includes(feed)) return;
  throw new AppError(403, 'You cannot load this SAP data');
}

/** SAP dates come as 2026-12-01, 01.12.2026 or 01/12/2026 */
function toDate(v: string): string | null {
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = v.match(/^(\d{4})(\d{2})(\d{2})$/); // SAP 20261201
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function clean(feed: Feed, raw: Row): { rec: Record<string, any>; problem?: string } {
  const rec: Record<string, any> = {};
  for (const c of feed.cols) {
    let v = String(raw[c.key] ?? '').trim();
    if (!v) {
      if (c.required) return { rec, problem: `${c.label} is missing` };
      rec[c.key] = c.key === 'storage_location' ? '' : null;
      continue;
    }
    if (c.kind === 'date') {
      const d = toDate(v);
      if (!d || isNaN(Date.parse(d))) return { rec, problem: `${c.label}: "${v}" is not a date` };
      if (d > localToday()) return { rec, problem: `${c.label} cannot be in the future` };
      rec[c.key] = d;
    } else if (c.kind === 'number' || c.kind === 'int') {
      v = v.replace(/,/g, '');
      const n = Number(v);
      if (!isFinite(n) || n < 0 || (c.kind === 'int' && !Number.isInteger(n))) return { rec, problem: `${c.label}: "${raw[c.key]}" is not a valid number` };
      rec[c.key] = n;
    } else if (c.kind === 'yesno') {
      rec[c.key] = /^(1|y|yes|x|true)$/i.test(v) ? 1 : /^(0|n|no|false)$/i.test(v) ? 0 : null;
      if (rec[c.key] === null) return { rec, problem: `${c.label}: use 1 or 0` };
    } else rec[c.key] = v;
  }
  if (feed.code === 'DOCUMENTS') {
    const k = rec.doc_kind.toUpperCase();
    rec.doc_kind = /CHAL/.test(k) ? 'CHALLAN' : /INV/.test(k) ? 'INVOICE' : '';
    if (!rec.doc_kind) return { rec, problem: 'Kind must be Challan or Invoice' };
  }
  if (feed.code === 'STOCK' && !rec.stock_date) rec.stock_date = localToday();
  return { rec };
}

// ---------------------------------------------------------------- applying one row to ENGAGE

const assets = new AssetsService();
type Result = { status: 'APPLIED' | 'NOT_MATCHED' | 'MATCHES' | 'DIFFERS'; note: string; id?: number | null; extra?: Record<string, any> };

async function applyRow(feed: Feed, r: any, u: AuthUser): Promise<Result> {
  switch (feed.code) {
    case 'CUSTOMERS': {
      const cat = r.category ? await one("SELECT display_value v FROM reference_values WHERE domain_code='ACCOUNT_CATEGORY' AND (UPPER(value_code)=UPPER(?) OR UPPER(display_value)=UPPER(?))", [r.category, r.category]) : null;
      if (r.category && !cat) return { status: 'NOT_MATCHED', note: `Category "${r.category}" is not in the Account Category list` };
      const f = { account_name: r.name, gst_no: r.gst_no, billing_address: r.address, billing_city: r.city, billing_state: r.state,
        billing_postal_code: r.postal_code, phone: r.phone, email_id: r.email, ...(cat ? { category: cat.v } : {}) };
      const a: any = await one('SELECT id FROM accounts WHERE sap_customer_no=?', [r.customer_no]);
      const keys = Object.keys(f).filter((k) => (f as any)[k] !== null && (f as any)[k] !== undefined);
      if (a) {
        await masterDb.query(`UPDATE accounts SET ${keys.map((k) => `\`${k}\`=?`).join(',')}, sap_synced_at=NOW() WHERE id=?`, [...keys.map((k) => (f as any)[k]), a.id]);
        return { status: 'APPLIED', note: 'Customer updated', id: a.id };
      }
      const [x]: any = await masterDb.query(`INSERT INTO accounts (sap_customer_no, ${keys.map((k) => `\`${k}\``).join(',')}, is_active, sap_synced_at) VALUES (?,${keys.map(() => '?').join(',')},1,NOW())`,
        [r.customer_no, ...keys.map((k) => (f as any)[k])]);
      return { status: 'APPLIED', note: 'New customer added', id: x.insertId };
    }
    case 'MATERIALS': {
      const f: any = { product_description: r.description, price: r.price, unit_of_measure: r.unit_of_measure, product_family: r.product_family,
        product_sub_family: r.product_sub_family, is_serialized: r.serialized };
      const keys = Object.keys(f).filter((k) => f[k] !== null && f[k] !== undefined);
      const p: any = await one('SELECT id FROM products WHERE part_code=?', [r.part_code]);
      if (p) {
        await masterDb.query(`UPDATE products SET ${keys.map((k) => `\`${k}\`=?`).join(',')}, sap_synced_at=NOW() WHERE id=?`, [...keys.map((k) => f[k]), p.id]);
        return { status: 'APPLIED', note: 'Product updated', id: p.id };
      }
      const [x]: any = await masterDb.query(`INSERT INTO products (part_code, ${keys.map((k) => `\`${k}\``).join(',')}, is_active, sap_synced_at) VALUES (?,${keys.map(() => '?').join(',')},1,NOW())`,
        [r.part_code, ...keys.map((k) => f[k])]);
      return { status: 'APPLIED', note: 'New product added', id: x.insertId };
    }
    case 'DISPATCH': {
      const p: any = await one('SELECT id FROM products WHERE part_code=?', [r.part_code]);
      if (!p) return { status: 'NOT_MATCHED', note: `Part code ${r.part_code} is not in Products – load Materials first` };
      let acc: any = null;
      if (r.customer_no) {
        acc = await one('SELECT id FROM accounts WHERE sap_customer_no=?', [r.customer_no]);
        if (!acc) return { status: 'NOT_MATCHED', note: `SAP customer ${r.customer_no} is not in Accounts – load Customers first` };
      }
      const a: any = await one('SELECT * FROM assets WHERE serial_no=?', [r.serial_no]);
      if (a && Number(a.part_code_id) !== Number(p.id)) return { status: 'NOT_MATCHED', note: `Serial ${r.serial_no} is already in ENGAGE with another part code – check with SAP` };
      const months = r.warranty_months ?? a?.warranty_from_dod_months ?? null;
      const merged = assets.normalizePayload({ purchase_date: r.dispatch_date, install_date: a?.install_date ? String(a.install_date instanceof Date ? a.install_date.toISOString().slice(0, 10) : a.install_date).slice(0, 10) : null,
        warranty_from_dod_months: months, warranty_from_install_months: a?.warranty_from_install_months ?? null });
      const f: any = { part_code_id: p.id, purchase_date: r.dispatch_date, warranty_from_dod_months: months, warranty_expiry_date: merged.warranty_expiry_date ?? a?.warranty_expiry_date ?? null,
        plant: r.plant, sap_invoice_no: r.sap_invoice_no, ...(acc ? { account_id: acc.id, primary_account_id: a?.primary_account_id ?? acc.id } : {}) };
      const keys = Object.keys(f).filter((k) => f[k] !== null && f[k] !== undefined);
      if (a) {
        await masterDb.query(`UPDATE assets SET ${keys.map((k) => `\`${k}\`=?`).join(',')}, sap_synced_at=NOW() WHERE id=?`, [...keys.map((k) => f[k]), a.id]);
        return { status: 'APPLIED', note: `Asset updated${f.warranty_expiry_date ? ` – warranty to ${String(f.warranty_expiry_date).slice(0, 10)}` : ''}`, id: a.id };
      }
      const [x]: any = await masterDb.query(`INSERT INTO assets (serial_no, ${keys.map((k) => `\`${k}\``).join(',')}, status, sap_synced_at) VALUES (?,${keys.map(() => '?').join(',')},?,NOW())`,
        [r.serial_no, ...keys.map((k) => f[k]), 'Shipped']);
      return { status: 'APPLIED', note: `New asset added${f.warranty_expiry_date ? ` – warranty to ${String(f.warranty_expiry_date).slice(0, 10)}` : ''}`, id: x.insertId };
    }
    case 'STOCK': {
      const place: any = (await one('SELECT id, name FROM locations WHERE sap_plant=? AND COALESCE(sap_storage_location,\'\')=? AND COALESCE(is_active,1)=1', [r.plant, r.storage_location || '']))
        || (await one('SELECT id, name FROM locations WHERE location_code=? AND COALESCE(is_active,1)=1', [r.storage_location || r.plant]));
      if (!place) return { status: 'NOT_MATCHED', note: `No ENGAGE store has SAP plant ${r.plant}${r.storage_location ? ' / storage location ' + r.storage_location : ''} – set it in Inventory → Places` };
      const p: any = await one('SELECT id FROM products WHERE part_code=?', [r.part_code]);
      if (!p) return { status: 'NOT_MATCHED', note: `Part code ${r.part_code} is not in Products` };
      const have = await onHand(masterDb as any, p.id, place.id, 'OK');
      const diff = Number(r.qty) - have;
      return diff === 0
        ? { status: 'MATCHES', note: `${place.name}: SAP ${r.qty} = ENGAGE ${have}`, id: place.id, extra: { engage_qty: have } }
        : { status: 'DIFFERS', note: `${place.name}: SAP ${r.qty}, ENGAGE ${have} (${diff > 0 ? 'SAP has ' + diff + ' more' : 'ENGAGE has ' + -diff + ' more'})`, id: place.id, extra: { engage_qty: have } };
    }
    case 'DOCUMENTS': {
      if (r.doc_kind === 'CHALLAN') {
        const t: any = await one('SELECT id, transfer_number, challan_number FROM stock_transfers WHERE transfer_number=?', [r.reference]);
        if (!t) return { status: 'NOT_MATCHED', note: `Transfer ${r.reference} is not in ENGAGE` };
        if (t.challan_number && t.challan_number !== r.sap_doc_no && !String(t.challan_number).startsWith('DC-')) return { status: 'NOT_MATCHED', note: `Transfer ${r.reference} already has challan ${t.challan_number}` };
        await masterDb.query('UPDATE stock_transfers SET challan_number=? WHERE id=?', [r.sap_doc_no, t.id]);
        await recordAudit('SAP_CHALLAN', 'stock_transfers', t.id, who(u), { challan_number: t.challan_number }, { challan_number: r.sap_doc_no });
        return { status: 'APPLIED', note: `Challan ${r.sap_doc_no} written on transfer ${r.reference}`, id: t.id };
      }
      const k: any = await one('SELECT id, invoice_number, stage FROM cases WHERE case_number=?', [r.reference]);
      if (!k) return { status: 'NOT_MATCHED', note: `Case ${r.reference} is not in ENGAGE` };
      if (k.invoice_number === r.sap_doc_no) return { status: 'APPLIED', note: 'Case already has this invoice', id: k.id };
      if (k.invoice_number) return { status: 'NOT_MATCHED', note: `Case ${r.reference} already has invoice ${k.invoice_number}` };
      try {
        await enterInvoice(k.id, { invoice_number: r.sap_doc_no, invoice_date: r.doc_date }, { ...u, isAdmin: true });
      } catch (e: any) {
        return { status: 'NOT_MATCHED', note: `Case ${r.reference}: ${e?.message || e}` };
      }
      return { status: 'APPLIED', note: `Case ${r.reference} invoiced (${r.sap_doc_no})`, id: k.id };
    }
    case 'POSTINGS': {
      let d: any = await one("SELECT * FROM sap_documents WHERE reference=? AND doc_type IN ('CLAIM_EXPENSE','CLAIM_VISIT','VENDOR_INVOICE') ORDER BY id DESC LIMIT 1", [r.reference]);
      if (!d) { await collectClaims(); d = await one("SELECT * FROM sap_documents WHERE reference=? AND doc_type IN ('CLAIM_EXPENSE','CLAIM_VISIT','VENDOR_INVOICE') ORDER BY id DESC LIMIT 1", [r.reference]); }
      if (!d) return { status: 'NOT_MATCHED', note: `${r.reference} is not waiting for SAP – it must be approved by Finance first` };
      if (d.status === (await nm('SAP_SYNC_STATUS', 'POSTED'))) {
        return d.sap_document_no === r.sap_doc_no
          ? { status: 'APPLIED', note: 'Already posted with this SAP number', id: d.object_id }
          : { status: 'NOT_MATCHED', note: `${r.reference} was already posted as ${d.sap_document_no}` };
      }
      await writeBack(d, r.sap_doc_no, `SAP data (${who(u)})`);
      return { status: 'APPLIED', note: `${r.reference} posted in SAP (${r.sap_doc_no})`, id: d.object_id };
    }
  }
  throw new AppError(400, 'Unknown SAP data type');
}

async function applyOne(feed: Feed, row: any, u: AuthUser) {
  let res: Result;
  try {
    res = await applyRow(feed, row, u);
  } catch (e: any) {
    res = { status: 'NOT_MATCHED', note: String(e?.sqlMessage || e?.message || e).slice(0, 480) };
  }
  const extra = res.extra || {};
  await masterDb.query(`UPDATE ${feed.table} SET apply_status=?, apply_note=?, applied_at=${res.status === 'NOT_MATCHED' ? 'NULL' : 'NOW()'}, engage_id=?${Object.keys(extra).map((k) => `, \`${k}\`=?`).join('')} WHERE id=?`,
    [await STATUS(res.status), res.note.slice(0, 500), res.id ?? null, ...Object.values(extra), row.id]);
  return res;
}

// ---------------------------------------------------------------- loading

export async function load(u: AuthUser, feedKey: string, rowsIn: Row[], source: 'UPLOAD' | 'PUSH', fileName: string, save: boolean) {
  const feed = feedOf(feedKey);
  if (source === 'UPLOAD') mayLoad(u, feedKey);
  if (!rowsIn.length) throw new AppError(400, 'No rows');
  if (rowsIn.length > 20000) throw new AppError(400, 'Send at most 20000 rows at a time');
  const errors: { row: number; message: string }[] = [];
  const good: { row: number; rec: Record<string, any> }[] = [];
  const seen = new Map<string, number>();
  rowsIn.forEach((raw, i) => {
    const row = i + 2;
    const { rec, problem } = clean(feed, raw);
    if (problem) return errors.push({ row, message: problem });
    const k = feed.key.map((x) => String(rec[x] ?? '').toUpperCase()).join('|');
    if (seen.has(k)) return errors.push({ row, message: `Same as row ${seen.get(k)} (${feed.key.join(' + ')})` });
    seen.set(k, row);
    good.push({ row, rec });
  });
  const summary = { feed: feedKey, rows: rowsIn.length, valid: good.length, errors };
  if (!save || errors.length) return { ...summary, saved: 0 };

  const [run]: any = await masterDb.query('INSERT INTO sap_feed_runs (feed, source, file_name, rows_total, loaded_by) VALUES (?,?,?,?,?)',
    [await nm('SAP_FEED', feed.code), await nm('SAP_FEED_SOURCE', source), fileName || null, good.length, who(u)]);
  const runId = run.insertId;
  // 1. keep exactly what SAP sent (all rows or none)
  const conn = await masterDb.getConnection();
  const ids: number[] = [];
  try {
    await conn.beginTransaction();
    const cols = feed.cols.map((c) => c.key);
    for (const g of good) {
      const vals = cols.map((c) => g.rec[c]);
      const [x]: any = await conn.query(
        `INSERT INTO ${feed.table} (${cols.map((c) => `\`${c}\``).join(',')}, run_id, apply_status, apply_note, applied_at)
         VALUES (${cols.map(() => '?').join(',')}, ?, NULL, NULL, NULL)
         ON DUPLICATE KEY UPDATE ${cols.filter((c) => !feed.key.includes(c)).map((c) => `\`${c}\`=VALUES(\`${c}\`)`).join(',')}, run_id=VALUES(run_id), apply_status=NULL, apply_note=NULL, applied_at=NULL, id=LAST_INSERT_ID(id)`,
        [...vals, runId]);
      ids.push(x.insertId);
    }
    await conn.commit();
  } catch (e: any) {
    await conn.rollback();
    await masterDb.query('DELETE FROM sap_feed_runs WHERE id=?', [runId]);
    throw new AppError(400, `Nothing was saved: ${e?.sqlMessage || e?.message || e}`);
  } finally {
    conn.release();
  }
  // 2. apply each row to ENGAGE
  const counts: Record<string, number> = {};
  for (const id of ids) {
    const row: any = await one(`SELECT * FROM ${feed.table} WHERE id=?`, [id]);
    for (const k of ['dispatch_date', 'doc_date', 'posting_date', 'stock_date']) if (row[k] instanceof Date) row[k] = toIso(row[k]);
    const r = await applyOne(feed, row, u);
    counts[r.status] = (counts[r.status] || 0) + 1;
  }
  const applied = (counts.APPLIED || 0) + (counts.MATCHES || 0) + (counts.DIFFERS || 0);
  await masterDb.query('UPDATE sap_feed_runs SET rows_applied=?, rows_not_matched=? WHERE id=?', [applied, counts.NOT_MATCHED || 0, runId]);
  await recordAudit('SAP_DATA_LOADED', feed.table, runId, who(u), null, { rows: ids.length, ...counts, source, file: fileName });
  return { ...summary, saved: ids.length, run_id: runId, applied: counts.APPLIED || 0, not_matched: counts.NOT_MATCHED || 0, matches: counts.MATCHES || 0, differs: counts.DIFFERS || 0 };
}
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function uploadFile(u: AuthUser, feedKey: string, buf: Buffer, fileName: string, save: boolean) {
  const feed = feedOf(feedKey);
  mayLoad(u, feedKey);
  if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, 'No file received');
  const rows = await readRows(buf, fileName);
  if (rows.length < 2) throw new AppError(400, 'The file has no data rows under the header');
  // headers may be our keys or the labels in the template
  const byLabel = new Map(feed.cols.flatMap((c) => [[headerKey(c.key), c.key], [headerKey(c.label), c.key]]));
  const head = rows[0].map((h) => byLabel.get(headerKey(h)) || '');
  const missing = feed.cols.filter((c) => c.required && !head.includes(c.key)).map((c) => c.label);
  if (missing.length) return { feed: feedKey, rows: rows.length - 1, valid: 0, errors: [{ row: 1, message: `Missing column(s): ${missing.join(', ')}` }], saved: 0 };
  // the template's second row explains the columns – skip it if it was left in
  const firstLabel = headerKey(feed.cols.find((c) => c.key === head.find(Boolean))?.label || '');
  const body = rows.slice(1).filter((r, i) => !(i === 0 && firstLabel && headerKey(String(r[head.findIndex(Boolean)] ?? '')) === firstLabel));
  const recs = body.map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? '')]).filter(([h]) => h)) as Row);
  const res: any = await load(u, feedKey, recs, 'UPLOAD', fileName, save);
  if (body.length < rows.length - 1) res.errors = res.errors.map((e: any) => ({ ...e, row: e.row + 1 }));
  return res;
}

/** SAP sends the data itself: POST /api/sap/inbound/feed/:feed  { rows: [ {customer_no, name, …}, … ] } */
export async function push(feedKey: string, body: any) {
  const rows = Array.isArray(body?.rows) ? body.rows : null;
  if (!rows) throw new AppError(400, 'Send { "rows": [ … ] }');
  const admin: any = await one("SELECT u.id, u.user_id FROM users u JOIN user_profiles p ON p.id=u.profile_id WHERE p.name='System Administrator' AND COALESCE(u.is_active,1)=1 ORDER BY u.id LIMIT 1", []);
  const sys = { id: admin?.id || 0, userId: 'sap', name: 'SAP', isAdmin: true, profileName: 'System Administrator' } as AuthUser;
  return load(sys, feedKey, rows.map((r: any) => Object.fromEntries(Object.entries(r || {}).map(([k, v]) => [headerKey(k), v == null ? '' : String(v)]))), 'PUSH', 'SAP push', true);
}

export async function template(u: AuthUser, feedKey: string) {
  const feed = feedOf(feedKey);
  mayLoad(u, feedKey);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(feedKey);
  ws.addRow(feed.cols.map((c) => c.key)).font = { bold: true };
  ws.addRow(feed.cols.map((c) => c.label + (c.required ? ' *' : ''))).font = { italic: true, color: { argb: 'FF6B7280' } };
  ws.columns.forEach((c) => (c.width = 24));
  const h = wb.addWorksheet('How to fill');
  h.addRows([[`SAP data – ${await nm('SAP_FEED', feed.code)}`], [],
    ['Row 1 = column names (keep them). Row 2 = what each column means – delete row 2 before uploading, or leave it: a row whose first cell is the label is skipped.'],
    ['Columns marked * are required. Dates: 2026-12-01, 01.12.2026 or 20261201. The SAP export columns can be renamed to these names.'],
    ...feed.help.map((x) => [x]),
    ['The whole file is checked first – if any row has a problem nothing is saved. Rows that cannot be matched are kept as "Not matched" with the reason.']]);
  h.getColumn(1).width = 130;
  return { name: `sap_${feedKey}_template.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}

// ---------------------------------------------------------------- screens

export async function overview(u: AuthUser) {
  const out: any[] = [];
  for (const [key, f] of Object.entries(FEEDS)) {
    try { mayLoad(u, key); } catch { continue; }
    const [[c]]: any = await masterDb.query(`SELECT COUNT(*) total, SUM(apply_status=?) not_matched, SUM(apply_status=?) differs, MAX(received_at) last_at FROM ${f.table}`,
      [await STATUS('NOT_MATCHED'), await STATUS('DIFFERS')]);
    const last: any = await one('SELECT source, file_name, loaded_by, loaded_at, rows_total, rows_applied, rows_not_matched FROM sap_feed_runs WHERE feed=? ORDER BY id DESC LIMIT 1', [await nm('SAP_FEED', f.code)]);
    out.push({ key, name: await nm('SAP_FEED', f.code), total: Number(c.total), not_matched: Number(c.not_matched || 0), differs: Number(c.differs || 0), last, columns: f.cols });
  }
  if (!out.length) throw new AppError(403, 'You cannot open SAP data');
  return out;
}

export async function rows(u: AuthUser, feedKey: string, q: { status?: string; search?: string }) {
  const feed = feedOf(feedKey);
  mayLoad(u, feedKey);
  const where: string[] = [];
  const args: any[] = [];
  if (q.status) { where.push('apply_status=?'); args.push(await STATUS(q.status)); }
  if (q.search) { where.push(`CONCAT_WS(' ', ${feed.key.map((k) => `\`${k}\``).join(',')}) LIKE ?`); args.push(`%${q.search}%`); }
  const [r] = await masterDb.query(`SELECT * FROM ${feed.table} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY received_at DESC, id DESC LIMIT 500`, args);
  return r;
}

/** Apply again the rows that did not match (after the master was fixed) */
export async function reapply(u: AuthUser, feedKey: string) {
  const feed = feedOf(feedKey);
  mayLoad(u, feedKey);
  const [list]: any = await masterDb.query(`SELECT * FROM ${feed.table} WHERE apply_status=? ${feed.code === 'STOCK' ? 'OR apply_status=?' : ''} ORDER BY id`,
    [await STATUS('NOT_MATCHED'), await STATUS('DIFFERS')]);
  const counts: Record<string, number> = {};
  for (const row of list) {
    for (const k of ['dispatch_date', 'doc_date', 'posting_date', 'stock_date']) if (row[k] instanceof Date) row[k] = toIso(row[k]);
    const r = await applyOne(feed, row, u);
    counts[r.status] = (counts[r.status] || 0) + 1;
  }
  await recordAudit('SAP_DATA_REAPPLIED', feed.table, '-', who(u), null, { rows: list.length, ...counts });
  return { rows: list.length, applied: counts.APPLIED || 0, not_matched: counts.NOT_MATCHED || 0, matches: counts.MATCHES || 0, differs: counts.DIFFERS || 0 };
}

export async function runs(u: AuthUser) {
  if (!u.isAdmin && !['Finance', 'Main Store (Inventory)'].includes(String(u.profileName))) throw new AppError(403, 'Not allowed');
  const [r] = await masterDb.query('SELECT * FROM sap_feed_runs ORDER BY id DESC LIMIT 100');
  return r;
}
