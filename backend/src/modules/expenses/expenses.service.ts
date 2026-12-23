import fs from 'fs';
import path from 'path';
import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { localToday } from '../../shared/utils/date';
import { lovLabel } from '../lov/lov.service';
import * as approvals from '../approvals/approvals.service';
import { UPLOAD_DIR } from '../field-service/field-service.service';
import { one, nm, who } from '../inventory/stock.service';

/**
 * Phase 11 – Expense Management
 * 11.1 purpose / type: Case (Tour, Other than tour), Official (Mobile, Courier, Others), Training
 * 11.2 form: name, document date, purpose, type, travel date & time (Case), visits (more than one), remarks
 * 11.3 detail lines: tour fare, lodging, boarding, local conveyance, other (mobile / courier for Official)
 * 11.4 attachments (Notes & Attachments) – required for Official and Training
 * 11.5 policy check from the grade (TA/DA sheet) and city class A/B/C; over-limit lines are flagged for the approvers
 * 11.6 GL code per line (default by head; claimant may pick; Finance may change at its step)
 * 11.7 approval path by the claimant's profile (rules from Phase 5)
 * 11.8 approved / rejected history
 */

type Db = PoolConnection | typeof masterDb;
const inTx = approvals.inTx;

/** 11.7 – which approval rule applies, from the Expense Management doc */
const RULE_BY_PROFILE: Record<string, string> = {
  Engineer: 'EXPENSE_ENGINEER',
  'Service Centre Head (SCH)': 'EXPENSE_SCH',
  'Zonal Head / RSH': 'EXPENSE_CORE',
  Commercial: 'EXPENSE_CORE',
  'Main Store (Inventory)': 'EXPENSE_CORE',
  'Repair Centre (NRC)': 'EXPENSE_CORE',
  'Call Centre': 'EXPENSE_CC',
  'Call Centre Head': 'EXPENSE_CC',
};
/** default GL account per head (NEW CRM GL CODE.xlsx) */
const GL_BY_HEAD: Record<string, string> = {
  TOUR_FARE: '800205', LODGING: '800209', BOARDING: '800209', LOCAL_CONVEYANCE: '800211', MOBILE: '800202', COURIER: '800201', OTHER: '800230',
};
const ATTACH_TYPES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

const seesAll = (u: AuthUser) => u.isAdmin || ['Finance', 'HOD'].includes(String(u.profileName)) || !!u.objects['expense_management']?.viewAll;
const isFinance = (u: AuthUser) => u.isAdmin || u.profileName === 'Finance';

async function status(code: string) { return nm('EXPENSE_STATUS', code); }

async function lockExpense(conn: Db, id: number) {
  const e = await one('SELECT * FROM expenses WHERE id=? FOR UPDATE', [id], conn);
  if (!e) throw new AppError(404, 'Expense not found');
  return e;
}

/** Draft / sent back / rejected expenses can be changed by their owner */
async function mustEditOwn(conn: Db, e: any, user: AuthUser) {
  if (Number(e.claimant_user_id) !== user.id && !user.isAdmin) throw new AppError(403, 'Only the person who claims can change this expense');
  if (![await status('DRAFT'), await status('REJECTED')].includes(e.status)) throw new AppError(400, `This expense is ${e.status} and cannot be changed`);
}

/** Can this user see the expense? owner, anyone in its approval chain, Finance / HOD / admin */
async function mustSee(conn: Db, e: any, user: AuthUser) {
  if (seesAll(user) || Number(e.claimant_user_id) === user.id || Number(e.created_by_user_id) === user.id) return;
  const inChain = await one(
    `SELECT 1 FROM workflow_instances i LEFT JOIN approval_history h ON h.instance_id = i.id
      WHERE i.object_type='expenses' AND i.object_id=? AND (i.current_assignee_user_id=? OR h.actor_user_id=? OR h.assigned_to=?) LIMIT 1`, [e.id, user.id, user.id, user.id], conn);
  if (inChain) return;
  throw new AppError(403, 'Not allowed to see this expense');
}

