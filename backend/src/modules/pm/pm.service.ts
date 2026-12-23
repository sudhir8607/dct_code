import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser, can } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { localToday } from '../../shared/utils/date';
import { addCaseHistory, notify } from '../cases/case-events';
import { lovLabel } from '../lov/lov.service';
import { inTx } from '../approvals/approvals.service';
import { findSch, openCaseFor } from '../call-centre/call-centre.service';
import { lockOwnOpenVisit } from '../field-service/field-service.service';

/**
 * Phase 8 – Preventive Maintenance and other case types
 * 8.1 Customer PO → PM contract (sites, PMs a year) → PM visit schedule → CC opens the PM case when due → visit to engineer, SCH told
 * 8.2 Billing schedule from the agreement (e.g. 2 PMs a year, 4 quarterly bills) → Commercial reminded when a bill is due → invoice entered
 * 8.3 Installation, Audit, Upgrade, Job Warranty: opened from the call screen; closure rule (invoiced or not) in Phase 6
 * 8.4 Fault found during a PM visit → linked "Fault During PM" case, same engineer
 */

type Db = PoolConnection | typeof masterDb;
const nm = (list: string, code: string) => lovLabel(list, code, code);
const who = (u: AuthUser) => `${u.name} (${u.userId})`;
async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const money = (n: number) => Math.round(n * 100) / 100;

function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
function addDays(iso: string, days: number): string {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}
function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = addDays(to, 1).split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + (d2 - d1) / 30;
}

const canManage = (u: AuthUser) => u.isAdmin || can(u, 'pm_contracts', 'edit') || can(u, 'pm_contracts', 'create');
const canSee = (u: AuthUser) => canManage(u) || can(u, 'pm_contracts', 'view');
const canOpenCase = (u: AuthUser) => u.isAdmin || can(u, 'pm_schedule', 'edit');
const canBill = (u: AuthUser) => u.isAdmin || can(u, 'pm_billing', 'edit');

async function usersWithProfile(conn: Db, like: string): Promise<number[]> {
  const [rows]: any = await conn.query(
    'SELECT u.id FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE p.name LIKE ? AND u.is_active=1', [like]);
  return rows.map((r: any) => Number(r.id));
}

// ---------------------------------------------------------------- contracts

/** customers and their active sites, for the contract form */
export async function formOptions(user: AuthUser, accountId: number | null) {
  if (!canManage(user)) throw new AppError(403, 'Not allowed');
  const [accounts] = await masterDb.query('SELECT id, account_name FROM accounts WHERE COALESCE(is_active,1)=1 ORDER BY account_name');
  const [sites] = accountId
    ? await masterDb.query('SELECT id, site_id, site_name, circle_id FROM sites WHERE account_id=? AND COALESCE(is_active,1)=1 ORDER BY site_id', [accountId])
    : [[]];
  return { accounts, sites };
}

const CONTRACT_SQL = `
  SELECT pc.*, DATE_FORMAT(pc.po_date,'%Y-%m-%d') AS po_date, DATE_FORMAT(pc.start_date,'%Y-%m-%d') AS start_date,
         DATE_FORMAT(pc.end_date,'%Y-%m-%d') AS end_date, ac.account_name, c.circle_name,
         (SELECT COUNT(*) FROM pm_contract_sites s WHERE s.contract_id = pc.id) AS site_count
    FROM pm_contracts pc LEFT JOIN accounts ac ON ac.id = pc.account_id LEFT JOIN circles c ON c.id = pc.circle_id`;

export async function listContracts(user: AuthUser) {
  if (!canSee(user)) throw new AppError(403, 'Not allowed');
  const [rows] = await masterDb.query(`${CONTRACT_SQL} ORDER BY pc.id DESC LIMIT 300`);
  return rows;
}

