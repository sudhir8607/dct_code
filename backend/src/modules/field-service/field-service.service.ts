import fs from 'fs';
import path from 'path';
import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { addCaseHistory, notify } from '../cases/case-events';
import { lovCode, lovLabel } from '../lov/lov.service';
import * as approvals from '../approvals/approvals.service';
import { useParts } from '../inventory/inventory.service';
import { afterCaseClosed } from '../closure/closure.service';
import { startClaimForVisit } from '../closure/claims.service';
import * as messages from '../messages/messages.service';

/**
 * Phase 4 – Engineer visit (service appointment, "SA").
 * Sources: Approval Hierarchy ("Case - SA ..." rows and "2nd SA Approval"), sheet "SA_Case - Stages_Status",
 * CM Process ("engineer fills service form with product consumption and uploads the signed service report"),
 * Case Flow chart (engineer phone check, Exicom / customer issue, visit without SA for exceptional cases).
 *
 * Rules use list codes; the names people see come from the list master.
 */

type Db = PoolConnection | typeof masterDb;
const who = (u: AuthUser) => `${u.name} (${u.userId})`;

/** Name of a list value from the master (falls back to a readable form of the code) */
const nm = (list: string, code: string) =>
  lovLabel(list, code, code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' '));

async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}

/** Case types that are billed to the customer go to "To be Invoiced" on closure; the rest are "Resolved" (Stages_Status sheet) */
const INVOICED_TYPES = new Set(['PM', 'INSTALLATION', 'AUDIT_AT', 'PAID_REPAIR']);

async function setCaseStage(conn: Db, caseId: number, statusCode: string, stageCode: string, by: string, remarks?: string) {
  const c = await one('SELECT status, stage FROM cases WHERE id=?', [caseId], conn);
  if (!c) return;
  const status = await nm('CASE_STATUS', statusCode);
  const stage = await nm('CASE_STAGE', stageCode);
  const closing = statusCode === 'CLOSED';
  await conn.query(
    `UPDATE cases SET status=?, stage=?${closing ? ', closed_at=COALESCE(closed_at, NOW())' : ''} WHERE id=?`,
    [status, stage, caseId]
  );
  if (c.status !== status) await addCaseHistory(conn, caseId, 'status', c.status, status, by, remarks);
  if (c.stage !== stage) await addCaseHistory(conn, caseId, 'stage', c.stage, stage, by, remarks);
}

async function saHistory(conn: Db, saId: number, field: string, oldV: unknown, newV: unknown, by: string, remarks?: string | null) {
  await conn.query(
    'INSERT INTO service_appointment_history (appointment_id, field_name, old_value, new_value, changed_by, remarks) VALUES (?,?,?,?,?,?)',
    [saId, field, oldV == null ? null : String(oldV), newV == null ? null : String(newV), by, remarks || null]
  );
}

// ---------------------------------------------------------------- engineers

/** Engineers of a circle with their open visits (for auto and manual assignment) */
export async function engineersFor(circleId: number | null) {
  const [rows]: any = await masterDb.query(
    `SELECT sr.id AS resource_id, sr.name, sr.user_id, sr.circle_id, sr.is_vendor,
            (SELECT COUNT(*) FROM service_appointments a
              WHERE a.engineer_user_id = sr.user_id AND a.completion_notes IS NULL
                AND a.status IN (SELECT display_value FROM reference_values WHERE domain_code='SA_STATUS' AND value_code IN ('SCHEDULED','DISPATCHED'))) AS open_jobs
       FROM service_resources sr
       JOIN users u ON u.id = sr.user_id AND u.is_active = 1
      WHERE sr.is_active = 1 ${circleId ? 'AND (sr.circle_id = ? OR sr.circle_id IS NULL)' : ''}
      ORDER BY (sr.circle_id IS NULL), open_jobs, sr.name`,
    circleId ? [circleId] : []
  );
  return rows;
}

/**
 * Dispatch logic (Approval Hierarchy: "SA will be directly assigned to Engineer"):
 * 1) the engineer mapped to the site, else 2) the engineer of the circle with the fewest open visits.
 */
