import ExcelJS from 'exceljs';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { nm } from '../inventory/stock.service';
import * as st from '../inventory/stock.service';

/**
 * Phase 14 – Dashboards and reports
 * 14.1 tiles for each role, each with a link to the screen where the work is done
 * 14.2 reports, 14.3 filters (date, zone, circle) and Excel download
 * Who sees what: admin and head-office profiles see everything; Zonal Head their zone; SCH their circle(s); others only their own tiles.
 */

type Tile = { group: string; label: string; value: number | string; link: string; tone?: 'warn' | 'bad' | 'good' };
/** Status names come from the list master: {DOMAIN.CODE} in SQL becomes the quoted display name */
async function lov(sql: string): Promise<string> {
  const tokens = [...new Set(sql.match(/\{[A-Z_]+\.[A-Z_]+\}/g) || [])];
  for (const t of tokens) {
    const [d, c] = t.slice(1, -1).split('.');
    sql = sql.split(t).join(masterDb.escape(await nm(d, c)));
  }
  return sql;
}
const q = async (sql: string, args: unknown[] = []) => Number(((await masterDb.query(await lov(sql), args)) as any)[0][0]?.n || 0);

const HEAD_OFFICE = ['System Administrator', 'HOD', 'Finance', 'Commercial', 'Main Store (Inventory)', 'Repair Centre (NRC)', 'Call Centre Head', 'Call Centre'];
const is = (u: AuthUser, ...names: string[]) => u.isAdmin || names.includes(String(u.profileName));

/** Circles a user may see in reports: null = all */
async function myCircles(u: AuthUser): Promise<number[] | null> {
  if (u.isAdmin || HEAD_OFFICE.includes(String(u.profileName))) return null;
  if (u.profileName === 'Zonal Head / RSH') {
    const [r]: any = await masterDb.query('SELECT id FROM circles WHERE zone_id=?', [u.zoneId || 0]);
    return r.map((x: any) => x.id);
  }
  const [r]: any = await masterDb.query(
    'SELECT id FROM circles WHERE id=? OR battery_manager_id=? OR power_manager_id=? OR ev_manager_id=?', [u.circleId || 0, u.id, u.id, u.id]);
  return r.map((x: any) => x.id);
}
const inList = (ids: number[]) => (ids.length ? ids.join(',') : '0');

// ---------------------------------------------------------------- 14.1 dashboards

