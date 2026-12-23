import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import * as messages from '../messages/messages.service';
import { notify } from '../cases/case-events';
import { lovLabel } from '../lov/lov.service';

/**
 * Phase 5 – Approval engine. One engine for every approval in the system.
 *  - workflow_types       : one rule per request type (from the Approval_Rejection sheet)
 *  - workflow_definitions : the steps of each rule, in order, with who approves
 *  - workflow_instances   : one request (a record going through a rule)
 *  - approval_history     : the timeline of each request
 * Who approves is worked out from the record: its SCH, the Zonal Head of its zone, or a profile (HOD, Finance ...).
 */

type Db = PoolConnection | typeof masterDb;
const who = (u: AuthUser) => `${u.name} (${u.userId})`;
const nm = (list: string, code: string) => lovLabel(list, code, code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' '));

async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}

/** Tables the engine may write a status into (and read area from). Nothing else can be touched. */
const OBJECT_TABLES = new Set(['service_appointments', 'expenses', 'vendor_invoices', 'quotes', 'wcc_headers', 'partcode_change_request', 'ber_reissue_requests', 'scrap_batches']);
const RECORD_NAMES: Record<string, string> = { service_appointments: 'Visit', expenses: 'Expense', vendor_invoices: 'Invoice', quotes: 'Quote', wcc_headers: 'WCC', partcode_change_request: 'Part code change', ber_reissue_requests: 'BER re-issue', scrap_batches: 'Scrap batch' };
const LABEL_COLUMNS = ['appointment_number', 'claim_number', 'expense_number', 'invoice_number', 'quote_number', 'wcc_number', 'ref_id', 'request_number', 'batch_number', 'subject', 'id'];

// ---------------------------------------------------------------- hooks (what happens when a rule finishes)

export type Outcome = 'APPROVED' | 'REJECTED';
type Hook = (conn: PoolConnection, inst: any, outcome: Outcome, by: string, user: AuthUser) => Promise<void>;
const hooks: Record<string, Hook> = {};
/** Modules register what should happen when their request is finally approved or rejected */
export function onFinish(workflowCode: string, hook: Hook) {
  hooks[workflowCode] = hook;
}

/** Modules can also react to each single step (approve / reject / send back) */
type StepHook = (conn: PoolConnection, inst: any, action: 'APPROVE' | 'REJECT' | 'SEND_BACK', step: any, remarks: string, user: AuthUser) => Promise<void>;
const stepHooks: Record<string, StepHook> = {};
export function onAction(workflowCode: string, hook: StepHook) {
  stepHooks[workflowCode] = hook;
}

// ---------------------------------------------------------------- area and approver

interface Area { circle_id: number | null; zone_id: number | null; sch_user_id: number | null }

async function areaOf(conn: Db, table: string, objectId: number, initiatorId: number): Promise<{ area: Area; label: string }> {
  const rec = await one(`SELECT * FROM \`${table}\` WHERE id=?`, [objectId], conn);
  if (!rec) throw new AppError(404, 'Record not found');
  const ini = await one('SELECT circle_id, zone_id FROM users WHERE id=?', [initiatorId], conn);
  // a record linked to a case takes its area from the case
  const kase = rec.case_id ? await one('SELECT circle_id, zone_id, sch_user_id FROM cases WHERE id=?', [rec.case_id], conn) : null;
  let circle = rec.circle_id ?? kase?.circle_id ?? ini?.circle_id ?? null;
  let zone = rec.zone_id ?? kase?.zone_id ?? null;
  if (!zone && circle) zone = (await one('SELECT zone_id FROM circles WHERE id=?', [circle], conn))?.zone_id ?? null;
  if (!zone) zone = ini?.zone_id ?? null;
  let sch = rec.sch_user_id ?? kase?.sch_user_id ?? null;
  if (!sch && circle) {
    const c = await one('SELECT battery_manager_id, power_manager_id, ev_manager_id FROM circles WHERE id=?', [circle], conn);
    sch = c?.battery_manager_id || c?.power_manager_id || c?.ev_manager_id || null;
  }
  const labelCol = LABEL_COLUMNS.find((k) => rec[k]);
  return { area: { circle_id: circle, zone_id: zone, sch_user_id: sch }, label: `${RECORD_NAMES[table] || table} ${rec[labelCol || 'id']}` };
}

