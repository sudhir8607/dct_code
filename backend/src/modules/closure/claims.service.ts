import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { generateSerial } from '../../shared/utils/serial';
import { notify } from '../cases/case-events';
import { lovLabel } from '../lov/lov.service';
import * as approvals from '../approvals/approvals.service';

/**
 * Phase 6 – claims on service appointments.
 *  6.1 two decisions per visit: the service (work) and the claim (payment)
 *  6.2 claim status: To be Claimed → Claimed → Approved By SCH / Non Payable / Rejected By SCH → Approved By Finance → Posted in SAP
 *  6.3 fixed pay-out: job in the engineer's own circle, the claim starts by itself when the visit is completed
 *  6.4 normal pay-out: job outside own circle, the engineer claims in Expenses (rule EXPENSE_ENGINEER)
 */

type Db = PoolConnection | typeof masterDb;
const nm = (list: string, code: string) => lovLabel(list, code, code);
const who = (u: AuthUser) => `${u.name} (${u.userId})`;
async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}
async function saHistory(conn: Db, saId: number, field: string, oldV: unknown, newV: unknown, by: string, remarks?: string | null) {
  await conn.query(
    'INSERT INTO service_appointment_history (appointment_id, field_name, old_value, new_value, changed_by, remarks) VALUES (?,?,?,?,?,?)',
    [saId, field, oldV == null ? null : String(oldV), newV == null ? null : String(newV), by, remarks || null]
  );
}
const PAYOUT_RULES = ['SA_PAYOUT_ENGINEER', 'SA_PAYOUT_SCH'];

/** Which pay-out applies to a visit */
async function payoutFor(conn: Db, a: any): Promise<'FIXED' | 'NORMAL' | 'VENDOR'> {
  const r = await one('SELECT circle_id, is_vendor FROM service_resources WHERE user_id=? ORDER BY id LIMIT 1', [a.engineer_user_id], conn);
  if (r && Number(r.is_vendor) === 1) return 'VENDOR';
  if (r?.circle_id && a.circle_id && Number(r.circle_id) !== Number(a.circle_id)) return 'NORMAL';
  return 'FIXED';
}

/**
 * 6.3 – called when the engineer completes a visit (inside the same transaction).
 * Fixed pay-out → request SA_PAYOUT_ENGINEER (or SA_PAYOUT_SCH when the SCH did the job) starts by itself.
 */
export async function startClaimForVisit(conn: PoolConnection, saId: number, user: AuthUser) {
  const a = await one('SELECT * FROM service_appointments WHERE id=?', [saId], conn);
  if (!a) return;
  const by = who(user);
  const payout = await payoutFor(conn, a);
  const pending = await nm('SERVICE_REVIEW', 'PENDING');
  await conn.query('UPDATE service_appointments SET payout_type=?, service_review_status=? WHERE id=?', [await nm('PAYOUT_TYPE', payout), pending, saId]);
  if (payout === 'VENDOR') {
    await saHistory(conn, saId, 'claim_status', a.claim_status, a.claim_status, by, 'Vendor visit – paid through WCC / annexure');
    await notify(conn, a.sch_user_id, `Review visit ${a.appointment_number}`, 'Vendor visit completed – please review the work.', 'service_appointments', saId);
    return;
  }
  if (payout === 'NORMAL') {
    await saHistory(conn, saId, 'payout_type', null, await nm('PAYOUT_TYPE', 'NORMAL'), by, 'Job outside own circle – claim in Expenses');
    await notify(conn, a.engineer_user_id, `Claim visit ${a.appointment_number} in Expenses`,
      'This job was outside your own circle, so the fixed pay-out does not apply. Raise a normal pay-out claim from the visit.', 'service_appointments', saId);
    await notify(conn, a.sch_user_id, `Review visit ${a.appointment_number}`, 'Visit completed – please review the work.', 'service_appointments', saId);
    return;
  }
  const rule = a.sch_user_id && Number(a.sch_user_id) === Number(a.engineer_user_id) ? 'SA_PAYOUT_SCH' : 'SA_PAYOUT_ENGINEER';
  await conn.query('SAVEPOINT claim_start');
  try {
    await approvals.start(conn, rule, saId, user, `Fixed pay-out for ${a.appointment_number}`);
    await conn.query('UPDATE service_appointments SET claim_submitted_at=NOW() WHERE id=?', [saId]);
    await saHistory(conn, saId, 'claim_status', a.claim_status, await nm('SA_CLAIM_STATUS', 'CLAIMED'), by, 'Fixed pay-out claim started');
  } catch (e: any) {
    // no approver set up yet: keep the visit completed, the claim waits as "To be Claimed"
    await conn.query('ROLLBACK TO SAVEPOINT claim_start');
    await saHistory(conn, saId, 'claim_status', a.claim_status, a.claim_status, by, `Claim not started: ${e?.message || e}`);
  }
}