export async function dashboard(u: AuthUser) {
  const tiles: Tile[] = [];
  const add = (t: Tile) => tiles.push(t);
  const mine = await q("SELECT COUNT(*) n FROM workflow_instances WHERE current_assignee_user_id=? AND status={APPROVAL_STATUS.PENDING}", [u.id]);
  add({ group: 'For me', label: 'Approvals waiting for me', value: mine, link: '/m/approvals', tone: mine ? 'warn' : undefined });
  const unread = await q('SELECT COUNT(*) n FROM notifications WHERE recipient_user_id=? AND read_at IS NULL', [u.id]);
  add({ group: 'For me', label: 'Unread messages', value: unread, link: '' });

  const circles = await myCircles(u);
  const cw = circles ? ` AND k.circle_id IN (${inList(circles)})` : '';
  
  if (is(u, 'Call Centre', 'Call Centre Head')) {
    const g = 'Call Centre';
    add({ group: g, label: "Cases opened today", value: await q('SELECT COUNT(*) n FROM cases WHERE DATE(created_at)=CURDATE()' + (u.isAdmin || u.profileName === 'Call Centre Head' ? '' : ' AND created_by_user_id=?'), [u.id]), link: '/m/cases' });
    add({ group: g, label: 'Drafts waiting for the engineer', value: await q('SELECT COUNT(*) n FROM pre_registration_cases WHERE draft_status={DRAFT_STATUS.DRAFT}'), link: '/m/case_registration', tone: 'warn' });
    add({ group: g, label: 'Open cases', value: await q('SELECT COUNT(*) n FROM cases WHERE status NOT IN ({CASE_STATUS.CLOSED}, {CASE_STATUS.REJECTED})'), link: '/m/cases' });
    add({ group: g, label: 'Approved quotes to send', value: await q('SELECT COUNT(*) n FROM quotes WHERE status={QUOTE_STATUS.APPROVED_BY_COMMERCIAL}'), link: '/m/paid_repair' });
  }
  if (is(u, 'Engineer', 'Vendor')) {
    const g = 'My work';
    add({ group: g, label: 'My open jobs', value: await q("SELECT COUNT(*) n FROM service_appointments WHERE engineer_user_id=? AND status NOT IN ({SA_STATUS.COMPLETED}, {SA_STATUS.CANNOT_COMPLETE}, {SA_STATUS.SUBSEQUENTLY_COMPLETED}, {SA_STATUS.REJECTED})", [u.id]), link: '/m/field_service', tone: 'warn' });
    add({ group: g, label: 'Jobs completed this month', value: await q("SELECT COUNT(*) n FROM service_appointments WHERE engineer_user_id=? AND status={SA_STATUS.COMPLETED} AND actual_end >= DATE_FORMAT(CURDATE(),'%Y-%m-01')", [u.id]), link: '/m/field_service', tone: 'good' });
    const place = await st.one('SELECT id FROM locations WHERE owner_user_id=? AND COALESCE(is_active,1)=1 LIMIT 1', [u.id]);
    if (place) add({ group: g, label: 'Items in my stock (OK)', value: await q("SELECT (SELECT COALESCE(SUM(qty),0) FROM stock_lots WHERE location_id=? AND stock_status={STOCK_STATUS.OK}) + (SELECT COUNT(*) FROM stock_serials WHERE location_id=? AND stock_status={STOCK_STATUS.OK}) n", [place.id, place.id]), link: '/m/inventory' });
    add({ group: g, label: 'My claims in progress', value: await q("SELECT COUNT(*) n FROM service_appointments WHERE engineer_user_id=? AND claim_status IN ({SA_CLAIM_STATUS.TO_BE_CLAIMED}, {SA_CLAIM_STATUS.CLAIMED}, {SA_CLAIM_STATUS.SUBMITTED}, {SA_CLAIM_STATUS.PENDING_SCH}, {SA_CLAIM_STATUS.APPROVED_BY_SCH}, {SA_CLAIM_STATUS.PENDING_RSH}, {SA_CLAIM_STATUS.APPROVED_BY_RSH}, {SA_CLAIM_STATUS.PENDING_FINANCE}, {SA_CLAIM_STATUS.IN_WCC})", [u.id]), link: '/m/field_service' });
    add({ group: g, label: 'My expenses waiting', value: await q("SELECT COUNT(*) n FROM expenses WHERE claimant_user_id=? AND status NOT IN ({EXPENSE_STATUS.DRAFT}, {EXPENSE_STATUS.POSTED_IN_SAP}, {EXPENSE_STATUS.APPROVED_BY_FINANCE}, {EXPENSE_STATUS.NON_PAYABLE}) AND status NOT LIKE 'Rejected%'", [u.id]), link: '/m/expense_management' });
  }
  if (is(u, 'Service Centre Head (SCH)', 'Zonal Head / RSH')) {
    const g = circles ? 'My circle(s)' : 'All circles';
    add({ group: g, label: 'Open cases', value: await q(`SELECT COUNT(*) n FROM cases k WHERE k.status NOT IN ({CASE_STATUS.CLOSED}, {CASE_STATUS.REJECTED})${cw}`), link: '/m/cases' });
    add({ group: g, label: 'Waiting for an engineer', value: await q(`SELECT COUNT(*) n FROM cases k WHERE k.stage={CASE_STAGE.ASSIGNED_TO_DISPATCHER}${cw}`), link: '/m/field_service', tone: 'warn' });
    add({ group: g, label: 'Exceptional cases to confirm', value: await q(`SELECT COUNT(*) n FROM cases k WHERE k.stage={CASE_STAGE.PENDING_SCH_CONFIRMATION}${cw}`), link: '/m/cases', tone: 'warn' });
    add({ group: g, label: 'Visits to review', value: await q(`SELECT COUNT(*) n FROM service_appointments k WHERE k.service_review_status={SERVICE_REVIEW.PENDING}${cw}`), link: '/m/field_service' });
    add({ group: g, label: 'Paid repair waiting for quote', value: await q(`SELECT COUNT(*) n FROM cases k WHERE k.stage={CASE_STAGE.PENDING_QUOTATION}${cw}`), link: '/m/paid_repair' });
    add({ group: g, label: 'Open cases older than 7 days', value: await q(`SELECT COUNT(*) n FROM cases k WHERE k.status NOT IN ({CASE_STATUS.CLOSED}, {CASE_STATUS.REJECTED}) AND k.created_at < NOW() - INTERVAL 7 DAY${cw}`), link: '/m/reports', tone: 'bad' });
    add({ group: g, label: 'Stock below minimum level', value: await lowStock(circles), link: '/m/inventory', tone: 'warn' });
  }
  if (is(u, 'Main Store (Inventory)', 'Repair Centre (NRC)')) {
    const g = 'Store and repair';
    add({ group: g, label: 'Product requests to supply', value: await q('SELECT COUNT(*) n FROM product_requests WHERE status IN ({PR_STATUS.OPEN}, {PR_STATUS.PARTLY_SENT})'), link: '/m/inventory', tone: 'warn' });
    add({ group: g, label: 'Faulty items in stock', value: await q('SELECT (SELECT COUNT(*) FROM stock_serials WHERE stock_status={STOCK_STATUS.FAULTY}) + (SELECT COALESCE(SUM(qty),0) FROM stock_lots WHERE stock_status={STOCK_STATUS.FAULTY}) n'), link: '/m/inventory' });
    add({ group: g, label: 'Repair jobs open', value: await q('SELECT COUNT(*) n FROM repair_jobs WHERE status IN ({REPAIR_JOB_STATUS.PENDING}, {REPAIR_JOB_STATUS.ASSIGNED}, {REPAIR_JOB_STATUS.SENT_BACK})'), link: '/m/repair', tone: 'warn' });
    add({ group: g, label: 'Waiting for QC', value: await q('SELECT COUNT(*) n FROM repair_jobs WHERE status={REPAIR_JOB_STATUS.AWAITING_QC}'), link: '/m/repair' });
    add({ group: g, label: 'Repaired OK this month', value: await q("SELECT COUNT(*) n FROM repair_jobs WHERE final_status={REPAIR_RESULT.OK} AND final_at >= DATE_FORMAT(CURDATE(),'%Y-%m-01')"), link: '/m/repair', tone: 'good' });
  }
  if (is(u, 'Commercial', 'Finance', 'HOD')) {
    const g = 'Money';
    add({ group: g, label: 'Cases to be invoiced', value: await q('SELECT COUNT(*) n FROM cases WHERE stage IN ({CASE_STAGE.TO_BE_INVOICED}, {CASE_STAGE.DOCUMENT_TO_BE_RECEIVED}, {CASE_STAGE.DOCUMENT_AWAITED_CUSTOMER}, {CASE_STAGE.DOCUMENT_IN_TRANSIT}, {CASE_STAGE.DOCUMENT_RECEIVED})'), link: '/m/case_closure', tone: 'warn' });
    add({ group: g, label: 'FOC billing pending', value: await q('SELECT COUNT(*) n FROM cases WHERE foc_status={FOC_STATUS.PENDING}'), link: '/m/case_closure' });
    add({ group: g, label: 'Quotes waiting for approval', value: await q('SELECT COUNT(*) n FROM quotes WHERE status IN ({QUOTE_STATUS.SUBMITTED_FOR_APPROVAL}, {QUOTE_STATUS.APPROVED_BY_STORE}, {QUOTE_STATUS.PENDING_STORE}, {QUOTE_STATUS.PENDING_COMMERCIAL})'), link: '/m/approvals' });
    add({ group: g, label: 'Claims and expenses to post in SAP', value: await q('SELECT (SELECT COUNT(*) FROM expenses WHERE status={EXPENSE_STATUS.APPROVED_BY_FINANCE} AND sap_posted_at IS NULL) + (SELECT COUNT(*) FROM service_appointments WHERE claim_status={SA_CLAIM_STATUS.APPROVED_BY_FINANCE} AND sap_posted_at IS NULL AND claim_expense_id IS NULL) n'), link: '/m/case_closure', tone: 'warn' });
    add({ group: g, label: 'Vendor invoices to post', value: await q('SELECT COUNT(*) n FROM vendor_invoices WHERE status={VENDOR_INVOICE_STATUS.APPROVED_BY_FINANCE} AND sap_posted_at IS NULL'), link: '/m/vendor_claims' });
    add({ group: g, label: 'Work orders received this month (₹)', value: Math.round(await q("SELECT COALESCE(SUM(amount),0) n FROM quotes WHERE status={QUOTE_STATUS.WORK_ORDER_RECEIVED} AND created_at >= DATE_FORMAT(CURDATE(),'%Y-%m-01')")).toLocaleString('en-IN'), link: '/m/reports', tone: 'good' });
  }
  return { tiles, profile: u.profileName, scope: circles ? `${circles.length} circle(s)` : 'All' };
}