async function pickEngineer(conn: Db, siteId: number | null, circleId: number | null): Promise<number | null> {
  if (siteId) {
    const r = await one(
      `SELECT sr.user_id FROM sites s JOIN service_resources sr ON sr.id = s.service_resource_id
         JOIN users u ON u.id = sr.user_id AND u.is_active = 1 WHERE s.id=? AND sr.is_active=1`,
      [siteId],
      conn
    );
    if (r?.user_id) return Number(r.user_id);
  }
  if (!circleId) return null;
  const list = (await engineersFor(circleId)).filter((e: any) => Number(e.circle_id) === Number(circleId));
  return list[0]?.user_id ? Number(list[0].user_id) : null;
}

// ---------------------------------------------------------------- create a visit

export interface VisitOptions {
  visitNo?: number;
  parentId?: number | null;
  chargeable?: boolean;
  issueOwner?: string | null;
  engineerUserId?: number | null;
  withoutSa?: boolean;
  createdBy?: number | null;
}

/**
 * Step 4.1 – a visit is created when the case reaches "Assigned to Dispatcher".
 * With an engineer it is Dispatched and the case moves to "Assigned to Engineer"; without one it stays Unassigned for the SCH.
 */
export async function createVisitForCase(conn: Db, caseId: number, by: string, opt: VisitOptions = {}) {
  const k = await one('SELECT * FROM cases WHERE id=?', [caseId], conn);
  if (!k) throw new AppError(404, 'Case not found');
  const engineer = opt.engineerUserId ?? (await pickEngineer(conn, k.site_id, k.circle_id));
  const statusCode = engineer ? 'DISPATCHED' : 'UNASSIGNED';
  const number = generateSerial('SA');
  const [r]: any = await conn.query(
    `INSERT INTO service_appointments
       (appointment_number, case_id, appointment_type, status, claim_status, site_id, asset_id, work_type, subject,
        engineer_user_id, sch_user_id, circle_id, zone_id, visit_no, parent_appointment_id, assignment_type,
        is_chargeable, issue_owner, without_sa, created_by_user_id, scheduled_start)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, ${engineer ? 'NOW()' : 'NULL'})`,
    [
      number, caseId, opt.visitNo && opt.visitNo > 1 ? 'Re-visit' : 'Visit', await nm('SA_STATUS', statusCode),
      await nm('SA_CLAIM_STATUS', 'TO_BE_CLAIMED'), k.site_id, k.asset_id, k.case_type, k.subject,
      engineer, k.sch_user_id, k.circle_id, k.zone_id, opt.visitNo || 1, opt.parentId || null,
      await nm('SA_ASSIGNMENT', opt.engineerUserId ? 'MANUAL' : 'AUTO'), opt.chargeable ? 1 : 0, opt.issueOwner || null,
      opt.withoutSa ? 1 : 0, opt.createdBy || null,
    ]
  );
  const saId = r.insertId;
  await saHistory(conn, saId, 'status', null, await nm('SA_STATUS', statusCode), by, engineer ? 'Assigned automatically' : 'No engineer found – waiting for SCH');
  if (engineer) {
    await conn.query('UPDATE cases SET engineer_user_id=? WHERE id=?', [engineer, caseId]);
    await setCaseStage(conn, caseId, 'IN_PROCESS', 'ASSIGNED_TO_ENGINEER', by, `Visit ${number} assigned`);
    await messages.send(conn, 'SA_ASSIGNED', [engineer], { record: number, case_number: k.case_number }, { type: 'service_appointments', id: saId }, '/m/field_service');
  } else {
    await setCaseStage(conn, caseId, 'IN_PROCESS', 'ASSIGNED_TO_DISPATCHER', by);
    await notify(conn, k.sch_user_id, `Visit ${number} needs an engineer`, `No engineer is mapped for case ${k.case_number}. Please assign one.`, 'service_appointments', saId);
  }
  return { id: saId, appointment_number: number, engineer_user_id: engineer };
}

// ---------------------------------------------------------------- lists