// ---------------------------------------------------------------- options

export async function options(user: AuthUser) {
  const me = await one(
    `SELECT u.id, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name, u.user_id, u.employee_code, g.id AS grade_id, g.name AS grade_name, g.at_actual,
            g.lodging_class_a, g.lodging_class_b, g.lodging_class_c, g.self_lodging_class_a, g.self_lodging_class_b, g.self_lodging_class_c,
            g.boarding_class_a, g.boarding_class_b, g.boarding_class_c, g.two_wheeler_per_km, g.four_wheeler_per_km, g.travel_entitlement
       FROM users u LEFT JOIN grades g ON g.id = u.grade_id WHERE u.id=?`, [user.id]);
  const [gl] = await masterDb.query("SELECT id, gl_account, description, usage_type FROM gl_codes WHERE is_active=1 AND usage_type LIKE 'Expense%' ORDER BY gl_account, id");
  return { me, rule: RULE_BY_PROFILE[String(user.profileName)] || null, gl, isFinance: isFinance(user), seesAll: seesAll(user) };
}

// ---------------------------------------------------------------- 11.2 header

async function checkHeader(b: any) {
  const purpose = String(b?.purpose_code || '').toUpperCase();
  if (!(await lovLabel('EXPENSE_PURPOSE', purpose, ''))) throw new AppError(400, 'Choose the expense purpose (Case, Official or Training)');
  const type = String(b?.type_code || '').toUpperCase();
  const t = await one("SELECT display_value, parent_code FROM reference_values WHERE domain_code='EXPENSE_TYPE' AND value_code=? AND is_active=1", [type]);
  if (!t || t.parent_code !== purpose) throw new AppError(400, 'Choose an expense type of this purpose');
  const docDate = String(b?.document_date || localToday());
  if (docDate > localToday()) throw new AppError(400, 'Document date cannot be in the future');
  if (b.travel_start_at && b.travel_end_at && String(b.travel_end_at) < String(b.travel_start_at)) throw new AppError(400, 'Travel end is before travel start');
  if (b.travel_start_at && String(b.travel_start_at).slice(0, 10) > localToday()) throw new AppError(400, 'Travel date cannot be in the future');
  return { purpose, type, typeName: t.display_value, purposeName: await lovLabel('EXPENSE_PURPOSE', purpose, purpose), docDate };
}

export async function create(b: any, user: AuthUser) {
  const rule = RULE_BY_PROFILE[String(user.profileName)];
  if (!rule) throw new AppError(400, 'Your profile has no expense approval path. Ask the admin.');
  const h = await checkHeader(b);
  return inTx(async (conn) => {
    const me = await one('SELECT u.employee_code, u.grade_id, u.circle_id, u.zone_id, TRIM(CONCAT_WS(\' \', u.first_name, u.last_name)) AS name FROM users u WHERE u.id=?', [user.id], conn);
    const no = generateSerial('EXP');
    const [r]: any = await conn.query(
      `INSERT INTO expenses (expense_number, claim_number, claimant_user_id, created_by_user_id, employee_name, employee_code, expense_purpose, purpose_code,
         expense_type, type_code, expense_category, document_date, expense_date, travel_start_at, travel_end_at, purpose, remarks, grade_id, circle_id, zone_id,
         workflow_code, claimed_amount, total_expense, amount_to_disburse, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,?)`,
      [no, no, user.id, user.id, me?.name || user.name, me?.employee_code || user.userId, h.purposeName, h.purpose, h.typeName, h.type, h.purposeName, h.docDate,
       h.docDate, b.travel_start_at || null, b.travel_end_at || null, b.purpose || null, b.remarks || null, me?.grade_id || null, me?.circle_id || null,
       me?.zone_id || null, rule, await status('DRAFT')]);
    await recordAudit('EXPENSE_CREATED', 'expenses', r.insertId, who(user), null, { purpose: h.purpose, type: h.type });
    return { id: r.insertId, expense_number: no };
  });
}