/** Approving / rejecting the first step of a pay-out request is also the decision on the work (6.1) */
for (const rule of PAYOUT_RULES) {
  approvals.onAction(rule, async (conn, inst, action, step, remarks, user) => {
    if (Number(step.sequence_no) !== 1) return;
    const code = action === 'APPROVE' ? 'ACCEPTED' : 'REJECTED';
    const val = await nm('SERVICE_REVIEW', code);
    await conn.query(
      'UPDATE service_appointments SET service_review_status=?, service_reviewed_by_user_id=?, service_reviewed_at=NOW(), service_review_remarks=? WHERE id=?',
      [val, user.id, remarks || null, inst.object_id]
    );
    await saHistory(conn, inst.object_id, 'service_review_status', null, val, who(user), remarks);
  });
}

/** Normal pay-out expense approved by Finance → the visit claim follows */
approvals.onFinish('EXPENSE_ENGINEER', async (conn, inst, outcome, by) => {
  const e = await one('SELECT service_appointment_id FROM expenses WHERE id=?', [inst.object_id], conn);
  if (!e?.service_appointment_id || outcome !== 'APPROVED') return;
  const v = await nm('SA_CLAIM_STATUS', 'APPROVED_BY_FINANCE');
  await conn.query('UPDATE service_appointments SET claim_status=? WHERE id=?', [v, e.service_appointment_id]);
  await saHistory(conn, e.service_appointment_id, 'claim_status', null, v, by, 'Normal pay-out expense approved by Finance');
});

