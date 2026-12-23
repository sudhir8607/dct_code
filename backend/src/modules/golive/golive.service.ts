import ExcelJS from 'exceljs';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import * as st from '../inventory/stock.service';
import { nm, one } from '../inventory/stock.service';
import { findSch, insertCase } from '../call-centre/call-centre.service';
import { addCaseHistory } from '../cases/case-events';
import { readRows, headerKey } from '../import/import.routes';

/**
 * Phase 17 – testing, data loading and go-live
 * 17.2 / 17.3 opening stock and open cases from the old system (SFDC) from Excel – checked first, all rows or none
 * 17.5 go live one circle at a time
 * readiness check – what is still missing before a circle goes live
 */

const adminOnly = (u: AuthUser) => { if (!u.isAdmin) throw new AppError(403, 'Only the admin'); };
const who = (u: AuthUser) => `${u.name} (${u.userId})`;

// ---------------------------------------------------------------- 17.5 live circles

export async function liveCircles(): Promise<number[] | null> {
  const r: any = await one("SELECT setting_value FROM app_settings WHERE setting_key='LIVE_CIRCLES'", []);
  const ids = String(r?.setting_value || '').split(',').map((x) => Number(x.trim())).filter(Boolean);
  return ids.length ? ids : null; // null = all circles live
}

/** Called before the Call Centre opens a case: a circle that is not live yet keeps using the old system */
export async function mustBeLive(circleId: number | null) {
  const live = await liveCircles();
  if (!live || !circleId) return;
  if (!live.includes(Number(circleId))) {
    const c: any = await one('SELECT circle_name FROM circles WHERE id=?', [circleId]);
    throw new AppError(400, `${c?.circle_name || 'This circle'} is not live on ENGAGE yet – log this call in the old system (SFDC).`);
  }
}

export async function setLiveCircles(u: AuthUser, ids: unknown) {
  adminOnly(u);
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
  if (list.length) {
    const [found]: any = await masterDb.query('SELECT id FROM circles WHERE id IN (?)', [list]);
    if (found.length !== new Set(list).size) throw new AppError(400, 'Unknown circle in the list');
  }
  const before = await liveCircles();
  await masterDb.query("UPDATE app_settings SET setting_value=?, updated_by=? WHERE setting_key='LIVE_CIRCLES'", [list.join(','), who(u)]);
  await recordAudit('LIVE_CIRCLES', 'app_settings', 'LIVE_CIRCLES', who(u), { circles: before }, { circles: list });
  return { live: list.length ? list : 'all' };
}

// ---------------------------------------------------------------- readiness

type Check = { area: string; item: string; count: number; ok: boolean; tip: string };
const n = async (sql: string, args: unknown[] = []) => Number(((await masterDb.query(sql, args)) as any)[0][0]?.n || 0);