const SA_SQL = `
  SELECT a.*, k.case_number, k.case_type, k.stage AS case_stage, k.caller_name, k.caller_mobile, k.description AS fault,
         s.site_id AS site_code, s.site_name, s.site_address, c.circle_name, acc.account_name,
         ast.serial_no, p.part_code AS asset_part_code,
         TRIM(CONCAT_WS(' ', eu.first_name, eu.last_name)) AS engineer_name
    FROM service_appointments a
    JOIN cases k ON k.id = a.case_id
    LEFT JOIN sites s ON s.id = a.site_id
    LEFT JOIN circles c ON c.id = a.circle_id
    LEFT JOIN accounts acc ON acc.id = k.account_id
    LEFT JOIN assets ast ON ast.id = a.asset_id
    LEFT JOIN products p ON p.id = ast.part_code_id
    LEFT JOIN users eu ON eu.id = a.engineer_user_id`;

/** Engineer: own jobs that are not finished */
export async function myJobs(user: AuthUser, includeDone: boolean) {
  const done = ['COMPLETED', 'SUBSEQUENTLY_COMPLETED', 'CANNOT_COMPLETE', 'IN_COMPLETE', 'REJECTED'];
  const [rows] = await masterDb.query(
    `${SA_SQL} WHERE a.engineer_user_id = ?
       ${includeDone ? '' : `AND a.status NOT IN (SELECT display_value FROM reference_values WHERE domain_code='SA_STATUS' AND value_code IN (${done.map(() => '?').join(',')}))`}
     ORDER BY a.id DESC LIMIT 200`,
    includeDone ? [user.id] : [user.id, ...done]
  );
  return rows;
}

/** SCH dispatch board: visits of own cases (or all, with View All) */
export async function board(user: AuthUser, seeAll: boolean, onlyOpen: boolean) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (!seeAll) {
    where.push('(a.sch_user_id = ? OR k.sch_user_id = ?)');
    args.push(user.id, user.id);
  }
  if (onlyOpen) {
    where.push(`a.status IN (SELECT display_value FROM reference_values WHERE domain_code='SA_STATUS' AND value_code IN ('UNASSIGNED','SCHEDULED','DISPATCHED'))`);
  }
  const [rows] = await masterDb.query(`${SA_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT 300`, args);
  return rows;
}

export async function getVisit(id: number, user: AuthUser, seeAll: boolean) {
  const a: any = await one(`${SA_SQL} WHERE a.id=?`, [id]);
  if (!a) throw new AppError(404, 'Visit not found');
  const isApprover = await one(
    `SELECT 1 FROM workflow_instances WHERE object_type='service_appointments' AND object_id=? AND current_assignee_user_id=?`,
    [id, user.id]
  );
  if (!seeAll && !isApprover && ![a.engineer_user_id, a.sch_user_id].map(Number).includes(user.id) && !(await isRshFor(user, a.zone_id))) {
    throw new AppError(403, 'This visit is not yours');
  }
  const [parts] = await masterDb.query(
    `SELECT sp.*, p.product_description FROM service_appointment_parts sp LEFT JOIN products p ON p.id = sp.product_id WHERE sp.appointment_id=? ORDER BY sp.id`,
    [id]
  );
  const [history] = await masterDb.query('SELECT * FROM service_appointment_history WHERE appointment_id=? ORDER BY id', [id]);
  // Phase 6: the pay-out request of the visit (who it waits with) and the normal pay-out expense
  const payout = await one(
    `SELECT i.id, i.workflow_code, i.status, i.current_stage, i.current_seq, i.current_assignee_user_id, i.round_no,
            TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS waiting_with
       FROM workflow_instances i LEFT JOIN users u ON u.id = i.current_assignee_user_id
      WHERE i.object_type='service_appointments' AND i.object_id=? AND i.workflow_code IN ('SA_PAYOUT_ENGINEER','SA_PAYOUT_SCH')
      ORDER BY i.id DESC LIMIT 1`,
    [id]
  );
  const expense = a.claim_expense_id ? await one('SELECT id, expense_number, status, claimed_amount FROM expenses WHERE id=?', [a.claim_expense_id]) : null;
  return { ...a, parts, history, payout, claim_expense: expense };
}