async function visitFor(conn: Db, id: number, lock = false) {
  const a = await one(`SELECT * FROM service_appointments WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id], conn);
  if (!a) throw new AppError(404, 'Visit not found');
  return a;
}
async function openPayout(conn: Db, saId: number) {
  return one(
    `SELECT * FROM workflow_instances WHERE object_type='service_appointments' AND object_id=? AND workflow_code IN ('SA_PAYOUT_ENGINEER','SA_PAYOUT_SCH')
      ORDER BY id DESC LIMIT 1`,
    [saId],
    conn
  );
}

/**
 * 6.1 – SCH (first approver) decides the work and the payment together:
 *   ACCEPT + PAY         → work accepted, claim Approved By SCH, goes to Finance
 *   ACCEPT + NON_PAYABLE → work accepted, claim Non Payable (ends)
 *   REJECT               → work rejected, claim Rejected By SCH, engineer corrects and resubmits
 * For a visit without a pay-out request (normal pay-out, vendor) only the work is decided.
 */
export async function review(saId: number, body: any, user: AuthUser) {
  const service = String(body?.service || '').toUpperCase();
  const claim = String(body?.claim || 'PAY').toUpperCase();
  const remarks = String(body?.remarks || '');
  if (!['ACCEPT', 'REJECT'].includes(service)) throw new AppError(400, 'Decide the work: ACCEPT or REJECT');
  if (!['PAY', 'NON_PAYABLE'].includes(claim)) throw new AppError(400, 'Decide the claim: PAY or NON_PAYABLE');
  if ((service === 'REJECT' || claim === 'NON_PAYABLE') && !remarks.trim()) throw new AppError(400, 'Give a reason');
  return approvals.inTx(async (conn) => {
    const a = await visitFor(conn, saId, true);
    const inst = await openPayout(conn, saId);
    const pendingStatus = await nm('APPROVAL_STATUS', 'PENDING');
    if (inst && inst.status === pendingStatus && Number(inst.current_seq) === 1) {
      if (service === 'REJECT') {
        await approvals.act(conn, inst.id, 'REJECT', remarks, user);
      } else if (claim === 'PAY') {
        await approvals.act(conn, inst.id, 'APPROVE', remarks, user);
      } else {
        await approvals.closeRequest(conn, inst.id, await nm('SA_CLAIM_STATUS', 'NON_PAYABLE'), remarks, user);
        const val = await nm('SERVICE_REVIEW', 'ACCEPTED');
        await conn.query(
          'UPDATE service_appointments SET service_review_status=?, service_reviewed_by_user_id=?, service_reviewed_at=NOW(), service_review_remarks=? WHERE id=?',
          [val, user.id, remarks, saId]
        );
        await saHistory(conn, saId, 'service_review_status', a.service_review_status, val, who(user), `Work accepted, claim Non Payable: ${remarks}`);
      }
    } else {
      // no pay-out request waiting: the SCH of the visit decides the work only
      if (a.service_review_status !== (await nm('SERVICE_REVIEW', 'PENDING'))) throw new AppError(400, 'This visit is not waiting for a review');
      if (!user.isAdmin && Number(a.sch_user_id) !== user.id) throw new AppError(403, 'Only the SCH of this visit can review it');
      const val = await nm('SERVICE_REVIEW', service === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED');
      await conn.query(
        'UPDATE service_appointments SET service_review_status=?, service_reviewed_by_user_id=?, service_reviewed_at=NOW(), service_review_remarks=? WHERE id=?',
        [val, user.id, remarks || null, saId]
      );
      if (claim === 'NON_PAYABLE') await conn.query('UPDATE service_appointments SET claim_status=? WHERE id=?', [await nm('SA_CLAIM_STATUS', 'NON_PAYABLE'), saId]);
      await saHistory(conn, saId, 'service_review_status', a.service_review_status, val, who(user), remarks);
      await notify(conn, a.engineer_user_id, `Visit ${a.appointment_number}: ${val}`, remarks || 'Reviewed by SCH', 'service_appointments', saId);
    }
    const now = await one('SELECT service_review_status, claim_status FROM service_appointments WHERE id=?', [saId], conn);
    return { ok: true, ...now };
  });
}

/** Engineer corrects a rejected visit report and resubmits the claim */
export async function resubmitClaim(saId: number, body: any, user: AuthUser) {
  return approvals.inTx(async (conn) => {
    const a = await visitFor(conn, saId, true);
    if (!user.isAdmin && Number(a.engineer_user_id) !== user.id) throw new AppError(403, 'Only the engineer of this visit can resubmit');
    const inst = await openPayout(conn, saId);
    const sets: string[] = [];
    const args: unknown[] = [];
    if (String(body?.work_done || '').trim()) { sets.push('work_done=?', 'completion_notes=?'); args.push(body.work_done, body.work_done); }
    if (body?.report_attachment_id) {
      const att = await one('SELECT id FROM document_attachments WHERE id=? AND object_type=? AND object_id=?', [body.report_attachment_id, 'service_appointments', saId], conn);
      if (!att) throw new AppError(400, 'Upload the new report photo on this visit first');
      sets.push('report_attachment_id=?'); args.push(body.report_attachment_id);
    }
    const pending = await nm('SERVICE_REVIEW', 'PENDING');
    sets.push('service_review_status=?'); args.push(pending);
    if (inst) {
      await approvals.resubmit(conn, inst.id, String(body?.remarks || 'Corrected and resubmitted'), user);
    } else if (a.service_review_status !== (await nm('SERVICE_REVIEW', 'REJECTED'))) {
      throw new AppError(400, 'This visit was not rejected');
    }
    await conn.query(`UPDATE service_appointments SET ${sets.join(', ')} WHERE id=?`, [...args, saId]);
    await saHistory(conn, saId, 'service_review_status', a.service_review_status, pending, who(user), body?.remarks || 'Resubmitted');
    if (!inst) await notify(conn, a.sch_user_id, `Visit resubmitted ${a.appointment_number}`, 'Please review the corrected report.', 'service_appointments', saId);
    return { ok: true };
  });
}

/** 6.4 – normal pay-out: the engineer raises an expense for a visit outside the own circle */
export async function normalClaim(saId: number, body: any, user: AuthUser) {
  const amount = Number(body?.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, 'Enter the amount');
  if (!String(body?.description || '').trim()) throw new AppError(400, 'Describe the expense (travel, stay …)');
  return approvals.inTx(async (conn) => {
    const a = await visitFor(conn, saId, true);
    if (!user.isAdmin && Number(a.engineer_user_id) !== user.id) throw new AppError(403, 'Only the engineer of this visit can claim it');
    if (a.payout_type !== (await nm('PAYOUT_TYPE', 'NORMAL'))) throw new AppError(400, 'This visit is paid by fixed pay-out, not by a normal claim');
    if (a.claim_expense_id) throw new AppError(400, 'A claim already exists for this visit');
    const no = generateSerial('EXP');
    const [r]: any = await conn.query(
      `INSERT INTO expenses (expense_number, claim_number, claimant_user_id, created_by_user_id, case_id, service_appointment_id, circle_id, zone_id,
                             employee_name, employee_code, expense_type, expense_purpose, expense_date, claimed_amount, total_expense, description, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [no, no, user.id, user.id, a.case_id, saId, a.circle_id, a.zone_id, user.name, user.userId,
       await nm('EXPENSE_TYPE', 'OTHER_THAN_TOUR'), `Normal pay-out for visit ${a.appointment_number}`,
       body.expense_date || null, amount, amount, body.description, await nm('EXPENSE_STATUS', 'DRAFT')]
    );
    await approvals.start(conn, 'EXPENSE_ENGINEER', r.insertId, user, `Normal pay-out for ${a.appointment_number}`);
    const v = await nm('SA_CLAIM_STATUS', 'CLAIM_IN_EXPENSES');
    await conn.query('UPDATE service_appointments SET claim_status=?, claim_expense_id=?, claim_submitted_at=NOW() WHERE id=?', [v, r.insertId, saId]);
    await saHistory(conn, saId, 'claim_status', a.claim_status, v, who(user), `Expense ${no}`);
    return { ok: true, expense_id: r.insertId, expense_number: no };
  });
}