export async function readiness(u: AuthUser) {
  adminOnly(u);
  const live = await liveCircles();
  const cw = live ? ` AND c.id IN (${live.join(',')})` : '';
  const checks: Check[] = [];
  const add = (area: string, item: string, count: number, tip: string, okWhenZero = true) => checks.push({ area, item, count, ok: okWhenZero ? count === 0 : count > 0, tip });
  // people
  add('People', 'Active users with no email and no mobile', await n(
    `SELECT COUNT(*) n FROM users u LEFT JOIN contacts k ON k.id = u.contact_id WHERE COALESCE(u.is_active,1)=1
       AND COALESCE(NULLIF(u.email,''), k.email_id) IS NULL AND COALESCE(NULLIF(u.mobile,''), k.mobile, k.phone) IS NULL`), 'Messages (SMS / email) cannot reach them – Users screen');
  add('People', 'Users who claim expenses with no grade', await n(
    `SELECT COUNT(*) n FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE COALESCE(u.is_active,1)=1 AND u.grade_id IS NULL
       AND p.name IN ('Engineer','Service Centre Head (SCH)','Zonal Head / RSH','Commercial','Main Store (Inventory)','Repair Centre (NRC)','Call Centre','Call Centre Head')`), 'Expense limits need the grade – Users screen');
  add('People', 'Users without a profile', await n('SELECT COUNT(*) n FROM users WHERE COALESCE(is_active,1)=1 AND profile_id IS NULL'), 'They can open nothing – Users screen');
  add('People', 'Zonal Head users', await n("SELECT COUNT(*) n FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE p.name='Zonal Head / RSH' AND COALESCE(u.is_active,1)=1"), '2nd visit and claim approvals need a Zonal Head', false);
  add('People', 'Finance users', await n("SELECT COUNT(*) n FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE p.name='Finance' AND COALESCE(u.is_active,1)=1"), 'Claims and expenses end with Finance', false);
  // circles
  add('Circles', 'Live circles with no SCH (Battery / Power / EV manager)', await n(
    `SELECT COUNT(*) n FROM circles c WHERE COALESCE(c.is_active,1)=1 AND c.battery_manager_id IS NULL AND c.power_manager_id IS NULL AND c.ev_manager_id IS NULL${cw}`), 'New cases would have no owner – Circles screen');
  add('Circles', 'Live circles with no SCH store', await n(
    `SELECT COUNT(*) n FROM circles c WHERE COALESCE(c.is_active,1)=1 AND NOT EXISTS (SELECT 1 FROM locations l WHERE l.circle_id = c.id AND l.location_type=? AND COALESCE(l.is_active,1)=1)${cw}`, [await nm('STOCK_PLACE_TYPE', 'SCH_STORE')]), 'Stock requests from the circle have nowhere to go – Inventory → Places');
  add('Circles', 'Live circles with no engineer', await n(
    `SELECT COUNT(*) n FROM circles c WHERE COALESCE(c.is_active,1)=1 AND NOT EXISTS (SELECT 1 FROM service_resources r WHERE r.circle_id = c.id AND COALESCE(r.is_active,1)=1)${cw}`), 'Visits cannot be assigned – Service Resources');
  // sites and assets
  add('Sites', 'Active sites with no service engineer mapped', await n(
    `SELECT COUNT(*) n FROM sites s LEFT JOIN circles c ON c.id = s.circle_id WHERE COALESCE(s.is_active,1)=1 AND s.service_resource_id IS NULL${live ? ` AND s.circle_id IN (${live.join(',')})` : ''}`), 'Visits go to the least-busy engineer instead – Sites screen');
  add('Sites', 'Assets with unknown warranty (no warranty end date)', await n('SELECT COUNT(*) n FROM assets WHERE warranty_expiry_date IS NULL'), 'Call Centre cannot tell CM from Paid Repair – Assets (dispatch / install date)');
  // products and stock
  add('Products', 'Active products with no price (Paid Repair quotes)', await n('SELECT COUNT(*) n FROM products WHERE COALESCE(is_active,1)=1 AND (price IS NULL OR price=0)'), 'Quotes need a price – Products / Price Books');
  add('Stock', 'Stock places with no minimum stock levels', await n(
    `SELECT COUNT(*) n FROM locations l WHERE COALESCE(l.is_active,1)=1 AND COALESCE(l.inventory_location,1)=1 AND l.location_type IN (?, ?)
       AND NOT EXISTS (SELECT 1 FROM stock_levels s WHERE s.location_id = l.id AND s.is_active=1)`, [await nm('STOCK_PLACE_TYPE', 'MAIN_STORE'), await nm('STOCK_PLACE_TYPE', 'SCH_STORE')]), 'Automatic product requests (MSL) will not run – Inventory → Levels');
  add('Stock', 'Opening stock loaded (items)', await n("SELECT COUNT(*) n FROM inventory_transactions WHERE transaction_type=?", [await nm('STOCK_TXN_TYPE', 'OPENING')]), 'Load opening stock below before go-live', false);
  // connections
  const conn = (k: string) => (process.env[k] ? 1 : 0);
  checks.push({ area: 'Connections', item: 'Email server (SMTP_HOST)', count: conn('SMTP_HOST'), ok: !!conn('SMTP_HOST'), tip: 'Emails wait in the message log until set – backend .env' });
  checks.push({ area: 'Connections', item: 'SMS gateway (SMS_HTTP_URL)', count: conn('SMS_HTTP_URL'), ok: !!conn('SMS_HTTP_URL'), tip: 'SMS wait in the message log until set – backend .env' });
  checks.push({ area: 'Connections', item: 'SAP link (SAP_API_URL)', count: conn('SAP_API_URL'), ok: !!conn('SAP_API_URL'), tip: 'SAP documents wait in SAP Link until set – backend .env' });
  checks.push({ area: 'Connections', item: 'App address for links (APP_URL)', count: conn('APP_URL'), ok: !!conn('APP_URL'), tip: 'Links in SMS / email point to localhost until set – backend .env' });
  // security
  const testUsers = await n("SELECT COUNT(*) n FROM users WHERE user_id LIKE 'test.%' AND COALESCE(is_active,1)=1");
  checks.push({ area: 'Security', item: 'Test users still active', count: testUsers, ok: testUsers === 0, tip: 'Switch off test.* users before go-live – Users screen' });
  const [circles] = await masterDb.query('SELECT id, circle_name AS name, zone_id FROM circles WHERE COALESCE(is_active,1)=1 ORDER BY circle_name');
  return { checks, ready: checks.filter((c) => !c.ok).length, live: live || 'all', circles };
}