async function lowStock(circles: number[] | null) {
  const where = circles ? ` AND l.circle_id IN (${inList(circles)})` : '';
  return q(`SELECT COUNT(*) n FROM stock_levels s JOIN locations l ON l.id = s.location_id
             WHERE s.is_active=1 AND s.msl > 0${where} AND s.msl > (
               (SELECT COALESCE(SUM(qty),0) FROM stock_lots x WHERE x.location_id=s.location_id AND x.product_id=s.product_id AND x.stock_status={STOCK_STATUS.OK}) +
               (SELECT COUNT(*) FROM stock_serials y WHERE y.location_id=s.location_id AND y.product_id=s.product_id AND y.stock_status={STOCK_STATUS.OK}))`);
}

// ---------------------------------------------------------------- 14.2 reports

type Filters = { from?: string; to?: string; zone_id?: number; circle_id?: number };
type Report = { key: string; name: string; about: string; who: string[]; dateOf: string; circleOf: string; sql: string; group?: string; order?: string };

const AGE = "DATEDIFF(COALESCE(k.closed_at, NOW()), k.created_at)";
const CIRCLE_JOIN = 'LEFT JOIN circles c ON c.id = {C} LEFT JOIN zones z ON z.id = c.zone_id';
const ALL_MANAGERS = ['Service Centre Head (SCH)', 'Zonal Head / RSH', 'HOD', 'Commercial', 'Finance', 'Call Centre Head'];