export async function update(id: number, b: any, user: AuthUser) {
  const h = await checkHeader(b);
  return inTx(async (conn) => {
    const e = await lockExpense(conn, id);
    await mustEditOwn(conn, e, user);
    await conn.query(
      `UPDATE expenses SET expense_purpose=?, purpose_code=?, expense_type=?, type_code=?, expense_category=?, document_date=?, expense_date=?, travel_start_at=?,
              travel_end_at=?, purpose=?, remarks=? WHERE id=?`,
      [h.purposeName, h.purpose, h.typeName, h.type, h.purposeName, h.docDate, h.docDate, b.travel_start_at || null, b.travel_end_at || null, b.purpose || null,
       b.remarks || null, id]);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- 11.2 visits

export async function saveVisit(id: number, b: any, user: AuthUser) {
  return inTx(async (conn) => {
    const e = await lockExpense(conn, id);
    await mustEditOwn(conn, e, user);
    if (b.remove) {
      await conn.query('DELETE FROM expense_visits WHERE id=? AND expense_id=?', [b.remove, id]);
      return { ok: true };
    }
    if (!String(b?.purpose || '').trim()) throw new AppError(400, 'Write the purpose of the visit');
    if (b.visit_date && b.visit_date > localToday()) throw new AppError(400, 'Visit date cannot be in the future');
    let caseId: number | null = null;
    if (b.case_number) {
      const k = await one('SELECT id FROM cases WHERE case_number=?', [String(b.case_number).trim()], conn);
      if (!k) throw new AppError(400, `Case ${b.case_number} not found`);
      caseId = k.id;
    }
    const [r]: any = await conn.query('INSERT INTO expense_visits (expense_id, case_id, visit_date, place, purpose) VALUES (?,?,?,?,?)',
      [id, caseId, b.visit_date || null, b.place || null, b.purpose]);
    if (caseId && !e.case_id) await conn.query('UPDATE expenses SET case_id=? WHERE id=?', [caseId, id]);
    return { id: r.insertId };
  });
}

// ---------------------------------------------------------------- 11.3 / 11.5 lines with the policy check

/** Work out the policy limit of one line from the grade. Returns null limit when "at actual". */
async function policyFor(conn: Db, grade: any, l: any): Promise<{ limit: number | null; note: string | null }> {
  if (!grade) return { limit: null, note: 'Grade not set – limits not checked' };
  if (Number(grade.at_actual)) return { limit: null, note: null };
  const cls = String(l.city_class || '').toLowerCase();
  const n = (v: any) => (v == null ? null : Number(v));
  const per = (field: string) => n(grade[`${field}_class_${cls}`]);
  switch (l.head_code) {
    case 'LODGING': {
      if (!['a', 'b', 'c'].includes(cls)) throw new AppError(400, 'Choose the city class (A, B or C) for lodging');
      const nights = Number(l.nights || 0);
      if (!(nights >= 1)) throw new AppError(400, 'Enter the number of nights');
      const rate = per(Number(l.self_arranged) ? 'self_lodging' : 'lodging');
      return { limit: rate == null ? null : rate * nights, note: `${nights} night(s) × ₹${rate} (${Number(l.self_arranged) ? 'self-arranged, ' : ''}${cls.toUpperCase()} class)` };
    }
    case 'BOARDING': {
      if (!['a', 'b', 'c'].includes(cls)) throw new AppError(400, 'Choose the city class (A, B or C) for boarding');
      const days = Number(l.days || 0);
      if (!(days >= 1)) throw new AppError(400, 'Enter the number of days');
      const rate = per('boarding');
      return { limit: rate == null ? null : rate * days, note: `${days} day(s) × ₹${rate} (${cls.toUpperCase()} class)` };
    }
    case 'TOUR_FARE':
    case 'LOCAL_CONVEYANCE': {
      const mode = String(l.travel_mode || '');
      if (!mode) throw new AppError(400, 'Choose the mode of travel');
      if (mode === 'OWN_TWO_WHEELER' || mode === 'OWN_CAR') {
        const km = Number(l.km || 0);
        if (!(km > 0)) throw new AppError(400, 'Enter the kilometres travelled');
        const rate = n(mode === 'OWN_CAR' ? grade.four_wheeler_per_km : grade.two_wheeler_per_km);
        if (rate == null) return { limit: 0, note: `${await lovLabel('TRAVEL_MODE', mode, mode)} is not allowed for grade ${grade.name}` };
        return { limit: Math.round(km * rate * 100) / 100, note: `${km} km × ₹${rate}` };
      }
      if (mode === 'AIR' && !['M1-M2', 'MD & CXO'].includes(grade.name)) return { limit: null, note: `Air for ${grade.name} needs prior approval of the CS head` };
      return { limit: null, note: null };
    }
    default:
      return { limit: null, note: null };
  }
}

export async function saveLine(id: number, b: any, user: AuthUser) {
  return inTx(async (conn) => {
    const e = await lockExpense(conn, id);
    await mustEditOwn(conn, e, user);
    if (b.remove) {
      await conn.query('DELETE FROM expense_lines WHERE id=? AND expense_id=?', [b.remove, id]);
      await totals(conn, id);
      return { ok: true };
    }
    const head = String(b?.head_code || '').toUpperCase();
    if (!(await lovLabel('EXPENSE_HEAD', head, ''))) throw new AppError(400, 'Choose the expense head');
    const allowed: Record<string, string[]> = {
      CASE: ['TOUR_FARE', 'LODGING', 'BOARDING', 'LOCAL_CONVEYANCE', 'OTHER'],
      OFFICIAL: ['MOBILE', 'COURIER', 'OTHER', 'LOCAL_CONVEYANCE'],
      TRAINING: ['TOUR_FARE', 'LODGING', 'BOARDING', 'LOCAL_CONVEYANCE', 'OTHER'],
    };
    if (!allowed[e.purpose_code]?.includes(head)) throw new AppError(400, `${await lovLabel('EXPENSE_HEAD', head, head)} is not used for a ${e.expense_purpose} expense`);
    const amount = Number(b.amount);
    if (!(amount > 0)) throw new AppError(400, 'Enter the amount');
    const date = String(b.expense_date || e.document_date || localToday()).slice(0, 10);
    if (date > localToday()) throw new AppError(400, 'Expense date cannot be in the future');
    if (b.travel_mode && !(await lovLabel('TRAVEL_MODE', b.travel_mode, ''))) throw new AppError(400, 'Unknown mode of travel');
    if (b.city_class && !(await lovLabel('CITY_CLASS', String(b.city_class).toUpperCase(), ''))) throw new AppError(400, 'City class must be A, B or C');
    const grade = e.grade_id ? await one('SELECT * FROM grades WHERE id=?', [e.grade_id], conn) : null;
    const line = { ...b, head_code: head, city_class: b.city_class ? String(b.city_class).toUpperCase() : null };
    const p = await policyFor(conn, grade, line);
    const over = p.limit != null && amount > p.limit ? 1 : 0;
    let glId = b.gl_code_id ? Number(b.gl_code_id) : null;
    if (glId && !(await one("SELECT id FROM gl_codes WHERE id=? AND is_active=1", [glId], conn))) throw new AppError(400, 'Unknown GL code');
    if (!glId) glId = (await one('SELECT id FROM gl_codes WHERE gl_account=? AND is_active=1 ORDER BY id LIMIT 1', [GL_BY_HEAD[head]], conn))?.id || null;
    const note = over ? `Over the limit of ₹${p.limit} – ${p.note}` : p.note;
    await conn.query(
      `INSERT INTO expense_lines (expense_id, expense_date, expense_head, head_code, description, amount, from_place, to_place, travel_mode, km, nights, days,
         city_name, city_class, self_arranged, limit_amount, over_limit, policy_note, gl_code_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, date, await lovLabel('EXPENSE_HEAD', head, head), head, b.description || null, amount, b.from_place || null, b.to_place || null, b.travel_mode || null,
       b.km || null, b.nights || null, b.days || null, b.city_name || null, line.city_class, b.self_arranged ? 1 : 0, p.limit, over, note, glId]);
    await totals(conn, id);
    return { ok: true, over_limit: !!over, limit: p.limit, note };
  });
}

async function totals(conn: Db, id: number) {
  const t = await one('SELECT COALESCE(SUM(amount),0) AS total, MAX(over_limit) AS any_over FROM expense_lines WHERE expense_id=?', [id], conn);
  const [notes]: any = await conn.query('SELECT expense_head, policy_note FROM expense_lines WHERE expense_id=? AND (over_limit=1 OR policy_note LIKE ?)', [id, '%not %']);
  await conn.query('UPDATE expenses SET total_expense=?, claimed_amount=?, amount_to_disburse=?, policy_flag=?, policy_notes=? WHERE id=?',
    [t.total, t.total, t.total, notes.length ? 1 : 0, notes.map((n: any) => `${n.expense_head}: ${n.policy_note}`).join('\n') || null, id]);
}

// ---------------------------------------------------------------- 11.4 attachments

export async function attach(id: number, file: Buffer, mime: string, fileName: string, user: AuthUser) {
  const ext = ATTACH_TYPES[mime];
  if (!ext) throw new AppError(400, 'Upload a photo (JPG, PNG, WEBP) or a PDF');
  if (!file?.length) throw new AppError(400, 'The file is empty');
  return inTx(async (conn) => {
    const e = await lockExpense(conn, id);
    await mustEditOwn(conn, e, user);
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const stored = `exp-${id}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, stored), file);
    const [r]: any = await conn.query(
      'INSERT INTO document_attachments (object_type, object_id, file_name, storage_path, mime_type, uploaded_by) VALUES (?,?,?,?,?,?)',
      ['expenses', id, String(fileName || stored).slice(0, 250), stored, mime, user.id]);
    return { id: r.insertId };
  });
}

export async function attachmentFile(attId: number, user: AuthUser) {
  const att = await one('SELECT * FROM document_attachments WHERE id=? AND object_type=?', [attId, 'expenses']);
  if (!att) throw new AppError(404, 'File not found');
  const e = await one('SELECT * FROM expenses WHERE id=?', [att.object_id]);
  await mustSee(masterDb, e, user);
  const full = path.join(UPLOAD_DIR, path.basename(att.storage_path));
  if (!fs.existsSync(full)) throw new AppError(404, 'File not found');
  return { full, mime: att.mime_type, name: att.file_name };
}

// ---------------------------------------------------------------- submit (11.7)

export async function submit(id: number, b: any, user: AuthUser) {
  return inTx(async (conn) => {
    const e = await lockExpense(conn, id);
    await mustEditOwn(conn, e, user);
    const [lines]: any = await conn.query('SELECT * FROM expense_lines WHERE expense_id=?', [id]);
    if (!lines.length) throw new AppError(400, 'Add at least one expense line');
    if (!e.grade_id) throw new AppError(400, 'Your grade is not set, so the policy limits cannot be checked. Ask the admin to set your grade.');
    if (e.purpose_code === 'CASE') {
      const v = await one('SELECT COUNT(*) AS n, SUM(case_id IS NOT NULL) AS cases FROM expense_visits WHERE expense_id=?', [id], conn);
      if (!Number(v.n)) throw new AppError(400, 'Add the purpose of visit (at least one visit)');
      if (!Number(v.cases)) throw new AppError(400, 'A case expense needs at least one visit with its case number');
      if (e.type_code === 'TOUR' && !e.travel_start_at) throw new AppError(400, 'Enter the date and time of travel');
    }
    if (['OFFICIAL', 'TRAINING'].includes(e.purpose_code)) {
      const a = await one("SELECT COUNT(*) AS n FROM document_attachments WHERE object_type='expenses' AND object_id=?", [id], conn);
      if (!Number(a.n)) throw new AppError(400, 'Attach the bills / documents for an Official or Training expense');
    }
    if (Number(e.policy_flag) && !String(b?.justification || '').trim()) {
      throw new AppError(400, 'Some lines are over the policy limit. Write a justification for the approvers.');
    }
    if (b?.justification) await conn.query('UPDATE expenses SET remarks=CONCAT_WS(\'\\n\', remarks, ?) WHERE id=?', [`Justification: ${b.justification}`, id]);
    await conn.query('UPDATE expenses SET submitted_at=NOW() WHERE id=?', [id]);
    const last = await approvals.latestFor(conn, e.workflow_code, id);
    const reopen = last && [await nm('APPROVAL_STATUS', 'REJECTED'), await nm('APPROVAL_STATUS', 'SENT_BACK')].includes(last.status);
    if (reopen) await approvals.resubmit(conn, last.id, b?.justification || 'Corrected and resubmitted', user);
    else await approvals.start(conn, e.workflow_code, id, user, `${e.expense_purpose} – ${e.expense_type}, ₹${e.total_expense}${Number(e.policy_flag) ? ' (over policy limit)' : ''}`);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- 11.6 Finance changes GL code / amount at its step

export async function financeAdjust(id: number, b: any, user: AuthUser) {
  if (!isFinance(user)) throw new AppError(403, 'Only Finance can change the GL code or amount to pay');
  return inTx(async (conn) => {
    const e = await lockExpense(conn, id);
    const inst = await approvals.latestFor(conn, e.workflow_code || '', id);
    const atFinance = inst && inst.status === (await nm('APPROVAL_STATUS', 'PENDING')) && inst.current_stage === 'FINANCE';
    const approvedNotPosted = e.status === (await status('APPROVED_BY_FINANCE')) && !e.sap_posted_at;
    if (!atFinance && !approvedNotPosted) throw new AppError(400, 'Finance can change this only at its approval step or before posting in SAP');
    for (const l of Array.isArray(b?.lines) ? b.lines : []) {
      if (!l?.id || !l.gl_code_id) continue;
      if (!(await one('SELECT id FROM gl_codes WHERE id=? AND is_active=1', [l.gl_code_id], conn))) throw new AppError(400, 'Unknown GL code');
      await conn.query('UPDATE expense_lines SET gl_code_id=? WHERE id=? AND expense_id=?', [l.gl_code_id, l.id, id]);
    }
    if (b?.amount_to_disburse != null && b.amount_to_disburse !== '') {
      const amt = Number(b.amount_to_disburse);
      if (!(amt >= 0) || amt > Number(e.total_expense)) throw new AppError(400, 'Amount to pay must be between 0 and the claimed total');
      if (amt < Number(e.total_expense) && !String(b?.remarks || '').trim()) throw new AppError(400, 'Give the reason for paying less than claimed');
      await conn.query('UPDATE expenses SET amount_to_disburse=?, approved_amount=?, finance_remarks=? WHERE id=?', [amt, amt, b.remarks || null, id]);
    }
    await recordAudit('EXPENSE_FINANCE_ADJUST', 'expenses', id, who(user), null, b);
    return { ok: true };
  });
}

approvals.onFinish('EXPENSE_SCH', async (conn, inst, outcome) => { if (outcome === 'APPROVED') await conn.query('UPDATE expenses SET approved_amount=COALESCE(approved_amount, amount_to_disburse) WHERE id=?', [inst.object_id]); });
approvals.onFinish('EXPENSE_CORE', async (conn, inst, outcome) => { if (outcome === 'APPROVED') await conn.query('UPDATE expenses SET approved_amount=COALESCE(approved_amount, amount_to_disburse) WHERE id=?', [inst.object_id]); });
approvals.onFinish('EXPENSE_CC', async (conn, inst, outcome) => { if (outcome === 'APPROVED') await conn.query('UPDATE expenses SET approved_amount=COALESCE(approved_amount, amount_to_disburse) WHERE id=?', [inst.object_id]); });

// ---------------------------------------------------------------- lists and detail (11.8)

const LIST_SQL = `SELECT e.id, e.expense_number, e.employee_name, e.expense_purpose, e.expense_type, e.document_date, e.total_expense, e.amount_to_disburse,
       e.status, e.policy_flag, e.submitted_at, e.sap_document_no, c.circle_name,
       (SELECT TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) FROM workflow_instances i JOIN users u ON u.id = i.current_assignee_user_id
         WHERE i.object_type='expenses' AND i.object_id=e.id AND i.status='Pending' ORDER BY i.id DESC LIMIT 1) AS waiting_with
  FROM expenses e LEFT JOIN circles c ON c.id = e.circle_id`;

export async function list(user: AuthUser, box: string) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (box === 'all' || box === 'approved' || box === 'rejected') {
    if (!seesAll(user)) { where.push('e.claimant_user_id=?'); args.push(user.id); }
  } else { where.push('e.claimant_user_id=?'); args.push(user.id); }
  if (box === 'approved') { where.push('e.status IN (?)'); args.push([await status('APPROVED_BY_FINANCE'), await status('POSTED_IN_SAP')]); }
  if (box === 'rejected') { where.push('e.status LIKE ?'); args.push('Rejected%'); }
  if (box === 'draft') { where.push('e.status=?'); args.push(await status('DRAFT')); }
  const [rows] = await masterDb.query(`${LIST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.id DESC LIMIT 500`, args);
  return rows;
}

export async function get(id: number, user: AuthUser) {
  const e: any = await one(`${LIST_SQL} WHERE e.id=?`, [id]);
  if (!e) throw new AppError(404, 'Expense not found');
  const full = await one('SELECT * FROM expenses WHERE id=?', [id]);
  await mustSee(masterDb, full, user);
  const [lines] = await masterDb.query(
    `SELECT l.*, g.gl_account, g.description AS gl_description FROM expense_lines l LEFT JOIN gl_codes g ON g.id = l.gl_code_id WHERE l.expense_id=? ORDER BY l.id`, [id]);
  const [visits] = await masterDb.query(
    `SELECT v.*, k.case_number FROM expense_visits v LEFT JOIN cases k ON k.id = v.case_id WHERE v.expense_id=? ORDER BY v.id`, [id]);
  const [files] = await masterDb.query("SELECT id, file_name, mime_type, uploaded_at FROM document_attachments WHERE object_type='expenses' AND object_id=? ORDER BY id", [id]);
  const grade = full.grade_id ? await one('SELECT name, travel_entitlement FROM grades WHERE id=?', [full.grade_id]) : null;
  const timeline = full.workflow_code ? await approvals.timeline('expenses', id) : [];
  const inst = full.workflow_code ? await approvals.latestFor(masterDb, full.workflow_code, id) : null;
  return {
    ...full, waiting_with: e.waiting_with, circle_name: e.circle_name, lines, visits, files, grade, timeline,
    approval: inst ? { id: inst.id, status: inst.status, current_stage: inst.current_stage } : null,
    can_edit: [await status('DRAFT'), await status('REJECTED')].includes(full.status) && (Number(full.claimant_user_id) === user.id || user.isAdmin),
    can_finance: isFinance(user),
  };
}