// ---------------------------------------------------------------- 17.2 / 17.3 loading from Excel

const KINDS = {
  opening_stock: {
    name: 'Opening stock',
    columns: ['place *', 'part_code *', 'qty *', 'condition', 'serial_numbers', 'received_date'],
    help: [
      'One row per place and part. place = stock place name (Inventory → Places). condition = OK (default), Faulty, BER or Scrap.',
      'Serial-numbered parts: list the serial numbers separated by spaces or commas – their count must equal qty.',
      'received_date (YYYY-MM-DD) keeps the age of the stock so oldest-first issue works; blank = today.',
    ],
  },
  open_cases: {
    name: 'Open cases from the old system (SFDC)',
    columns: ['old_case_number *', 'case_type *', 'stage', 'circle *', 'site_id', 'serial_no', 'account', 'reported_date', 'description *', 'caller_name', 'caller_mobile', 'engineer_user_id'],
    help: [
      'One row per open case in the old system. old_case_number is kept on the case and cannot be loaded twice.',
      'case_type: as in the Case Type list (e.g. Corrective Maintenance, Paid Repair, Preventive Maintenance). stage: as in the Case Stage list; blank = Assigned to Dispatcher.',
      'circle: circle name or SAP business place code. site_id / serial_no: as in the Sites / Assets masters. The SCH of the circle becomes the owner.',
      'engineer_user_id: login id of the engineer working on it (optional).',
    ],
  },
} as const;
type Kind = keyof typeof KINDS;
const kindOf = (k: string): Kind => { if (!(k in KINDS)) throw new AppError(404, 'Unknown upload'); return k as Kind; };