const REPORTS: Report[] = [
  {
    key: 'cases_by_circle', name: 'Cases by circle and type', about: 'Opened, open, closed and average days to close – per circle and case type',
    who: ALL_MANAGERS, dateOf: 'k.created_at', circleOf: 'k.circle_id',
    sql: `SELECT z.zone_name AS Zone, c.circle_name AS Circle, k.case_type AS \`Case type\`, COUNT(*) AS Opened,
                 SUM(k.status NOT IN ({CASE_STATUS.CLOSED}, {CASE_STATUS.REJECTED})) AS \`Still open\`, SUM(k.status={CASE_STATUS.CLOSED}) AS Closed,
                 ROUND(AVG(CASE WHEN k.closed_at IS NOT NULL THEN TIMESTAMPDIFF(HOUR, k.created_at, k.closed_at) / 24 END), 1) AS \`Avg days to close\`
            FROM cases k ${CIRCLE_JOIN.replace('{C}', 'k.circle_id')} WHERE 1=1`,
    group: 'GROUP BY z.zone_name, c.circle_name, k.case_type', order: 'ORDER BY z.zone_name, c.circle_name, Opened DESC',
  },
  {
    key: 'case_ageing', name: 'Open case ageing', about: 'Open cases by how many days they have been open',
    who: ALL_MANAGERS, dateOf: 'k.created_at', circleOf: 'k.circle_id',
    sql: `SELECT z.zone_name AS Zone, c.circle_name AS Circle, COUNT(*) AS \`Open cases\`,
                 SUM(${AGE} <= 2) AS \`0-2 days\`, SUM(${AGE} BETWEEN 3 AND 7) AS \`3-7 days\`, SUM(${AGE} BETWEEN 8 AND 15) AS \`8-15 days\`,
                 SUM(${AGE} BETWEEN 16 AND 30) AS \`16-30 days\`, SUM(${AGE} > 30) AS \`Over 30 days\`
            FROM cases k ${CIRCLE_JOIN.replace('{C}', 'k.circle_id')} WHERE k.status NOT IN ({CASE_STATUS.CLOSED}, {CASE_STATUS.REJECTED})`,
    group: 'GROUP BY z.zone_name, c.circle_name', order: 'ORDER BY `Open cases` DESC',
  },
  {
    key: 'case_list', name: 'Case list', about: 'Every case with its stage, site, engineer and age',
    who: ALL_MANAGERS, dateOf: 'k.created_at', circleOf: 'k.circle_id',
    sql: `SELECT k.case_number AS Case_no, k.case_type AS Type, k.status AS Status, k.stage AS Stage, z.zone_name AS Zone, c.circle_name AS Circle,
                 ac.account_name AS Customer, s.site_id AS Site, a.serial_no AS Serial, k.warranty_status AS Warranty,
                 TRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS Engineer, k.created_at AS Opened, k.closed_at AS Closed, ${AGE} AS \`Age (days)\`
            FROM cases k ${CIRCLE_JOIN.replace('{C}', 'k.circle_id')} LEFT JOIN accounts ac ON ac.id = k.account_id LEFT JOIN sites s ON s.id = k.site_id
            LEFT JOIN assets a ON a.id = k.asset_id LEFT JOIN users e ON e.id = k.engineer_user_id WHERE 1=1`,
    order: 'ORDER BY k.id DESC LIMIT 5000',
  },
  {
    key: 'engineer_performance', name: 'Engineer performance', about: 'Visits, completion, 2nd visits, time taken and rating per engineer',
    who: ALL_MANAGERS, dateOf: 'v.created_at', circleOf: 'v.circle_id',
    sql: `SELECT TRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS Engineer, c.circle_name AS Circle, COUNT(*) AS Visits,
                 SUM(v.status={SA_STATUS.COMPLETED}) AS Completed, SUM(v.status={SA_STATUS.CANNOT_COMPLETE}) AS \`Cannot complete\`,
                 SUM(v.resolution_type={SA_RESOLUTION.PHONE}) AS \`Fixed on phone\`, SUM(v.visit_no > 1) AS \`2nd visits\`,
                 ROUND(100 * SUM(v.status={SA_STATUS.COMPLETED}) / COUNT(*), 0) AS \`Completion %\`,
                 ROUND(AVG(CASE WHEN v.actual_end IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, v.created_at, v.actual_end) / 60 END), 1) AS \`Avg hours to complete\`,
                 SUM(v.service_review_status={SERVICE_REVIEW.REJECTED}) AS \`Rejected by SCH\`,
                 (SELECT MAX(r.rating) FROM engineer_rating r WHERE r.engineer_name = TRIM(CONCAT_WS(' ', e.first_name, e.last_name))) AS Rating
            FROM service_appointments v JOIN users e ON e.id = v.engineer_user_id ${CIRCLE_JOIN.replace('{C}', 'v.circle_id')} WHERE 1=1`,
    group: 'GROUP BY e.id, c.circle_name', order: 'ORDER BY Visits DESC',
  },
  {
    key: 'stock', name: 'Stock on hand', about: 'Quantity by place, part and condition (OK / Faulty / BER / Scrap)',
    who: [...ALL_MANAGERS, 'Main Store (Inventory)', 'Repair Centre (NRC)'], dateOf: '', circleOf: 'l.circle_id',
    sql: `SELECT l.name AS Place, l.location_type AS \`Place type\`, c.circle_name AS Circle, p.part_code AS \`Part code\`, p.product_description AS Description,
                 x.stock_status AS \`Condition\`, SUM(x.qty) AS Qty
            FROM (SELECT location_id, product_id, stock_status, qty FROM stock_lots WHERE qty <> 0
                  UNION ALL SELECT location_id, product_id, stock_status, 1 FROM stock_serials) x
            JOIN locations l ON l.id = x.location_id JOIN products p ON p.id = x.product_id ${CIRCLE_JOIN.replace('{C}', 'l.circle_id')} WHERE 1=1`,
    group: 'GROUP BY l.id, p.id, x.stock_status', order: 'ORDER BY l.name, p.part_code',
  },
  {
    key: 'repair_output', name: 'Repair centre output', about: 'Jobs received and finished per month: OK, BER, scrap, QC failures, turnaround',
    who: [...ALL_MANAGERS, 'Main Store (Inventory)', 'Repair Centre (NRC)'], dateOf: 'j.received_at', circleOf: 'j.circle_id',
    sql: `SELECT DATE_FORMAT(j.received_at, '%Y-%m') AS Month, COUNT(*) AS Received, SUM(j.final_status IS NOT NULL) AS Finished,
                 SUM(j.final_status={REPAIR_RESULT.OK}) AS OK, SUM(j.final_status={REPAIR_RESULT.BER}) AS BER, SUM(j.final_status={REPAIR_RESULT.SCRAP}) AS Scrap,
                 SUM(j.round_no > 1) AS \`Sent back by QC\`, SUM(j.final_status IS NULL) AS \`Still open\`,
                 ROUND(AVG(CASE WHEN j.final_at IS NOT NULL THEN TIMESTAMPDIFF(HOUR, j.received_at, j.final_at) / 24 END), 1) AS \`Avg days\`
            FROM repair_jobs j WHERE 1=1`,
    group: "GROUP BY DATE_FORMAT(j.received_at, '%Y-%m')", order: 'ORDER BY Month DESC',
  },
  {
    key: 'expenses', name: 'Expenses', about: 'Claimed, approved and paid per circle and status; claims over policy',
    who: ALL_MANAGERS, dateOf: 'x.document_date', circleOf: 'x.circle_id',
    sql: `SELECT z.zone_name AS Zone, c.circle_name AS Circle, x.status AS Status, COUNT(*) AS Claims, SUM(x.policy_flag=1) AS \`Over policy\`,
                 ROUND(SUM(COALESCE(x.total_expense, x.claimed_amount, 0)), 2) AS \`Claimed ₹\`, ROUND(SUM(COALESCE(x.amount_to_disburse, 0)), 2) AS \`To pay ₹\`,
                 SUM(x.sap_posted_at IS NOT NULL) AS \`Posted in SAP\`
            FROM expenses x ${CIRCLE_JOIN.replace('{C}', 'x.circle_id')} WHERE 1=1`,
    group: 'GROUP BY z.zone_name, c.circle_name, x.status', order: 'ORDER BY z.zone_name, c.circle_name',
  },
  {
    key: 'vendor_bills', name: 'Vendor bills', about: 'Vendor invoices with GRN, TDS, hard copy and SAP posting',
    who: ALL_MANAGERS, dateOf: 'i.invoice_date', circleOf: 'i.circle_id',
    sql: `SELECT i.invoice_number AS Invoice, COALESCE(i.vendor_name, TRIM(CONCAT_WS(' ', v.first_name, v.last_name))) AS Vendor, c.circle_name AS Circle,
                 i.invoice_date AS \`Invoice date\`, i.total_amount AS \`Total ₹\`, i.tds_amount AS \`TDS ₹\`, i.net_payable AS \`Net payable ₹\`,
                 i.status AS Status, i.migo_reference AS MIGO, IF(i.hard_copy_received=1,'Yes','No') AS \`Hard copy\`, i.sap_document_number AS \`SAP doc\`
            FROM vendor_invoices i LEFT JOIN users v ON v.id = i.vendor_user_id ${CIRCLE_JOIN.replace('{C}', 'i.circle_id')} WHERE 1=1`,
    order: 'ORDER BY i.id DESC',
  },
  {
    key: 'paid_repair_conversion', name: 'Paid repair conversion', about: 'Paid repair cases → quotes sent → work orders received, and value won',
    who: ALL_MANAGERS, dateOf: 'k.created_at', circleOf: 'k.circle_id',
    sql: `SELECT z.zone_name AS Zone, c.circle_name AS Circle, COUNT(DISTINCT k.id) AS \`Paid repair cases\`,
                 COUNT(DISTINCT CASE WHEN q.sent_at IS NOT NULL THEN k.id END) AS \`Quote sent\`,
                 COUNT(DISTINCT CASE WHEN q.status={QUOTE_STATUS.WORK_ORDER_RECEIVED} THEN k.id END) AS \`Work order received\`,
                 COUNT(DISTINCT CASE WHEN q.status={QUOTE_STATUS.WORK_ORDER_NOT_RECEIVED} THEN k.id END) AS \`Not received\`,
                 ROUND(100 * COUNT(DISTINCT CASE WHEN q.status={QUOTE_STATUS.WORK_ORDER_RECEIVED} THEN k.id END) / NULLIF(COUNT(DISTINCT CASE WHEN q.sent_at IS NOT NULL THEN k.id END), 0), 0) AS \`Conversion %\`,
                 ROUND(SUM(CASE WHEN q.status={QUOTE_STATUS.WORK_ORDER_RECEIVED} THEN q.amount ELSE 0 END), 2) AS \`Value won ₹\`
            FROM cases k LEFT JOIN quotes q ON q.case_id = k.id ${CIRCLE_JOIN.replace('{C}', 'k.circle_id')} WHERE k.case_type={CASE_TYPE.PAID_REPAIR}`,
    group: 'GROUP BY z.zone_name, c.circle_name', order: 'ORDER BY `Paid repair cases` DESC',
  },
  {
    key: 'visit_claims', name: 'Visit claims (pay-out)', about: 'Visits by claim status per circle – what is still to be claimed, approved or posted',
    who: ALL_MANAGERS, dateOf: 'v.actual_end', circleOf: 'v.circle_id',
    sql: `SELECT z.zone_name AS Zone, c.circle_name AS Circle, COALESCE(v.payout_type, '—') AS \`Pay-out type\`, COALESCE(v.claim_status, '—') AS \`Claim status\`, COUNT(*) AS Visits
            FROM service_appointments v ${CIRCLE_JOIN.replace('{C}', 'v.circle_id')} WHERE v.status IN ({SA_STATUS.COMPLETED}, {SA_STATUS.CANNOT_COMPLETE}, {SA_STATUS.SUBSEQUENTLY_COMPLETED})`,
    group: 'GROUP BY z.zone_name, c.circle_name, v.payout_type, v.claim_status', order: 'ORDER BY z.zone_name, c.circle_name',
  },
];