export async function getContract(id: number, user: AuthUser) {
  if (!canSee(user) && !canOpenCase(user) && !canBill(user)) throw new AppError(403, 'Not allowed');
  const c = await one(`${CONTRACT_SQL} WHERE pc.id=?`, [id]);
  if (!c) throw new AppError(404, 'PM contract not found');
  const [sites] = await masterDb.query(
    `SELECT s.id, s.site_id AS site_code, s.site_name FROM pm_contract_sites x JOIN sites s ON s.id = x.site_id WHERE x.contract_id=? ORDER BY s.site_id`, [id]);
  const [schedule] = await masterDb.query(
    `SELECT p.id, p.visit_no, DATE_FORMAT(p.due_date,'%Y-%m-%d') AS due_date, p.status, p.case_id, k.case_number, k.stage AS case_stage, s.site_id AS site_code
       FROM pm_schedule p JOIN sites s ON s.id = p.site_id LEFT JOIN cases k ON k.id = p.case_id WHERE p.contract_id=? ORDER BY p.due_date, s.site_id`, [id]);
  const [bills] = await masterDb.query(
    `SELECT id, bill_no, DATE_FORMAT(period_from,'%Y-%m-%d') AS period_from, DATE_FORMAT(period_to,'%Y-%m-%d') AS period_to,
            DATE_FORMAT(due_date,'%Y-%m-%d') AS due_date, amount, status, invoice_number, DATE_FORMAT(invoice_date,'%Y-%m-%d') AS invoice_date
       FROM pm_bills WHERE contract_id=? ORDER BY bill_no`, [id]);
  return { ...c, sites, schedule, bills };
}

async function checkContract(conn: Db, b: any) {
  const account = await one('SELECT id FROM accounts WHERE id=?', [b.account_id], conn);
  if (!account) throw new AppError(400, 'Choose the customer');
  if (!String(b.po_number || '').trim()) throw new AppError(400, 'Enter the customer PO number');
  for (const f of ['po_date', 'start_date', 'end_date']) if (!isDate(b[f])) throw new AppError(400, `Enter the ${f.replace('_', ' ')}`);
  if (b.end_date <= b.start_date) throw new AppError(400, 'The end date must be after the start date');
  if (b.po_date > localToday()) throw new AppError(400, 'The PO date cannot be in the future');
  const pm = Number(b.pm_per_year);
  const bills = Number(b.bills_per_year);
  if (![1, 2, 3, 4, 6, 12].includes(pm)) throw new AppError(400, 'PMs a year must be 1, 2, 3, 4, 6 or 12');
  if (![1, 2, 4, 12].includes(bills)) throw new AppError(400, 'Bills a year must be 1, 2, 4 or 12');
  if (!(Number(b.contract_value) > 0)) throw new AppError(400, 'Enter the contract value');
  const siteIds: number[] = Array.isArray(b.site_ids) ? b.site_ids.map(Number).filter(Boolean) : [];
  if (!siteIds.length) throw new AppError(400, 'Add at least one site');
  const [rows]: any = await conn.query('SELECT id, account_id, circle_id FROM sites WHERE id IN (?)', [siteIds]);
  if (rows.length !== new Set(siteIds).size) throw new AppError(400, 'A site was not found');
  const other = rows.find((r: any) => Number(r.account_id) !== Number(b.account_id));
  if (other) throw new AppError(400, 'Every site must belong to the chosen customer');
  return { siteIds: [...new Set(siteIds)], circleId: b.circle_id || rows[0]?.circle_id || null, pm, bills };
}