async function approverFor(conn: Db, step: any, area: Area): Promise<number | null> {
  switch (step.approver_kind) {
    case 'RECORD_SCH':
      return area.sch_user_id;
    case 'USER':
      return step.approver_user_id || null;
    case 'ZONAL_HEAD': {
      if (!area.zone_id) return null;
      const r = await one(
        `SELECT u.id FROM users u JOIN user_profiles p ON p.id = u.profile_id
          WHERE u.zone_id=? AND u.is_active=1 AND (p.name LIKE '%Zonal%' OR p.name LIKE '%RSH%') ORDER BY u.id LIMIT 1`,
        [area.zone_id],
        conn
      );
      return r?.id ?? null;
    }
    case 'PROFILE': {
      if (!step.approver_profile_id) return null;
      // prefer someone in the same zone / circle, else anyone with the profile
      const r = await one(
        `SELECT u.id FROM users u WHERE u.profile_id=? AND u.is_active=1 AND COALESCE(u.locked,0)=0
          ORDER BY (u.zone_id <=> ?) DESC, (u.circle_id <=> ?) DESC, u.id LIMIT 1`,
        [step.approver_profile_id, area.zone_id, area.circle_id],
        conn
      );
      return r?.id ?? null;
    }
    default:
      return null;
  }
}

async function stepsOf(conn: Db, code: string) {
  const [rows]: any = await conn.query(
    'SELECT * FROM workflow_definitions WHERE workflow_code=? AND is_active=1 ORDER BY sequence_no, id',
    [code]
  );
  return rows as any[];
}

async function typeOf(conn: Db, code: string) {
  const t = await one('SELECT * FROM workflow_types WHERE code=? AND is_active=1', [code], conn);
  if (!t) throw new AppError(400, `Approval rule "${code}" does not exist or is inactive`);
  if (!OBJECT_TABLES.has(t.object_type)) throw new AppError(400, `Approval rule "${code}" points to an unsupported record type`);
  return t;
}

async function setRecordStatus(conn: Db, t: any, objectId: number, status: string | null) {
  if (!t.status_field || !status) return;
  if (!/^[a-z_]+$/.test(t.status_field)) throw new AppError(500, 'Bad status field in approval rule');
  await conn.query(`UPDATE \`${t.object_type}\` SET \`${t.status_field}\`=? WHERE id=?`, [status, objectId]);
}

async function history(conn: Db, inst: any, step: any | null, actionCode: string, user: { id: number | null; name: string }, remarks?: string | null, assignedTo?: number | null) {
  await conn.query(
    `INSERT INTO approval_history (object_type, object_id, stage_code, assigned_to, assigned_at, action, acted_at, remarks, instance_id, step_name, actor_user_id, actor_name, round_no)
     VALUES (?,?,?,?,NOW(),?,NOW(),?,?,?,?,?,?)`,
    [inst.object_type, inst.object_id, step?.stage_code || null, assignedTo ?? null, await nm('APPROVAL_ACTION', actionCode), remarks || null,
     inst.id, step?.stage_name || null, user.id, user.name, inst.round_no]
  );
}

/**
 * Phase 13 – the message for an approval event, from the template master.
 * Expenses, visits (fixed pay-out), 2nd visit and Paid Repair quotes have their own templates; the rest use APPROVAL_NEEDED / APPROVAL_DONE.
 */