const allowed = (u: AuthUser, r: Report) => u.isAdmin || r.who.includes(String(u.profileName));

export async function catalogue(u: AuthUser) {
  const circles = await myCircles(u);
  const [zones] = await masterDb.query(`SELECT id, zone_name AS name FROM zones ${circles ? `WHERE id IN (SELECT zone_id FROM circles WHERE id IN (${inList(circles)}))` : ''} ORDER BY zone_name`);
  const [cs] = await masterDb.query(`SELECT id, circle_name AS name, zone_id FROM circles WHERE COALESCE(is_active,1)=1 ${circles ? `AND id IN (${inList(circles)})` : ''} ORDER BY circle_name`);
  return { reports: REPORTS.filter((r) => allowed(u, r)).map((r) => ({ key: r.key, name: r.name, about: r.about, dated: !!r.dateOf })), zones, circles: cs };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export async function run(u: AuthUser, key: string, f: Filters) {
  const r = REPORTS.find((x) => x.key === key);
  if (!r) throw new AppError(404, 'Report not found');
  if (!allowed(u, r)) throw new AppError(403, 'You do not have access to this report');
  const where: string[] = [];
  const args: unknown[] = [];
  if (r.dateOf) {
    if (f.from) { if (!DATE.test(f.from)) throw new AppError(400, 'From date must be YYYY-MM-DD'); where.push(`${r.dateOf} >= ?`); args.push(f.from); }
    if (f.to) { if (!DATE.test(f.to)) throw new AppError(400, 'To date must be YYYY-MM-DD'); where.push(`${r.dateOf} < DATE_ADD(?, INTERVAL 1 DAY)`); args.push(f.to); }
    if (f.from && f.to && f.from > f.to) throw new AppError(400, 'From date is after To date');
  }
  const mine = await myCircles(u);
  if (mine) where.push(`${r.circleOf} IN (${inList(mine)})`);
  if (f.circle_id) { where.push(`${r.circleOf} = ?`); args.push(Number(f.circle_id)); }
  if (f.zone_id) { where.push(`${r.circleOf} IN (SELECT id FROM circles WHERE zone_id = ?)`); args.push(Number(f.zone_id)); }
  const sql = `${r.sql}${where.length ? ' AND ' + where.join(' AND ') : ''} ${r.group || ''} ${r.order || ''}`;
  const [rows, fields]: any = await masterDb.query(await lov(sql), args);
  return { key: r.key, name: r.name, about: r.about, columns: fields.map((x: any) => x.name), rows, filters: f, count: rows.length };
}

/** 14.3 – the same report as an Excel file */
export async function excel(u: AuthUser, key: string, f: Filters): Promise<{ name: string; buffer: Buffer }> {
  const r = await run(u, key, f);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.name.slice(0, 31));
  ws.addRow([r.name]).font = { bold: true, size: 13 };
  ws.addRow([`Filters – from: ${f.from || 'all'}, to: ${f.to || 'all'}, zone: ${f.zone_id || 'all'}, circle: ${f.circle_id || 'all'} · made by ${u.name} on ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`]);
  ws.addRow([]);
  const head = ws.addRow(r.columns);
  head.font = { bold: true };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; });
  for (const row of r.rows) ws.addRow(r.columns.map((c: string) => (row[c] === null || row[c] === undefined ? '' : isNaN(Number(row[c])) || row[c] === '' || /^\d{4}-/.test(String(row[c])) ? row[c] : Number(row[c]))));
  r.columns.forEach((c: string, i: number) => { ws.getColumn(i + 1).width = Math.min(40, Math.max(10, c.length + 2)); });
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  return { name: `${r.key}_${new Date().toISOString().slice(0, 10)}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}