/** 6.1 – completed visits waiting for this user's decision on the work (and claim) */
export async function toReview(user: AuthUser) {
  const [rows] = await masterDb.query(
    `SELECT a.id, a.appointment_number, a.status, a.claim_status, a.payout_type, a.actual_end, a.work_done, k.case_number, k.case_type,
            TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS engineer_name, i.round_no
       FROM service_appointments a
       LEFT JOIN cases k ON k.id = a.case_id LEFT JOIN users u ON u.id = a.engineer_user_id
       LEFT JOIN workflow_instances i ON i.id = (SELECT MAX(w.id) FROM workflow_instances w WHERE w.object_type='service_appointments'
                                                  AND w.object_id=a.id AND w.workflow_code IN ('SA_PAYOUT_ENGINEER','SA_PAYOUT_SCH'))
      WHERE a.service_review_status=?
        AND ( (i.status=? AND i.current_seq=1 AND i.current_assignee_user_id=?) OR ((i.id IS NULL OR i.status<>?) AND a.sch_user_id=?) )
      ORDER BY a.actual_end, a.id`,
    [await nm('SERVICE_REVIEW', 'PENDING'), await nm('APPROVAL_STATUS', 'PENDING'), user.id, await nm('APPROVAL_STATUS', 'PENDING'), user.id]
  );
  return rows;
}

/** 6.6 – everything this user claimed: visit claims and expenses, with where each one is now */
export async function myClaims(user: AuthUser) {
  const [visits] = await masterDb.query(
    `SELECT a.id, a.appointment_number, a.status, a.claim_status, a.payout_type, a.service_review_status, a.service_review_remarks,
            a.actual_end, a.sap_document_no, k.case_number, k.case_type, e.expense_number AS claim_expense_number,
            (SELECT TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) FROM workflow_instances i JOIN users u ON u.id = i.current_assignee_user_id
              WHERE i.object_type='service_appointments' AND i.object_id=a.id AND i.workflow_code IN ('SA_PAYOUT_ENGINEER','SA_PAYOUT_SCH')
              ORDER BY i.id DESC LIMIT 1) AS waiting_with
       FROM service_appointments a LEFT JOIN cases k ON k.id = a.case_id LEFT JOIN expenses e ON e.id = a.claim_expense_id
      WHERE a.engineer_user_id=? AND a.status IN (?,?,?,?)
      ORDER BY a.id DESC LIMIT 200`,
    [user.id, await nm('SA_STATUS', 'COMPLETED'), await nm('SA_STATUS', 'SUBSEQUENTLY_COMPLETED'),
     await nm('SA_STATUS', 'IN_COMPLETE'), await nm('SA_STATUS', 'CANNOT_COMPLETE')]
  );
  const [expenses] = await masterDb.query(
    `SELECT e.id, e.expense_number, e.expense_type, e.expense_purpose, e.claimed_amount, e.total_expense, e.status, e.sap_document_no, e.created_at,
            (SELECT TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) FROM workflow_instances i JOIN users u ON u.id = i.current_assignee_user_id
              WHERE i.object_type='expenses' AND i.object_id=e.id ORDER BY i.id DESC LIMIT 1) AS waiting_with
       FROM expenses e WHERE e.claimant_user_id=? OR e.created_by_user_id=? ORDER BY e.id DESC LIMIT 200`,
    [user.id, user.id]
  );
  return { visits, expenses };
}