const WAITING_EVENT: Record<string, string> = {
  EXPENSE_ENGINEER: 'EXPENSE_APPROVAL', EXPENSE_SCH: 'EXPENSE_APPROVAL', EXPENSE_CORE: 'EXPENSE_APPROVAL', EXPENSE_CC: 'EXPENSE_APPROVAL',
  SA_PAYOUT_ENGINEER: 'SA_APPROVAL', SA_PAYOUT_SCH: 'SA_APPROVAL', SA_REVISIT: 'ADDITIONAL_SA_REQUEST',
};
const REJECTED_EVENT: Record<string, string> = {
  EXPENSE_ENGINEER: 'EXPENSE_REJECTED', EXPENSE_SCH: 'EXPENSE_REJECTED', EXPENSE_CORE: 'EXPENSE_REJECTED', EXPENSE_CC: 'EXPENSE_REJECTED',
  SA_PAYOUT_ENGINEER: 'SA_CLAIM_REJECTED', SA_PAYOUT_SCH: 'SA_CLAIM_REJECTED', SA_REVISIT: 'ADDITIONAL_SA_REJECTED', PAID_REPAIR_QUOTE: 'QUOTE_REJECTED',
};
const LINKS: Record<string, string> = {
  expenses: '/m/expense_management', service_appointments: '/m/field_service', vendor_invoices: '/m/vendor_claims', quotes: '/m/paid_repair',
  ber_reissue_requests: '/m/repair', scrap_batches: '/m/repair', partcode_change_request: '/m/inventory',
};
async function messageFor(conn: Db, inst: any, t: any, kind: 'WAITING' | Outcome, to: Array<number | null>, extra: Record<string, string>) {
  const rec = await one(`SELECT * FROM \`${inst.object_type}\` WHERE id=?`, [inst.object_id], conn).catch(() => null);
  const kase = rec?.case_id ? await one('SELECT case_number FROM cases WHERE id=?', [rec.case_id], conn) : null;
  const initiator = await one("SELECT TRIM(CONCAT_WS(' ', first_name, last_name)) AS n FROM users WHERE id=?", [inst.initiated_by], conn);
  let event = kind === 'WAITING' ? WAITING_EVENT[inst.workflow_code] || 'APPROVAL_NEEDED' : kind === 'REJECTED' ? REJECTED_EVENT[inst.workflow_code] || 'APPROVAL_DONE' : 'APPROVAL_DONE';
  if (event === 'EXPENSE_REJECTED' && ['OFFICIAL', 'TRAINING'].includes(String(rec?.purpose_code))) event = 'GENERAL_EXPENSE_REJECTED';
  const label = String(inst.record_label || '').replace(/^\S+\s/, '');
  await messages.send(conn, event, to, {
    record: label, rule: t.name, initiator: initiator?.n || '', case_number: kase?.case_number || '', outcome: kind === 'APPROVED' ? 'Approved' : 'Rejected', ...extra,
  }, { type: 'workflow_instances', id: inst.id }, kind === 'WAITING' ? '/m/approvals' : LINKS[inst.object_type] || '/m/approvals');
}

/** Put the request on a step: find the approver, write status, notify */
async function moveTo(conn: Db, inst: any, t: any, step: any, by: { id: number | null; name: string }) {
  const area: Area = { circle_id: inst.circle_id, zone_id: inst.zone_id, sch_user_id: inst.sch_user_id };
  const approver = await approverFor(conn, step, area);
  if (!approver) {
    throw new AppError(400, `No approver found for step "${step.stage_name}" (${await nm('APPROVER_KIND', step.approver_kind)}). Set the user first.`);
  }
  await conn.query(
    `UPDATE workflow_instances SET current_stage=?, current_seq=?, current_assignee_user_id=?, status=?, assigned_at=NOW(),
            due_at=DATE_ADD(NOW(), INTERVAL ? HOUR), last_reminder_at=NULL, reminders_sent=0 WHERE id=?`,
    [step.stage_code, step.sequence_no, approver, await nm('APPROVAL_STATUS', 'PENDING'), t.reminder_hours || 48, inst.id]
  );
  await messageFor(conn, inst, t, 'WAITING', [approver], { step: step.stage_name });
  return approver;
}

// ---------------------------------------------------------------- public API

