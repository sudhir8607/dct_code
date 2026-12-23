import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser, can } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { addCaseHistory, notify } from '../cases/case-events';
import { lovLabel } from '../lov/lov.service';
import { inTx } from '../approvals/approvals.service';
import { localToday } from '../../shared/utils/date';
import * as sap from '../sap/sap.service';

/**
 * Phase 6.5 – case closure.
 *  Not invoiced (CM, Upgrade, Job Warranty …) → Closed / Resolved → parts used go to Commercial for free-of-charge (FOC) billing.
 *  Invoiced (PM, Installation, Audit, Paid Repair) → Closed / To be Invoiced → SCH tracks the documents
 *    (Document Awaited - Customer → Document in-Transit → Document Received) → Commercial enters invoice no. and date → Invoiced.
 * Plus posting of approved claims in SAP (Finance marks them; payment itself happens in SAP).
 */

type Db = PoolConnection | typeof masterDb;
const nm = (list: string, code: string) => lovLabel(list, code, code);
const who = (u: AuthUser) => `${u.name} (${u.userId})`;
async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}
async function usersWithProfile(conn: Db, profileLike: string): Promise<number[]> {
  const [rows]: any = await conn.query(
    'SELECT u.id FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE p.name LIKE ? AND u.is_active=1',
    [profileLike]
  );
  return rows.map((r: any) => Number(r.id));
}
async function setStage(conn: Db, caseId: number, stageCode: string, by: string, remarks?: string | null) {
  const c = await one('SELECT stage FROM cases WHERE id=?', [caseId], conn);
  const stage = await nm('CASE_STAGE', stageCode);
  await conn.query('UPDATE cases SET stage=? WHERE id=?', [stage, caseId]);
  if (c?.stage !== stage) await addCaseHistory(conn, caseId, 'stage', c?.stage, stage, by, remarks || undefined);
}

/** Called when a case is closed after a visit */
export async function afterCaseClosed(conn: Db, caseId: number, invoiced: boolean) {
  const k = await one('SELECT case_number, sch_user_id FROM cases WHERE id=?', [caseId], conn);
  // Phase 8 – a PM visit from the PM schedule is done when its case closes
  await conn.query('UPDATE pm_schedule SET status=? WHERE case_id=?', [await lovLabel('PM_VISIT_STATUS', 'DONE', 'Done'), caseId]);
  if (invoiced) {
    await notify(conn, k?.sch_user_id, `Collect documents – case ${k?.case_number}`,
      'The case is closed and must be invoiced. Track the signed documents until they are received.', 'cases', caseId);
    return;
  }
  const p = await one(
    `SELECT COUNT(*) AS n FROM service_appointment_parts p JOIN service_appointments a ON a.id = p.appointment_id WHERE a.case_id=?`,
    [caseId],
    conn
  );
  const hasParts = Number(p?.n || 0) > 0;
  await conn.query('UPDATE cases SET foc_status=? WHERE id=?', [await nm('FOC_STATUS', hasParts ? 'PENDING' : 'NOT_NEEDED'), caseId]);
  if (hasParts) {
    for (const uid of await usersWithProfile(conn, 'Commercial%')) {
      await notify(conn, uid, `FOC billing – case ${k?.case_number}`, 'Case resolved with parts used. Please raise free-of-charge billing.', 'cases', caseId);
    }
  }
}

// ---------------------------------------------------------------- access

const DOC_STAGES = ['TO_BE_INVOICED', 'DOCUMENT_TO_BE_RECEIVED', 'DOCUMENT_AWAITED_CUSTOMER', 'DOCUMENT_IN_TRANSIT'];
const DOC_TARGETS = ['DOCUMENT_TO_BE_RECEIVED', 'DOCUMENT_AWAITED_CUSTOMER', 'DOCUMENT_IN_TRANSIT', 'DOCUMENT_RECEIVED'];