export async function template(u: AuthUser, k: string) {
  adminOnly(u);
  const kind = KINDS[kindOf(k)];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind.name.slice(0, 31));
  ws.addRow([...kind.columns]).font = { bold: true };
  ws.columns.forEach((c) => (c.width = 22));
  const h = wb.addWorksheet('How to fill');
  h.addRows([[kind.name], [], ...kind.help.map((x) => [x]), ['Columns marked * are required. The whole file is checked first – if any row has a problem nothing is saved.']]);
  h.getColumn(1).width = 120;
  return { name: `${k}_template.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
async function lovCodeOf(domain: string, v: string): Promise<string | null> {
  const r: any = await one('SELECT value_code FROM reference_values WHERE domain_code=? AND is_active=1 AND (UPPER(value_code)=UPPER(?) OR UPPER(display_value)=UPPER(?)) LIMIT 1', [domain, v, v]);
  return r?.value_code || null;
}

export async function upload(u: AuthUser, k: string, buf: Buffer, filename: string, save: boolean) {
  adminOnly(u);
  const kind = kindOf(k);
  if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, 'No file received');
  const rows = await readRows(buf, filename);
  if (rows.length < 2) throw new AppError(400, 'The file has no data rows under the header');
  if (rows.length - 1 > 5000) throw new AppError(400, 'Upload at most 5000 rows at a time');
  const head = rows[0].map(headerKey);
  const need = KINDS[kind].columns.filter((c) => c.endsWith('*')).map((c) => headerKey(c));
  const missingCols = need.filter((c) => !head.includes(c));
  if (missingCols.length) return { rows: rows.length - 1, valid: 0, errors: [{ row: 1, message: `Missing column(s): ${missingCols.join(', ')}` }], saved: 0 };
  const recs = rows.slice(1).map((r, i) => ({ row: i + 2, v: Object.fromEntries(head.map((h, c) => [h, String(r[c] ?? '').trim()])) as Record<string, string> }))
    .filter((r) => Object.values(r.v).some(Boolean));
  const errors: { row: number; message: string }[] = [];
  const ready: any[] = [];
  const seen = new Set<string>();

  for (const { row, v } of recs) {
    const miss = need.filter((c) => !v[c]);
    if (miss.length) { errors.push({ row, message: `Missing ${miss.join(', ')}` }); continue; }
    try {
      if (kind === 'opening_stock') {
        const place: any = await one('SELECT id, name FROM locations WHERE UPPER(name)=UPPER(?) AND COALESCE(is_active,1)=1', [v.place]);
        if (!place) throw new Error(`place "${v.place}" not found`);
        const prod: any = await one('SELECT id, part_code, is_serialized FROM products WHERE part_code=?', [v.part_code]);
        if (!prod) throw new Error(`part code ${v.part_code} not found`);
        const qty = Number(v.qty);
        if (!(qty > 0) || !Number.isInteger(qty)) throw new Error('qty must be a whole number more than 0');
        const cond = v.condition ? await lovCodeOf('STOCK_STATUS', v.condition) : 'OK';
        if (!cond) throw new Error(`condition "${v.condition}" is not in the Stock Status list`);
        const serials = v.serial_numbers ? v.serial_numbers.split(/[\s,;]+/).filter(Boolean) : [];
        if (Number(prod.is_serialized)) {
          if (serials.length !== qty) throw new Error(`${prod.part_code} needs ${qty} serial number(s), got ${serials.length}`);
          for (const s of serials) {
            if (seen.has(`${prod.id}|${s}`)) throw new Error(`serial ${s} is in the file twice`);
            seen.add(`${prod.id}|${s}`);
            const ex: any = await one('SELECT location_id FROM stock_serials WHERE product_id=? AND serial_no=? AND location_id IS NOT NULL', [prod.id, s]);
            if (ex) throw new Error(`serial ${s} is already in stock`);
          }
        } else if (serials.length) throw new Error(`${prod.part_code} is counted, not tracked by serial number`);
        if (v.received_date && (!DATE.test(v.received_date) || v.received_date > new Date().toISOString().slice(0, 10))) throw new Error('received_date must be YYYY-MM-DD and not in the future');
        ready.push({ row, place, prod, qty, cond, serials, receivedAt: v.received_date || null });
      } else {
        const old = v.old_case_number;
        if (seen.has(old)) throw new Error(`old case ${old} is in the file twice`);
        seen.add(old);
        const dup: any = await one('SELECT case_number FROM cases WHERE legacy_case_number=?', [old]);
        if (dup) throw new Error(`old case ${old} was already loaded as ${dup.case_number}`);
        const type = await lovCodeOf('CASE_TYPE', v.case_type);
        if (!type) throw new Error(`case_type "${v.case_type}" is not in the Case Type list`);
        const stage = v.stage ? await lovCodeOf('CASE_STAGE', v.stage) : 'ASSIGNED_TO_DISPATCHER';
        if (!stage) throw new Error(`stage "${v.stage}" is not in the Case Stage list`);
        if (['RESOLVED', 'INVOICED', 'REJECTED'].includes(stage)) throw new Error('only open cases are brought over');
        const circle: any = await one('SELECT id, zone_id FROM circles WHERE UPPER(circle_name)=UPPER(?) OR bp_code=? OR UPPER(sap_circle_name)=UPPER(?) LIMIT 1', [v.circle, v.circle, v.circle]);
        if (!circle) throw new Error(`circle "${v.circle}" not found`);
        let site: any = null;
        if (v.site_id) { site = await one('SELECT id, account_id FROM sites WHERE site_id=? OR site_name=? LIMIT 1', [v.site_id, v.site_id]); if (!site) throw new Error(`site ${v.site_id} not found`); }
        let asset: any = null;
        if (v.serial_no) { asset = await one('SELECT id, site_id, warranty_expiry_date FROM assets WHERE serial_no=? LIMIT 1', [v.serial_no]); if (!asset) throw new Error(`serial ${v.serial_no} not found in Assets`); }
        let account: any = null;
        if (v.account) { account = await one('SELECT id FROM accounts WHERE account_name=? OR sap_customer_no=? LIMIT 1', [v.account, v.account]); if (!account) throw new Error(`account ${v.account} not found`); }
        let engineer: any = null;
        if (v.engineer_user_id) { engineer = await one('SELECT id FROM users WHERE user_id=? AND COALESCE(is_active,1)=1', [v.engineer_user_id]); if (!engineer) throw new Error(`engineer ${v.engineer_user_id} not found`); }
        if (v.reported_date && (!DATE.test(v.reported_date) || v.reported_date > new Date().toISOString().slice(0, 10))) throw new Error('reported_date must be YYYY-MM-DD and not in the future');
        ready.push({ row, old, type, stage, circle, site, asset, account, engineer, v });
      }
    } catch (e: any) {
      errors.push({ row, message: e?.message || String(e) });
    }
  }
  const summary = { rows: recs.length, valid: ready.length, errors };
  if (!save || errors.length) return { ...summary, saved: 0 };

  const conn = await masterDb.getConnection();
  const made: string[] = [];
  try {
    await conn.beginTransaction();
    for (const r of ready) {
      try {
        if (kind === 'opening_stock') {
          await st.addStock(conn, r.place.id, { type: 'OPENING', productId: r.prod.id, qty: r.qty, status: r.cond, serials: r.serials, ref: `Opening stock – ${filename}`, remarks: 'Go-live opening stock', user: u }, null, r.receivedAt);
          made.push(`${r.place.name}/${r.prod.part_code}`);
        } else {
          const sch = await findSch(r.circle.id, null);
          const status = r.stage === 'PENDING_QUOTATION' || r.stage === 'PENDING_SCH_CONFIRMATION' ? 'NEW' : 'IN_PROCESS';
          const c = await insertCase(conn, {
            subject: r.v.description.slice(0, 250), description: r.v.description, case_type: await nm('CASE_TYPE', r.type), stage: await nm('CASE_STAGE', r.stage),
            status: await nm('CASE_STATUS', status), case_origin: 'SFDC',
            circle_id: r.circle.id, zone_id: r.circle.zone_id, site_id: r.site?.id || r.asset?.site_id || null, asset_id: r.asset?.id || null,
            account_id: r.account?.id || r.site?.account_id || null, sch_user_id: sch, owner_user_id: sch, engineer_user_id: r.engineer?.id || null,
            warranty_status: r.asset ? await nm('WARRANTY_STATUS', !r.asset.warranty_expiry_date ? 'UNKNOWN' : String(r.asset.warranty_expiry_date).slice(0, 10) >= new Date().toISOString().slice(0, 10) ? 'UNDER' : 'OUT') : null, caller_name: r.v.caller_name || null, caller_mobile: r.v.caller_mobile || null,
            reported_at: r.v.reported_date || null, created_by_user_id: u.id, legacy_case_number: r.old, legacy_source: 'SFDC',
          }, who(u));
          await addCaseHistory(conn, c.id, 'legacy_case_number', null, r.old, who(u), `Brought over from SFDC (${filename})`);
          made.push(`${r.old} → ${c.case_number}`);
        }
      } catch (e: any) {
        throw new AppError(400, `Row ${r.row}: ${e?.message || e}. Nothing was saved.`);
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  await recordAudit(kind === 'opening_stock' ? 'OPENING_STOCK_LOADED' : 'OPEN_CASES_LOADED', kind, filename || '-', who(u), null, { rows: made.length });
  return { ...summary, saved: made.length, made: made.slice(0, 200) };
}