/** Step 5.2 – start a request on a record */
export async function start(conn: PoolConnection, code: string, objectId: number, user: AuthUser, remarks?: string) {
  const t = await typeOf(conn, code);
  const open = await one(
    `SELECT id FROM workflow_instances WHERE workflow_code=? AND object_id=? AND status IN (?, ?)`,
    [code, objectId, await nm('APPROVAL_STATUS', 'PENDING'), await nm('APPROVAL_STATUS', 'SENT_BACK')],
    conn
  );
  if (open) throw new AppError(400, 'This record already has a request in progress');
  const steps = await stepsOf(conn, code);
  if (!steps.length) throw new AppError(400, `Approval rule "${t.name}" has no steps`);
  const { area, label } = await areaOf(conn, t.object_type, objectId, user.id);
  const [r]: any = await conn.query(
    `INSERT INTO workflow_instances (workflow_code, object_type, object_id, status, initiated_by, record_label, circle_id, zone_id, sch_user_id, remarks)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [code, t.object_type, objectId, await nm('APPROVAL_STATUS', 'PENDING'), user.id, label, area.circle_id, area.zone_id, area.sch_user_id, remarks || null]
  );
  const inst = await one('SELECT * FROM workflow_instances WHERE id=?', [r.insertId], conn);
  await setRecordStatus(conn, t, objectId, t.submitted_status);
  const approver = await moveTo(conn, inst, t, steps[0], { id: user.id, name: user.name });
  await history(conn, inst, steps[0], 'SUBMIT', { id: user.id, name: user.name }, remarks, approver);
  return { id: inst.id, step: steps[0].stage_name, approver_user_id: approver };
}

async function lockInstance(conn: PoolConnection, id: number) {
  const inst = await one('SELECT * FROM workflow_instances WHERE id=? FOR UPDATE', [id], conn);
  if (!inst) throw new AppError(404, 'Request not found');
  return inst;
}

/** Steps 5.4 – approve, reject or send back */
export async function act(conn: PoolConnection, id: number, action: 'APPROVE' | 'REJECT' | 'SEND_BACK', remarks: string, user: AuthUser) {
  const inst = await lockInstance(conn, id);
  const t = await typeOf(conn, inst.workflow_code);
  if (inst.status !== (await nm('APPROVAL_STATUS', 'PENDING'))) throw new AppError(400, `This request is ${inst.status}`);
  if (!user.isAdmin && Number(inst.current_assignee_user_id) !== user.id) throw new AppError(403, 'This request is not waiting for you');
  if (action !== 'APPROVE' && !remarks?.trim()) throw new AppError(400, 'Give a reason');
  const steps = await stepsOf(conn, inst.workflow_code);
  const idx = steps.findIndex((s) => s.stage_code === inst.current_stage);
  const step = steps[idx];
  const by = { id: user.id, name: user.name };
  const stepHook = stepHooks[inst.workflow_code];
  if (stepHook) await stepHook(conn, inst, action, step, remarks, user);

  if (action === 'APPROVE') {
    await history(conn, inst, step, 'APPROVE', by, remarks);
    const next = steps[idx + 1];
    if (next) {
      await setRecordStatus(conn, t, inst.object_id, step.status_on_approve);
      const approver = await moveTo(conn, inst, t, next, by);
      return { status: await nm('APPROVAL_STATUS', 'PENDING'), next_step: next.stage_name, approver_user_id: approver };
    }
    await finish(conn, inst, t, 'APPROVED', step.status_on_approve || t.approved_status, user);
    return { status: await nm('APPROVAL_STATUS', 'APPROVED') };
  }
  if (action === 'REJECT') {
    await history(conn, inst, step, 'REJECT', by, remarks);
    await finish(conn, inst, t, 'REJECTED', step.status_on_reject || t.rejected_status, user, remarks);
    return { status: await nm('APPROVAL_STATUS', 'REJECTED') };
  }
  // SEND_BACK: to the previous step, or to the person who raised it
  await history(conn, inst, step, 'SEND_BACK', by, remarks);
  const prev = steps[idx - 1];
  if (prev) {
    const approver = await moveTo(conn, inst, t, prev, by);
    return { status: await nm('APPROVAL_STATUS', 'PENDING'), next_step: prev.stage_name, approver_user_id: approver };
  }
  await conn.query('UPDATE workflow_instances SET status=?, current_assignee_user_id=NULL, due_at=NULL WHERE id=?', [await nm('APPROVAL_STATUS', 'SENT_BACK'), id]);
  await setRecordStatus(conn, t, inst.object_id, t.sent_back_status);
  await notify(conn, inst.initiated_by, `Sent back: ${t.name}`, `${inst.record_label}: ${remarks}`, 'workflow_instances', id);
  return { status: await nm('APPROVAL_STATUS', 'SENT_BACK') };
}

async function finish(conn: PoolConnection, inst: any, t: any, outcome: Outcome, recordStatus: string | null, user: AuthUser, remarks?: string) {
  await conn.query(
    'UPDATE workflow_instances SET status=?, current_assignee_user_id=NULL, due_at=NULL, completed_at=NOW() WHERE id=?',
    [await nm('APPROVAL_STATUS', outcome), inst.id]
  );
  await setRecordStatus(conn, t, inst.object_id, recordStatus);
  const msg = outcome === 'APPROVED' ? `${inst.record_label} is approved.` : `${inst.record_label} was rejected: ${remarks}. ${t.on_reject || ''}`;
  await messageFor(conn, inst, t, outcome, [inst.initiated_by], { remarks: remarks || '', approver: user.name });
  if (outcome === 'APPROVED' && inst.sch_user_id && Number(inst.sch_user_id) !== Number(inst.initiated_by)) {
    await notify(conn, inst.sch_user_id, `Approved: ${t.name}`, msg, 'workflow_instances', inst.id);
  }
  const hook = hooks[inst.workflow_code];
  if (hook) await hook(conn, { ...inst, status: outcome }, outcome, who(user), user);
}

/**
 * End a pending request without payment (e.g. SCH accepts the work but the claim is Non Payable).
 * Only the person it is waiting with (or admin). Cannot be resubmitted.
 */
export async function closeRequest(conn: PoolConnection, id: number, recordStatus: string, remarks: string, user: AuthUser) {
  const inst = await lockInstance(conn, id);
  const t = await typeOf(conn, inst.workflow_code);
  if (inst.status !== (await nm('APPROVAL_STATUS', 'PENDING'))) throw new AppError(400, `This request is ${inst.status}`);
  if (!user.isAdmin && Number(inst.current_assignee_user_id) !== user.id) throw new AppError(403, 'This request is not waiting for you');
  if (!remarks?.trim()) throw new AppError(400, 'Give a reason');
  const step = (await stepsOf(conn, inst.workflow_code)).find((s) => s.stage_code === inst.current_stage);
  await history(conn, inst, step, 'CLOSE', { id: user.id, name: user.name }, remarks);
  await conn.query('UPDATE workflow_instances SET status=?, current_assignee_user_id=NULL, due_at=NULL, completed_at=NOW() WHERE id=?', [
    await nm('APPROVAL_STATUS', 'CLOSED'),
    id,
  ]);
  await setRecordStatus(conn, t, inst.object_id, recordStatus);
  await notify(conn, inst.initiated_by, `Closed: ${t.name}`, `${inst.record_label}: ${recordStatus} – ${remarks}`, 'workflow_instances', id);
}

/** Latest request of a rule on a record */
export async function latestFor(conn: Db, code: string, objectId: number) {
  return one('SELECT * FROM workflow_instances WHERE workflow_code=? AND object_id=? ORDER BY id DESC LIMIT 1', [code, objectId], conn);
}

/** Step 5.5 – the person who raised it resubmits after a rejection or send-back (starts again at step 1) */
export async function resubmit(conn: PoolConnection, id: number, remarks: string, user: AuthUser) {
  const inst = await lockInstance(conn, id);
  const t = await typeOf(conn, inst.workflow_code);
  const allowed = [await nm('APPROVAL_STATUS', 'REJECTED'), await nm('APPROVAL_STATUS', 'SENT_BACK')];
  if (!allowed.includes(inst.status)) throw new AppError(400, `A ${inst.status} request cannot be resubmitted`);
  if (!user.isAdmin && Number(inst.initiated_by) !== user.id) throw new AppError(403, 'Only the person who raised it can resubmit');
  const later = await one('SELECT id FROM workflow_instances WHERE workflow_code=? AND object_id=? AND id>?', [inst.workflow_code, inst.object_id, id], conn);
  if (later) throw new AppError(400, 'A newer request exists for this record');
  const steps = await stepsOf(conn, inst.workflow_code);
  await conn.query('UPDATE workflow_instances SET round_no=round_no+1, completed_at=NULL, remarks=? WHERE id=?', [remarks || null, id]);
  const fresh = await one('SELECT * FROM workflow_instances WHERE id=?', [id], conn);
  await setRecordStatus(conn, t, inst.object_id, t.submitted_status);
  const approver = await moveTo(conn, fresh, t, steps[0], { id: user.id, name: user.name });
  await history(conn, fresh, steps[0], 'RESUBMIT', { id: user.id, name: user.name }, remarks, approver);
  return { status: await nm('APPROVAL_STATUS', 'PENDING'), round: fresh.round_no, approver_user_id: approver };
}

// ---------------------------------------------------------------- lists

const INST_SQL = `
  SELECT i.*, t.name AS rule_name, t.module_key,
         TRIM(CONCAT_WS(' ', ui.first_name, ui.last_name)) AS raised_by,
         TRIM(CONCAT_WS(' ', ua.first_name, ua.last_name)) AS waiting_with,
         (i.due_at IS NOT NULL AND i.due_at < NOW()) AS overdue
    FROM workflow_instances i
    JOIN workflow_types t ON t.code = i.workflow_code
    LEFT JOIN users ui ON ui.id = i.initiated_by
    LEFT JOIN users ua ON ua.id = i.current_assignee_user_id`;

/** Step 5.3 – My Approvals */
export async function myApprovals(user: AuthUser) {
  const [rows] = await masterDb.query(`${INST_SQL} WHERE i.current_assignee_user_id=? AND i.status=? ORDER BY i.due_at, i.id`, [
    user.id,
    await nm('APPROVAL_STATUS', 'PENDING'),
  ]);
  return rows;
}

export async function myRequests(user: AuthUser) {
  const [rows] = await masterDb.query(`${INST_SQL} WHERE i.initiated_by=? ORDER BY i.id DESC LIMIT 200`, [user.id]);
  return rows;
}

export async function allRequests(filter: { status?: string; code?: string }) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (filter.status) { where.push('i.status=?'); args.push(filter.status); }
  if (filter.code) { where.push('i.workflow_code=?'); args.push(filter.code); }
  const [rows] = await masterDb.query(`${INST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.id DESC LIMIT 300`, args);
  return rows;
}

/** Step 5.6 – timeline of a record (all its requests) */
export async function timeline(objectType: string, objectId: number) {
  const [rows] = await masterDb.query(
    `SELECT h.*, i.workflow_code, t.name AS rule_name FROM approval_history h
       LEFT JOIN workflow_instances i ON i.id = h.instance_id LEFT JOIN workflow_types t ON t.code = i.workflow_code
      WHERE h.object_type=? AND h.object_id=? ORDER BY h.id`,
    [objectType, objectId]
  );
  return rows;
}

export async function getRequest(id: number) {
  const inst = await one(`${INST_SQL} WHERE i.id=?`, [id]);
  if (!inst) throw new AppError(404, 'Request not found');
  const [steps] = await masterDb.query(
    `SELECT d.sequence_no, d.stage_code, d.stage_name, d.approver_kind, p.name AS profile_name, d.status_on_approve, d.status_on_reject
       FROM workflow_definitions d LEFT JOIN user_profiles p ON p.id = d.approver_profile_id
      WHERE d.workflow_code=? AND d.is_active=1 ORDER BY d.sequence_no`,
    [inst.workflow_code]
  );
  const [hist] = await masterDb.query('SELECT * FROM approval_history WHERE instance_id=? ORDER BY id', [id]);
  return { ...inst, steps, history: hist };
}

export async function rules() {
  const [types]: any = await masterDb.query('SELECT * FROM workflow_types ORDER BY id');
  const [steps]: any = await masterDb.query(
    `SELECT d.*, p.name AS profile_name, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS user_name
       FROM workflow_definitions d LEFT JOIN user_profiles p ON p.id = d.approver_profile_id LEFT JOIN users u ON u.id = d.approver_user_id
      ORDER BY d.workflow_code, d.sequence_no`
  );
  return types.map((t: any) => ({ ...t, steps: steps.filter((s: any) => s.workflow_code === t.code) }));
}

// ---------------------------------------------------------------- step 5.7 – reminders

/** Sends a reminder for each overdue request (at most once per reminder period) */
export async function sendReminders(): Promise<number> {
  const [rows]: any = await masterDb.query(
    `SELECT i.*, t.name AS rule_name, t.reminder_hours FROM workflow_instances i JOIN workflow_types t ON t.code = i.workflow_code
      WHERE i.status=? AND i.due_at < NOW()
        AND (i.last_reminder_at IS NULL OR i.last_reminder_at < DATE_SUB(NOW(), INTERVAL t.reminder_hours HOUR))`,
    [await nm('APPROVAL_STATUS', 'PENDING')]
  );
  for (const i of rows) {
    await notify(masterDb, i.current_assignee_user_id, `Reminder: ${i.rule_name}`, `${i.record_label} has been waiting for your approval since ${i.assigned_at}.`, 'workflow_instances', i.id);
    if (i.reminders_sent >= 1) {
      // second reminder onwards: also tell the SCH / raiser so it can be followed up
      await notify(masterDb, i.initiated_by, `Still pending: ${i.rule_name}`, `${i.record_label} is still waiting (${i.current_stage}).`, 'workflow_instances', i.id);
    }
    await masterDb.query('UPDATE workflow_instances SET last_reminder_at=NOW(), reminders_sent=reminders_sent+1 WHERE id=?', [i.id]);
    await history(masterDb, i, { stage_code: i.current_stage, stage_name: i.current_stage }, 'REMINDER', { id: null, name: 'System' }, null, i.current_assignee_user_id);
  }
  return rows.length;
}

// ---------------------------------------------------------------- transactions

export async function inTx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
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

export async function audit(action: string, id: number, user: AuthUser, data: unknown) {
  await recordAudit(action, 'workflow_instances', id, who(user), null, data);
}