function canAll(user: AuthUser, object: string) {
  return user.isAdmin || can(user, object, 'edit') || can(user, object, 'view');
}

const CASE_SQL = `
  SELECT k.id, k.case_number, k.case_type, k.status, k.stage, k.closed_at, k.document_remarks, k.invoice_number, k.invoice_date,
         k.foc_status, k.foc_document_no, k.sch_user_id, s.site_id AS site_code, s.site_name, ac.account_name, c.circle_name,
         TRIM(CONCAT_WS(' ', su.first_name, su.last_name)) AS sch_name
    FROM cases k
    LEFT JOIN sites s ON s.id = k.site_id LEFT JOIN accounts ac ON ac.id = k.account_id
    LEFT JOIN circles c ON c.id = k.circle_id LEFT JOIN users su ON su.id = k.sch_user_id`;

async function stageNames(codes: string[]) {
  return Promise.all(codes.map((c) => nm('CASE_STAGE', c)));
}

// ---------------------------------------------------------------- SCH: documents of invoiced cases

export async function documentsQueue(user: AuthUser) {
  const stages = await stageNames(DOC_STAGES);
  const all = user.isAdmin || !!user.objects['case_documents']?.viewAll;
  const [rows] = await masterDb.query(
    `${CASE_SQL} WHERE k.status=? AND k.stage IN (${stages.map(() => '?').join(',')}) ${all ? '' : 'AND k.sch_user_id=?'} ORDER BY k.closed_at, k.id`,
    [await nm('CASE_STATUS', 'CLOSED'), ...stages, ...(all ? [] : [user.id])]
  );
  return rows;
}

export async function setDocumentStage(caseId: number, stageCode: string, remarks: string, user: AuthUser) {
  if (!DOC_TARGETS.includes(stageCode)) throw new AppError(400, 'Unknown document stage');
  return inTx(async (conn) => {
    const k = await one('SELECT * FROM cases WHERE id=? FOR UPDATE', [caseId], conn);
    if (!k) throw new AppError(404, 'Case not found');
    if (!user.isAdmin && Number(k.sch_user_id) !== user.id && !can(user, 'case_documents', 'edit')) throw new AppError(403, 'Only the SCH of the case can update its documents');
    if (!(await stageNames(DOC_STAGES)).includes(k.stage)) throw new AppError(400, `Documents can't be updated at stage "${k.stage}"`);
    await setStage(conn, caseId, stageCode, who(user), remarks);
    if (remarks) await conn.query('UPDATE cases SET document_remarks=? WHERE id=?', [remarks, caseId]);
    if (stageCode === 'DOCUMENT_RECEIVED') {
      for (const uid of await usersWithProfile(conn, 'Commercial%')) {
        await notify(conn, uid, `Ready to invoice – case ${k.case_number}`, 'Documents received. Please enter the invoice number and date.', 'cases', caseId);
      }
    }
    return { ok: true, stage: await nm('CASE_STAGE', stageCode) };
  });
}

// ---------------------------------------------------------------- Commercial: invoice

export async function toInvoiceQueue(user: AuthUser) {
  if (!canAll(user, 'case_invoicing')) throw new AppError(403, 'Not allowed');
  const [rows] = await masterDb.query(`${CASE_SQL} WHERE k.stage=? ORDER BY k.id`, [await nm('CASE_STAGE', 'DOCUMENT_RECEIVED')]);
  return rows;
}