export async function saveContract(id: number | null, b: any, user: AuthUser) {
  if (!canManage(user)) throw new AppError(403, 'Only Commercial / SCH can set up PM contracts');
  return inTx(async (conn) => {
    const v = await checkContract(conn, b);
    const draft = await nm('PM_CONTRACT_STATUS', 'DRAFT');
    const vals = [b.account_id, v.circleId, String(b.po_number).trim(), b.po_date, b.start_date, b.end_date, v.pm, v.bills, money(Number(b.contract_value)), b.remarks || null];
    let cid = id;
    if (id) {
      const c = await one('SELECT status FROM pm_contracts WHERE id=? FOR UPDATE', [id], conn);
      if (!c) throw new AppError(404, 'PM contract not found');
      if (c.status !== draft) throw new AppError(400, 'Only a draft contract can be changed');
      await conn.query(
        `UPDATE pm_contracts SET account_id=?, circle_id=?, po_number=?, po_date=?, start_date=?, end_date=?, pm_per_year=?, bills_per_year=?, contract_value=?, remarks=? WHERE id=?`,
        [...vals, id]);
      await conn.query('DELETE FROM pm_contract_sites WHERE contract_id=?', [id]);
    } else {
      const dup = await one('SELECT contract_number FROM pm_contracts WHERE po_number=? AND account_id=?', [String(b.po_number).trim(), b.account_id], conn);
      if (dup) throw new AppError(400, `PO ${b.po_number} is already on contract ${dup.contract_number}`);
      const [r]: any = await conn.query(
        `INSERT INTO pm_contracts (account_id, circle_id, po_number, po_date, start_date, end_date, pm_per_year, bills_per_year, contract_value, remarks,
                                   contract_number, status, created_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...vals, generateSerial('PMC'), draft, user.id]);
      cid = r.insertId;
    }
    for (const s of v.siteIds) await conn.query('INSERT INTO pm_contract_sites (contract_id, site_id) VALUES (?,?)', [cid, s]);
    return { id: cid };
  });
}

/** Activate: make the PM visit schedule and the billing schedule */
export async function activate(id: number, user: AuthUser) {
  if (!canManage(user)) throw new AppError(403, 'Only Commercial / SCH can activate PM contracts');
  return inTx(async (conn) => {
    const c = await one(`SELECT *, DATE_FORMAT(start_date,'%Y-%m-%d') AS s, DATE_FORMAT(end_date,'%Y-%m-%d') AS e FROM pm_contracts WHERE id=? FOR UPDATE`, [id], conn);
    if (!c) throw new AppError(404, 'PM contract not found');
    if (c.status !== (await nm('PM_CONTRACT_STATUS', 'DRAFT'))) throw new AppError(400, `The contract is already ${c.status}`);
    const [sites]: any = await conn.query('SELECT site_id FROM pm_contract_sites WHERE contract_id=?', [id]);
    if (!sites.length) throw new AppError(400, 'The contract has no sites');
    const months = monthsBetween(c.s, c.e);

    // PM visits: one every 12 / PMs-a-year months, first one at the start, never after the end
    const step = 12 / Number(c.pm_per_year);
    const planned = await nm('PM_VISIT_STATUS', 'PLANNED');
    let visits = 0;
    for (let k = 0; k * step < months - 0.01; k++) {
      const due = addMonths(c.s, Math.round(k * step));
      if (due > c.e) break;
      for (const s of sites) {
        await conn.query('INSERT INTO pm_schedule (contract_id, site_id, visit_no, due_date, status) VALUES (?,?,?,?,?)', [id, s.site_id, k + 1, due, planned]);
        visits++;
      }
    }

    // Bills: one every 12 / bills-a-year months, billed at the end of each period; value split evenly, last bill takes the rounding
    const bstep = 12 / Number(c.bills_per_year);
    const periods: { from: string; to: string }[] = [];
    for (let k = 0; k * bstep < months - 0.01; k++) {
      const from = addMonths(c.s, Math.round(k * bstep));
      if (from > c.e) break;
      let to = addDays(addMonths(c.s, Math.round((k + 1) * bstep)), -1);
      if (to > c.e) to = c.e;
      periods.push({ from, to });
    }
    const each = money(Number(c.contract_value) / periods.length);
    const billPlanned = await nm('PM_BILL_STATUS', 'PLANNED');
    for (const [i, p] of periods.entries()) {
      const amount = i === periods.length - 1 ? money(Number(c.contract_value) - each * (periods.length - 1)) : each;
      await conn.query('INSERT INTO pm_bills (contract_id, bill_no, period_from, period_to, due_date, amount, status) VALUES (?,?,?,?,?,?,?)',
        [id, i + 1, p.from, p.to, p.to, amount, billPlanned]);
    }
    await conn.query('UPDATE pm_contracts SET status=?, activated_by_user_id=?, activated_at=NOW() WHERE id=?', [await nm('PM_CONTRACT_STATUS', 'ACTIVE'), user.id, id]);
    await recordAudit('PM_CONTRACT_ACTIVATED', 'pm_contracts', id, who(user), null, { visits, bills: periods.length });
    return { ok: true, visits, bills: periods.length, bill_amount: each };
  });
}

export async function cancel(id: number, reason: string, user: AuthUser) {
  if (!canManage(user)) throw new AppError(403, 'Not allowed');
  if (!reason.trim()) throw new AppError(400, 'Give the reason');
  return inTx(async (conn) => {
    const c = await one('SELECT status FROM pm_contracts WHERE id=? FOR UPDATE', [id], conn);
    if (!c) throw new AppError(404, 'PM contract not found');
    const cancelled = await nm('PM_CONTRACT_STATUS', 'CANCELLED');
    if (c.status === cancelled) throw new AppError(400, 'Already cancelled');
    await conn.query('UPDATE pm_contracts SET status=?, remarks=CONCAT(COALESCE(remarks,""), ?) WHERE id=?', [cancelled, `\nCancelled: ${reason}`, id]);
    await conn.query('UPDATE pm_schedule SET status=? WHERE contract_id=? AND status=?', [await nm('PM_VISIT_STATUS', 'CANCELLED'), id, await nm('PM_VISIT_STATUS', 'PLANNED')]);
    await conn.query('UPDATE pm_bills SET status=? WHERE contract_id=? AND status IN (?,?)',
      [await nm('PM_BILL_STATUS', 'CANCELLED'), id, await nm('PM_BILL_STATUS', 'PLANNED'), await nm('PM_BILL_STATUS', 'DUE')]);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- 8.1 PM visits due → CC opens the PM case

export async function dueVisits(user: AuthUser, days: number) {
  if (!canOpenCase(user) && !canSee(user)) throw new AppError(403, 'Not allowed');
  const [rows] = await masterDb.query(
    `SELECT p.id, p.visit_no, DATE_FORMAT(p.due_date,'%Y-%m-%d') AS due_date, DATEDIFF(p.due_date, CURDATE()) AS days_left, p.status,
            pc.contract_number, pc.po_number, ac.account_name, s.site_id AS site_code, s.site_name, c.circle_name
       FROM pm_schedule p JOIN pm_contracts pc ON pc.id = p.contract_id JOIN sites s ON s.id = p.site_id
       LEFT JOIN accounts ac ON ac.id = pc.account_id LEFT JOIN circles c ON c.id = s.circle_id
      WHERE p.status=? AND pc.status=? AND p.due_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY) ORDER BY p.due_date, s.site_id LIMIT 500`,
    [await nm('PM_VISIT_STATUS', 'PLANNED'), await nm('PM_CONTRACT_STATUS', 'ACTIVE'), days]);
  return rows;
}

export async function openPmCase(scheduleId: number, user: AuthUser) {
  if (!canOpenCase(user)) throw new AppError(403, 'Only Call Centre can open PM cases');
  return inTx(async (conn) => {
    const p = await one(
      `SELECT p.*, DATE_FORMAT(p.due_date,'%Y-%m-%d') AS due, pc.contract_number, pc.po_number, pc.status AS contract_status
         FROM pm_schedule p JOIN pm_contracts pc ON pc.id = p.contract_id WHERE p.id=? FOR UPDATE`, [scheduleId], conn);
    if (!p) throw new AppError(404, 'PM visit not found');
    if (p.contract_status !== (await nm('PM_CONTRACT_STATUS', 'ACTIVE'))) throw new AppError(400, 'The PM contract is not active');
    if (p.status !== (await nm('PM_VISIT_STATUS', 'PLANNED'))) throw new AppError(400, `This PM visit is already ${p.status}`);
    const c = await openCaseFor(conn, {
      typeCode: 'PM', siteId: p.site_id, subject: `PM visit ${p.visit_no} – contract ${p.contract_number} (due ${p.due})`,
      pmScheduleId: p.id, customerPo: p.po_number,
    }, user);
    await conn.query('UPDATE pm_schedule SET status=?, case_id=? WHERE id=?', [await nm('PM_VISIT_STATUS', 'CASE_CREATED'), c.id, p.id]);
    return { ok: true, case: c };
  });
}

// ---------------------------------------------------------------- 8.2 billing

export async function bills(user: AuthUser, status?: string) {
  if (!canBill(user) && !canSee(user)) throw new AppError(403, 'Not allowed');
  const args: unknown[] = [];
  let where = '';
  if (status) { where = 'WHERE b.status=?'; args.push(status); }
  const [rows] = await masterDb.query(
    `SELECT b.id, b.bill_no, DATE_FORMAT(b.period_from,'%Y-%m-%d') AS period_from, DATE_FORMAT(b.period_to,'%Y-%m-%d') AS period_to,
            DATE_FORMAT(b.due_date,'%Y-%m-%d') AS due_date, b.amount, b.status, b.invoice_number, DATE_FORMAT(b.invoice_date,'%Y-%m-%d') AS invoice_date,
            pc.contract_number, pc.po_number, ac.account_name,
            (SELECT COUNT(*) FROM pm_schedule s WHERE s.contract_id = b.contract_id AND s.due_date BETWEEN b.period_from AND b.period_to) AS pm_planned,
            (SELECT COUNT(*) FROM pm_schedule s WHERE s.contract_id = b.contract_id AND s.due_date BETWEEN b.period_from AND b.period_to AND s.status=?) AS pm_done
       FROM pm_bills b JOIN pm_contracts pc ON pc.id = b.contract_id LEFT JOIN accounts ac ON ac.id = pc.account_id ${where}
      ORDER BY b.due_date, b.id LIMIT 500`, [await nm('PM_VISIT_STATUS', 'DONE'), ...args]);
  return rows;
}

export async function invoiceBill(id: number, b: any, user: AuthUser) {
  if (!canBill(user)) throw new AppError(403, 'Only Commercial can enter PM invoices');
  const no = String(b?.invoice_number || '').trim();
  if (!no) throw new AppError(400, 'Enter the invoice number');
  if (!isDate(b?.invoice_date)) throw new AppError(400, 'Enter the invoice date');
  if (b.invoice_date > localToday()) throw new AppError(400, 'The invoice date cannot be in the future');
  return inTx(async (conn) => {
    const bill = await one('SELECT * FROM pm_bills WHERE id=? FOR UPDATE', [id], conn);
    if (!bill) throw new AppError(404, 'Bill not found');
    if (![await nm('PM_BILL_STATUS', 'PLANNED'), await nm('PM_BILL_STATUS', 'DUE')].includes(bill.status)) throw new AppError(400, `This bill is already ${bill.status}`);
    const dup = (await one('SELECT id FROM pm_bills WHERE invoice_number=? AND id<>?', [no, id], conn))
      || (await one('SELECT id FROM cases WHERE invoice_number=?', [no], conn));
    if (dup) throw new AppError(400, `Invoice number ${no} is already used`);
    await conn.query('UPDATE pm_bills SET status=?, invoice_number=?, invoice_date=?, invoiced_by_user_id=? WHERE id=?',
      [await nm('PM_BILL_STATUS', 'INVOICED'), no, b.invoice_date, user.id, id]);
    await recordAudit('PM_BILL_INVOICED', 'pm_bills', id, who(user), null, { no });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- reminders (every 15 minutes with the others)

export async function pmReminders(): Promise<{ visits: number; bills: number; expired: number }> {
  const planned = await nm('PM_VISIT_STATUS', 'PLANNED');
  const active = await nm('PM_CONTRACT_STATUS', 'ACTIVE');
  const [due]: any = await masterDb.query(
    `SELECT p.id, DATE_FORMAT(p.due_date,'%Y-%m-%d') AS due, p.visit_no, s.site_id AS site_code, s.circle_id, pc.contract_number
       FROM pm_schedule p JOIN pm_contracts pc ON pc.id = p.contract_id JOIN sites s ON s.id = p.site_id
      WHERE p.status=? AND pc.status=? AND p.reminded_at IS NULL AND p.due_date <= DATE_ADD(CURDATE(), INTERVAL 7 DAY)`, [planned, active]);
  const cc = await usersWithProfile(masterDb, 'Call Centre%');
  for (const r of due) {
    const sch = await findSch(r.circle_id || null);
    for (const uid of new Set([...cc, ...(sch ? [Number(sch)] : [])])) {
      await notify(masterDb, uid, `PM due ${r.due} – site ${r.site_code}`, `PM visit ${r.visit_no} of contract ${r.contract_number}. Open the PM case.`, 'pm_schedule', r.id);
    }
    await masterDb.query('UPDATE pm_schedule SET reminded_at=NOW() WHERE id=?', [r.id]);
  }
  const [billsDue]: any = await masterDb.query(
    `SELECT b.id, b.bill_no, b.amount, pc.contract_number FROM pm_bills b JOIN pm_contracts pc ON pc.id = b.contract_id
      WHERE b.status=? AND pc.status=? AND b.due_date <= CURDATE()`, [await nm('PM_BILL_STATUS', 'PLANNED'), active]);
  const commercial = await usersWithProfile(masterDb, 'Commercial%');
  for (const b of billsDue) {
    await masterDb.query('UPDATE pm_bills SET status=?, reminded_at=NOW() WHERE id=?', [await nm('PM_BILL_STATUS', 'DUE'), b.id]);
    for (const uid of commercial) await notify(masterDb, uid, `PM bill due – ${b.contract_number} #${b.bill_no}`, `Raise the invoice for ${b.amount}.`, 'pm_bills', b.id);
  }
  const [exp]: any = await masterDb.query('UPDATE pm_contracts SET status=? WHERE status=? AND end_date < CURDATE()', [await nm('PM_CONTRACT_STATUS', 'EXPIRED'), active]);
  return { visits: due.length, bills: billsDue.length, expired: exp.affectedRows || 0 };
}

// ---------------------------------------------------------------- 8.4 fault found during a PM visit

export async function faultDuringPm(visitId: number, b: any, user: AuthUser) {
  const subject = String(b?.subject || '').trim();
  if (!subject) throw new AppError(400, 'Describe the fault found');
  return inTx(async (conn) => {
    const v = await lockOwnOpenVisit(conn, visitId, user);
    const pm = await one('SELECT id, case_number, case_type, site_id, asset_id FROM cases WHERE id=?', [v.case_id], conn);
    if (pm?.case_type !== (await nm('CASE_TYPE', 'PM'))) throw new AppError(400, 'This is not a PM visit');
    let assetId = b?.asset_id ? Number(b.asset_id) : pm.asset_id || null;
    if (b?.serial_no) {
      const a = await one('SELECT id, site_id FROM assets WHERE serial_no=?', [String(b.serial_no).trim()], conn);
      if (!a) throw new AppError(400, `Serial number ${b.serial_no} not found`);
      assetId = a.id;
    }
    const c = await openCaseFor(conn, {
      typeCode: 'FAULT_DURING_PM', siteId: pm.site_id, assetId, subject, description: b?.description || null,
      parentCaseId: pm.id, originCode: 'MOBILE_APP', engineerUserId: Number(v.engineer_user_id),
    }, user);
    await addCaseHistory(conn, pm.id, 'linked_case', null, c.case_number, who(user), `Fault found during PM: ${subject}`);
    await addCaseHistory(conn, c.id, 'parent_case', null, pm.case_number, who(user), `Found during PM case ${pm.case_number}`);
    return { ok: true, case: c };
  });
}