/** Step 4.4 – the engineer's own stock (location of the engineer's service resource) */
export async function myStock(user: AuthUser) {
  const [rows] = await masterDb.query(
    `SELECT p.part_code, p.product_description, b.quantity_on_hand, b.quantity_reserved, l.name AS location_name
       FROM service_resources sr
       JOIN inventory_balances b ON b.location_id = sr.location_id
       JOIN products p ON p.id = b.product_id
       LEFT JOIN locations l ON l.id = b.location_id
      WHERE sr.user_id = ? AND sr.is_active = 1 AND b.quantity_on_hand > 0
      ORDER BY p.part_code`,
    [user.id]
  );
  return rows;
}

// ---------------------------------------------------------------- SCH: assign

/** Step 4.1 – SCH assigns (or re-assigns) by hand ("Case - SA Assignment | SCH | Manual Assignment") */
export async function assign(id: number, engineerUserId: number, scheduledStart: string | null, user: AuthUser) {
  if (!engineerUserId) throw new AppError(400, 'Choose the engineer');
  const conn = await masterDb.getConnection();
  try {
    await conn.beginTransaction();
    const a = await one('SELECT * FROM service_appointments WHERE id=? FOR UPDATE', [id], conn);
    if (!a) throw new AppError(404, 'Visit not found');
    const open = [await nm('SA_STATUS', 'UNASSIGNED'), await nm('SA_STATUS', 'SCHEDULED'), await nm('SA_STATUS', 'DISPATCHED')];
    if (!open.includes(a.status)) throw new AppError(400, `This visit is already ${a.status}`);
    const eng = await one(
      'SELECT u.id, TRIM(CONCAT_WS(" ", u.first_name, u.last_name)) AS name FROM users u JOIN service_resources sr ON sr.user_id = u.id AND sr.is_active = 1 WHERE u.id=? AND u.is_active=1',
      [engineerUserId],
      conn
    );
    if (!eng) throw new AppError(400, 'This user is not an active engineer (service resource)');
    const by = who(user);
    const status = await nm('SA_STATUS', scheduledStart ? 'SCHEDULED' : 'DISPATCHED');
    await conn.query(
      'UPDATE service_appointments SET engineer_user_id=?, status=?, scheduled_start=COALESCE(?, scheduled_start, NOW()), assignment_type=? WHERE id=?',
      [engineerUserId, status, scheduledStart || null, await nm('SA_ASSIGNMENT', 'MANUAL'), id]
    );
    await saHistory(conn, id, 'engineer', a.engineer_user_id, eng.name, by, 'Assigned by SCH');
    if (a.status !== status) await saHistory(conn, id, 'status', a.status, status, by);
    await conn.query('UPDATE cases SET engineer_user_id=? WHERE id=?', [engineerUserId, a.case_id]);
    await setCaseStage(conn, a.case_id, 'IN_PROCESS', 'ASSIGNED_TO_ENGINEER', by, `Visit ${a.appointment_number} assigned to ${eng.name}`);
    const kc = await one('SELECT case_number FROM cases WHERE id=?', [a.case_id], conn);
    await messages.send(conn, 'SA_ASSIGNED', [engineerUserId], { record: a.appointment_number, case_number: kc?.case_number }, { type: 'service_appointments', id }, '/m/field_service');
    await conn.commit();
    await recordAudit('SA_ASSIGNED', 'service_appointments', id, by, { engineer: a.engineer_user_id }, { engineer: engineerUserId });
    return { ok: true, status };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------- engineer actions

export async function lockOwnOpenVisit(conn: Db, id: number, user: AuthUser) {
  const a = await one('SELECT * FROM service_appointments WHERE id=? FOR UPDATE', [id], conn);
  if (!a) throw new AppError(404, 'Visit not found');
  if (!user.isAdmin && Number(a.engineer_user_id) !== user.id) throw new AppError(403, 'Only the engineer of this visit can do this');
  const open = [await nm('SA_STATUS', 'SCHEDULED'), await nm('SA_STATUS', 'DISPATCHED')];
  if (!open.includes(a.status)) throw new AppError(400, `This visit is already ${a.status}`);
  return a;
}

async function saveParts(conn: Db, saId: number, parts: any[] | undefined) {
  for (const p of parts || []) {
    const code = String(p?.part_code || '').trim();
    if (!code && !p?.product_id) continue;
    const prod = p.product_id
      ? await one('SELECT id, part_code FROM products WHERE id=?', [p.product_id], conn)
      : await one('SELECT id, part_code FROM products WHERE part_code=?', [code], conn);
    if (!prod) throw new AppError(400, `Part code "${code || p.product_id}" is not in the product master`);
    const qty = Number(p.quantity || 1);
    if (!(qty > 0)) throw new AppError(400, `Quantity for ${prod.part_code} must be more than 0`);
    await conn.query(
      'INSERT INTO service_appointment_parts (appointment_id, product_id, part_code, quantity, faulty_serial_no, fitted_serial_no, remarks, faulty_part_code) VALUES (?,?,?,?,?,?,?,?)',
      [saId, prod.id, prod.part_code, qty, p.faulty_serial_no || null, p.fitted_serial_no || null, p.remarks || null, String(p.faulty_part_code || '').trim() || null]
    );
  }
}

/** Closing a case after a successful visit: billed types → To be Invoiced, others → Resolved */
async function closeCaseAfterVisit(conn: Db, caseId: number, by: string, remark: string) {
  const k = await one('SELECT case_type FROM cases WHERE id=?', [caseId], conn);
  const typeCode = (await lovCode('CASE_TYPE', k?.case_type)) || '';
  const invoiced = INVOICED_TYPES.has(typeCode);
  await setCaseStage(conn, caseId, 'CLOSED', invoiced ? 'TO_BE_INVOICED' : 'RESOLVED', by, remark);
  await afterCaseClosed(conn, caseId, invoiced);
}

/** Step 4.3 – engineer phone check: fixed on phone → visit closed, case closed */
export async function phoneFix(id: number, remarks: string, user: AuthUser) {
  if (!remarks?.trim()) throw new AppError(400, 'Write what was done on the phone');
  return inTx(async (conn) => {
    const a = await lockOwnOpenVisit(conn, id, user);
    const by = who(user);
    const status = await nm('SA_STATUS', 'COMPLETED');
    await conn.query(
      'UPDATE service_appointments SET status=?, claim_status=?, resolution_type=?, work_done=?, completion_notes=?, actual_start=COALESCE(actual_start, NOW()), actual_end=NOW() WHERE id=?',
      [status, await nm('SA_CLAIM_STATUS', 'NON_PAYABLE'), await nm('SA_RESOLUTION', 'PHONE'), remarks, remarks, id]
    );
    await saHistory(conn, id, 'status', a.status, status, by, 'Fixed on phone – no site visit');
    await conn.query('UPDATE service_appointments SET payout_type=? WHERE id=?', [await nm('PAYOUT_TYPE', 'NONE'), id]);
    await closeCaseAfterVisit(conn, a.case_id, by, `Fixed on phone by engineer (${a.appointment_number})`);
    await notify(conn, a.sch_user_id, `Fixed on phone ${a.appointment_number}`, `${user.name}: ${remarks}`, 'service_appointments', id);
    return { ok: true, status };
  });
}

/** Step 4.5 – visit report: work done, parts used, photo of the signed service report → Completed */
export async function complete(id: number, body: any, user: AuthUser) {
  if (!String(body?.work_done || '').trim()) throw new AppError(400, 'Write the work done');
  if (!body?.report_attachment_id) throw new AppError(400, 'Upload the photo of the service report signed by the customer');
  if (!String(body?.customer_rep_name || '').trim()) throw new AppError(400, 'Name of the customer representative who signed is required');
  return inTx(async (conn) => {
    const a = await lockOwnOpenVisit(conn, id, user);
    await checkAttachment(conn, body.report_attachment_id, id, user);
    const by = who(user);
    const status = await nm('SA_STATUS', a.visit_no > 1 ? 'SUBSEQUENTLY_COMPLETED' : 'COMPLETED');
    await saveParts(conn, id, body.parts);
    // Phase 9.4 – parts used come out of the engineer's stock; faulty part goes back in as Faulty
    await useParts(conn, id, Number(a.engineer_user_id), user);
    await conn.query(
      `UPDATE service_appointments SET status=?, claim_status=?, resolution_type=?, work_done=?, completion_notes=?, customer_rep_name=?,
              report_attachment_id=?, actual_start=COALESCE(actual_start, ?, NOW()), actual_end=NOW() WHERE id=?`,
      [status, await nm('SA_CLAIM_STATUS', 'TO_BE_CLAIMED'), await nm('SA_RESOLUTION', 'SITE_VISIT'), body.work_done, body.work_done,
       body.customer_rep_name, body.report_attachment_id, body.actual_start || null, id]
    );
    await saHistory(conn, id, 'status', a.status, status, by, 'Visit report submitted');
    await closeCaseAfterVisit(conn, a.case_id, by, `Visit ${a.appointment_number} completed`);
    // Phase 6.3: the claim starts by itself (fixed pay-out) or waits for a normal claim
    await startClaimForVisit(conn, id, user);
    await notify(conn, a.sch_user_id, `Visit completed ${a.appointment_number}`, `${user.name} completed the visit. Please review the work and the claim.`, 'service_appointments', id);
    return { ok: true, status };
  });
}

/**
 * Step 4.6 – visit not finished. In-Complete may ask for a 2nd visit (goes to SCH, then Zonal Head, then CC);
 * the engineer says whose issue it is: Exicom (free re-visit) or customer (chargeable).
 * Cannot Complete ends the visit without a re-visit.
 */
export async function notDone(id: number, body: any, user: AuthUser) {
  const kind = body?.kind === 'CANNOT_COMPLETE' ? 'CANNOT_COMPLETE' : 'IN_COMPLETE';
  if (!String(body?.reason || '').trim()) throw new AppError(400, 'Write why the visit could not be finished');
  const wantRevisit = kind === 'IN_COMPLETE' && !!body?.request_revisit;
  if (wantRevisit && !['EXICOM', 'CUSTOMER'].includes(body?.issue_owner)) throw new AppError(400, 'Say whose issue it is: Exicom or customer');
  return inTx(async (conn) => {
    const a = await lockOwnOpenVisit(conn, id, user);
    if (body.report_attachment_id) await checkAttachment(conn, body.report_attachment_id, id, user);
    const by = who(user);
    const status = await nm('SA_STATUS', kind);
    await saveParts(conn, id, body.parts);
    // Phase 9.4 – parts used come out of the engineer's stock; faulty part goes back in as Faulty
    await useParts(conn, id, Number(a.engineer_user_id), user);
    await conn.query(
      `UPDATE service_appointments SET status=?, claim_status=?, not_done_reason=?, work_done=?, issue_owner=?, revisit_status=?,
              report_attachment_id=COALESCE(?, report_attachment_id), actual_start=COALESCE(actual_start, NOW()), actual_end=NOW() WHERE id=?`,
      [status, await nm('SA_CLAIM_STATUS', 'TO_BE_CLAIMED'), body.reason, body.work_done || null,
       body.issue_owner ? await nm('ISSUE_OWNER', body.issue_owner) : null,
       null, body.report_attachment_id || null, id]
    );
    await saHistory(conn, id, 'status', a.status, status, by, body.reason);
    if (wantRevisit) {
      // Phase 5: the 2nd visit request goes through the approval engine (rule SA_REVISIT: SCH → Zonal Head)
      await saHistory(conn, id, 'revisit', null, await nm('REVISIT_STATUS', 'PENDING_SCH'), by, `2nd visit requested – ${await nm('ISSUE_OWNER', body.issue_owner)}`);
      await approvals.start(conn, 'SA_REVISIT', id, user, body.reason);
    } else {
      await notify(conn, a.sch_user_id, `Visit ${status} ${a.appointment_number}`, `${user.name}: ${body.reason}`, 'service_appointments', id);
    }
    // the case stays "Assigned to Engineer" until a later visit finishes it or the SCH decides
    return { ok: true, status, revisit: wantRevisit };
  });
}

// ---------------------------------------------------------------- 2nd visit approval (SCH → Zonal Head → CC)

async function isRshFor(user: AuthUser, zoneId: number | null): Promise<boolean> {
  if (!zoneId) return false;
  const r = await one(
    `SELECT 1 FROM users u LEFT JOIN user_profiles p ON p.id = u.profile_id
      WHERE u.id=? AND u.zone_id=? AND (p.name LIKE '%Zonal%' OR p.name LIKE '%RSH%')`,
    [user.id, zoneId]
  );
  return !!r;
}


/** 2nd visit requests waiting for this user (from the approval engine) */
export async function revisitQueue(user: AuthUser) {
  const mine: any[] = (await approvals.myApprovals(user)) as any[];
  const ids = mine.filter((i) => i.workflow_code === 'SA_REVISIT').map((i) => Number(i.object_id));
  if (!ids.length) return [];
  const [rows] = await masterDb.query(`${SA_SQL} WHERE a.id IN (${ids.map(() => '?').join(',')}) ORDER BY a.id DESC`, ids);
  return rows;
}

/** Decide the open 2nd visit request of a visit (SCH first, then Zonal Head) – done by the approval engine */
export async function decideRevisit(id: number, approve: boolean, remarks: string, user: AuthUser) {
  const inst = await one(
    `SELECT id FROM workflow_instances WHERE workflow_code='SA_REVISIT' AND object_id=? AND status=? ORDER BY id DESC LIMIT 1`,
    [id, await nm('APPROVAL_STATUS', 'PENDING')]
  );
  if (!inst) throw new AppError(400, 'There is no 2nd visit request waiting on this visit');
  const r: any = await approvals.inTx((conn) => approvals.act(conn, inst.id, approve ? 'APPROVE' : 'REJECT', remarks, user));
  const a = await one('SELECT revisit_status FROM service_appointments WHERE id=?', [id]);
  const next = await one('SELECT id, appointment_number FROM service_appointments WHERE parent_appointment_id=? ORDER BY id DESC LIMIT 1', [id]);
  return { ok: true, revisit_status: a?.revisit_status, request: r, next: next || undefined };
}

/** When the 2nd visit request is finally approved: create the visit and tell Customer Care ("Customercare - Multiple SA") */
approvals.onFinish('SA_REVISIT', async (conn, inst, outcome, by) => {
  const a = await one('SELECT * FROM service_appointments WHERE id=?', [inst.object_id], conn);
  if (!a) return;
  await saHistory(conn, a.id, 'revisit', null, a.revisit_status, by, outcome === 'APPROVED' ? 'Approved by Zonal Head' : 'Rejected');
  if (outcome !== 'APPROVED') return; // Phase 13: the engineer gets ADDITIONAL_SA_REJECTED from the approval engine
  const issue = await lovCode('ISSUE_OWNER', a.issue_owner);
  const next = await createVisitForCase(conn, a.case_id, by, {
    visitNo: Number(a.visit_no) + 1,
    parentId: a.id,
    chargeable: issue === 'CUSTOMER',
    issueOwner: a.issue_owner,
    engineerUserId: a.engineer_user_id,
    createdBy: inst.initiated_by,
  });
  const k = await one('SELECT case_number, created_by_user_id FROM cases WHERE id=?', [a.case_id], conn);
  await notify(conn, k?.created_by_user_id, `2nd visit approved – case ${k?.case_number}`,
    `Visit ${next.appointment_number} created${issue === 'CUSTOMER' ? ' (chargeable to customer)' : ''}. Please inform the customer.`, 'service_appointments', next.id);
});

// ---------------------------------------------------------------- exceptional: visit without SA

/** Step 4.7 – exceptional case: the engineer visits first and records it after (no SA was created before) */
export async function visitWithoutSa(caseId: number, user: AuthUser) {
  return inTx(async (conn) => {
    const k = await one('SELECT * FROM cases WHERE id=? FOR UPDATE', [caseId], conn);
    if (!k) throw new AppError(404, 'Case not found');
    if (!k.is_exceptional) throw new AppError(400, 'Only an Exceptional case can be visited without a service appointment');
    const isRes = await one('SELECT 1 FROM service_resources WHERE user_id=? AND is_active=1', [user.id], conn);
    if (!isRes && !user.isAdmin) throw new AppError(403, 'Only an engineer (service resource) can do this');
    const v = await createVisitForCase(conn, caseId, who(user), { engineerUserId: user.id, withoutSa: true, createdBy: user.id });
    return v;
  });
}

/** Exceptional cases an engineer may visit: in the circles of the engineer */
export async function exceptionalForEngineer(user: AuthUser) {
  const [rows] = await masterDb.query(
    `SELECT k.id, k.case_number, k.subject, k.reported_serial_no, s.site_id AS site_code, s.site_name, c.circle_name
       FROM cases k LEFT JOIN sites s ON s.id = k.site_id LEFT JOIN circles c ON c.id = k.circle_id
      WHERE k.is_exceptional = 1 AND k.closed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM service_appointments a WHERE a.case_id = k.id)
        AND (k.circle_id IN (SELECT circle_id FROM service_resources WHERE user_id=? AND is_active=1)
             OR k.site_id IN (SELECT s2.id FROM sites s2 JOIN service_resources r ON r.id = s2.service_resource_id WHERE r.user_id=?))
      ORDER BY k.id DESC LIMIT 100`,
    [user.id, user.id]
  );
  return rows;
}

// ---------------------------------------------------------------- photo of the signed service report

export const UPLOAD_DIR = path.resolve(__dirname, '../../../uploads');
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

export async function saveReportPhoto(saId: number, file: Buffer, mime: string, fileName: string, user: AuthUser) {
  const ext = IMAGE_TYPES[mime];
  if (!ext) throw new AppError(400, 'Upload a photo (JPG, PNG, WEBP) or a PDF');
  if (!file?.length) throw new AppError(400, 'The file is empty');
  const a = await one('SELECT engineer_user_id FROM service_appointments WHERE id=?', [saId]);
  if (!a) throw new AppError(404, 'Visit not found');
  if (!user.isAdmin && Number(a.engineer_user_id) !== user.id) throw new AppError(403, 'Only the engineer of this visit can upload its report');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const stored = `sa-${saId}-${Date.now()}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), file);
  const [r]: any = await masterDb.query(
    'INSERT INTO document_attachments (object_type, object_id, file_name, storage_path, mime_type, uploaded_by) VALUES (?,?,?,?,?,?)',
    ['service_appointments', saId, String(fileName || stored).slice(0, 250), stored, mime, user.id]
  );
  return { id: r.insertId, file_name: fileName };
}

async function checkAttachment(conn: Db, attId: number, saId: number, user: AuthUser) {
  const att = await one('SELECT * FROM document_attachments WHERE id=?', [attId], conn);
  if (!att || att.object_type !== 'service_appointments' || Number(att.object_id) !== saId) {
    throw new AppError(400, 'The service report photo does not belong to this visit');
  }
  if (!user.isAdmin && Number(att.uploaded_by) !== user.id) throw new AppError(400, 'Upload the report photo yourself');
}

export async function attachmentFile(attId: number, user: AuthUser, seeAll: boolean) {
  const att = await one('SELECT * FROM document_attachments WHERE id=?', [attId]);
  if (!att) throw new AppError(404, 'File not found');
  if (att.object_type === 'service_appointments') await getVisit(Number(att.object_id), user, seeAll); // same access as the visit
  const full = path.join(UPLOAD_DIR, path.basename(att.storage_path));
  if (!fs.existsSync(full)) throw new AppError(404, 'File not found');
  return { full, mime: att.mime_type, name: att.file_name };
}

// ---------------------------------------------------------------- helper

async function inTx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await masterDb.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