export async function enterInvoice(caseId: number, body: any, user: AuthUser) {
  if (!user.isAdmin && !can(user, 'case_invoicing', 'edit')) throw new AppError(403, 'Only Commercial can enter the invoice');
  const no = String(body?.invoice_number || '').trim();
  const date = String(body?.invoice_date || '').trim();
  if (!no) throw new AppError(400, 'Enter the invoice number');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError(400, 'Enter the invoice date');
  if (date > localToday()) throw new AppError(400, 'The invoice date cannot be in the future');
  return inTx(async (conn) => {
    const k = await one('SELECT * FROM cases WHERE id=? FOR UPDATE', [caseId], conn);
    if (!k) throw new AppError(404, 'Case not found');
    if (k.stage !== (await nm('CASE_STAGE', 'DOCUMENT_RECEIVED'))) throw new AppError(400, 'Documents must be received before invoicing');
    const dup = await one('SELECT case_number FROM cases WHERE invoice_number=? AND id<>?', [no, caseId], conn);
    if (dup) throw new AppError(400, `Invoice ${no} is already used on case ${dup.case_number}`);
    await conn.query('UPDATE cases SET invoice_number=?, invoice_date=?, invoiced_by_user_id=?, invoiced_at=NOW() WHERE id=?', [no, date, user.id, caseId]);
    await setStage(conn, caseId, 'INVOICED', who(user), `Invoice ${no} dated ${date}`);
    await notify(conn, k.sch_user_id, `Invoiced – case ${k.case_number}`, `Invoice ${no} dated ${date}.`, 'cases', caseId);
    await recordAudit('CASE_INVOICED', 'cases', caseId, who(user), null, { invoice_number: no, invoice_date: date });
    return { ok: true, stage: await nm('CASE_STAGE', 'INVOICED') };
  });
}

// ---------------------------------------------------------------- Commercial: free-of-charge billing of parts

export async function focQueue(user: AuthUser) {
  if (!canAll(user, 'foc_billing')) throw new AppError(403, 'Not allowed');
  const [rows]: any = await masterDb.query(`${CASE_SQL} WHERE k.foc_status=? ORDER BY k.closed_at, k.id`, [await nm('FOC_STATUS', 'PENDING')]);
  if (!rows.length) return rows;
  const [parts]: any = await masterDb.query(
    `SELECT a.case_id, a.appointment_number, p.part_code, pr.product_description AS part_name, p.quantity, p.fitted_serial_no, p.faulty_serial_no
       FROM service_appointment_parts p JOIN service_appointments a ON a.id = p.appointment_id LEFT JOIN products pr ON pr.id = p.product_id
      WHERE a.case_id IN (${rows.map(() => '?').join(',')}) ORDER BY p.id`,
    rows.map((r: any) => r.id)
  );
  return rows.map((r: any) => ({ ...r, parts: parts.filter((p: any) => p.case_id === r.id) }));
}

export async function markFocBilled(caseId: number, body: any, user: AuthUser) {
  if (!user.isAdmin && !can(user, 'foc_billing', 'edit')) throw new AppError(403, 'Only Commercial can mark FOC billing');
  const doc = String(body?.document_no || '').trim();
  if (!doc) throw new AppError(400, 'Enter the FOC billing document number');
  return inTx(async (conn) => {
    const k = await one('SELECT * FROM cases WHERE id=? FOR UPDATE', [caseId], conn);
    if (!k) throw new AppError(404, 'Case not found');
    if (k.foc_status !== (await nm('FOC_STATUS', 'PENDING'))) throw new AppError(400, 'This case is not waiting for FOC billing');
    const v = await nm('FOC_STATUS', 'BILLED');
    await conn.query('UPDATE cases SET foc_status=?, foc_document_no=?, foc_billed_at=NOW(), foc_billed_by_user_id=? WHERE id=?', [v, doc, user.id, caseId]);
    await addCaseHistory(conn, caseId, 'foc_status', k.foc_status, v, who(user), `FOC document ${doc}`);
    return { ok: true, foc_status: v };
  });
}

// ---------------------------------------------------------------- Finance: claims approved, to post in SAP

export async function toPostQueue(user: AuthUser) {
  if (!canAll(user, 'claim_posting')) throw new AppError(403, 'Not allowed');
  const [visits] = await masterDb.query(
    `SELECT a.id, a.appointment_number, a.claim_status, a.payout_type, a.actual_end, k.case_number,
            TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS engineer_name
       FROM service_appointments a LEFT JOIN cases k ON k.id = a.case_id LEFT JOIN users u ON u.id = a.engineer_user_id
      WHERE a.claim_status=? AND a.sap_posted_at IS NULL AND a.claim_expense_id IS NULL ORDER BY a.id`,
    [await nm('SA_CLAIM_STATUS', 'APPROVED_BY_FINANCE')]
  );
  const [expenses] = await masterDb.query(
    `SELECT e.id, e.expense_number, e.employee_name, e.expense_type, e.expense_purpose, e.claimed_amount, e.total_expense, e.status
       FROM expenses e WHERE e.status=? AND e.sap_posted_at IS NULL ORDER BY e.id`,
    [await nm('EXPENSE_STATUS', 'APPROVED_BY_FINANCE')]
  );
  return { visits, expenses };
}

export async function markPosted(kind: string, id: number, body: any, user: AuthUser) {
  if (!user.isAdmin && !can(user, 'claim_posting', 'edit')) throw new AppError(403, 'Only Finance can mark claims as posted');
  const doc = String(body?.sap_document_no || '').trim();
  if (!doc) throw new AppError(400, 'Enter the SAP document number');
  return inTx(async (conn) => {
    if (kind === 'visit') {
      const a = await one('SELECT * FROM service_appointments WHERE id=? FOR UPDATE', [id], conn);
      if (!a) throw new AppError(404, 'Visit not found');
      if (a.claim_status !== (await nm('SA_CLAIM_STATUS', 'APPROVED_BY_FINANCE')) || a.sap_posted_at) throw new AppError(400, 'Only claims approved by Finance and not yet posted');
      const v = await nm('SA_CLAIM_STATUS', 'POSTED_IN_SAP');
      await conn.query('UPDATE service_appointments SET claim_status=?, sap_document_no=?, sap_posted_at=NOW(), sap_posted_by_user_id=? WHERE id=?', [v, doc, user.id, id]);
      await conn.query(
        'INSERT INTO service_appointment_history (appointment_id, field_name, old_value, new_value, changed_by, remarks) VALUES (?,?,?,?,?,?)',
        [id, 'claim_status', a.claim_status, v, who(user), `SAP document ${doc}`]
      );
      await notify(conn, a.engineer_user_id, `Claim posted in SAP – ${a.appointment_number}`, `SAP document ${doc}.`, 'service_appointments', id);
      await sap.closedByHand(conn, 'service_appointments', id, doc, who(user));
      return { ok: true, claim_status: v };
    }
    if (kind === 'expense') {
      const e = await one('SELECT * FROM expenses WHERE id=? FOR UPDATE', [id], conn);
      if (!e) throw new AppError(404, 'Expense not found');
      if (e.status !== (await nm('EXPENSE_STATUS', 'APPROVED_BY_FINANCE')) || e.sap_posted_at) throw new AppError(400, 'Only expenses approved by Finance and not yet posted');
      const v = await nm('EXPENSE_STATUS', 'POSTED_IN_SAP');
      await conn.query('UPDATE expenses SET status=?, sap_document_no=?, sap_posted_at=NOW(), sap_posted_by_user_id=? WHERE id=?', [v, doc, user.id, id]);
      if (e.service_appointment_id) {
        await conn.query('UPDATE service_appointments SET claim_status=?, sap_document_no=?, sap_posted_at=NOW() WHERE id=?',
          [await nm('SA_CLAIM_STATUS', 'POSTED_IN_SAP'), doc, e.service_appointment_id]);
      }
      await notify(conn, e.claimant_user_id || e.created_by_user_id, `Expense posted in SAP – ${e.expense_number}`, `SAP document ${doc}.`, 'expenses', id);
      await recordAudit('EXPENSE_POSTED', 'expenses', id, who(user), null, { sap_document_no: doc });
      await sap.closedByHand(conn, 'expenses', id, doc, who(user));
      return { ok: true, status: v };
    }
    throw new AppError(400, 'Unknown claim type');
  });
}
