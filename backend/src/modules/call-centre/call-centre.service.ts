import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { assetsService } from '../assets/assets.service';
import { lov, lovLabel } from '../lov/lov.service';
import { addCaseHistory, notify } from '../cases/case-events';
import { createVisitForCase } from '../field-service/field-service.service';
import { localToday } from '../../shared/utils/date';
import * as messages from '../messages/messages.service';
import { mustBeLive } from '../golive/golive.service';

/**
 * Phase 3 – Case opening by the Call Centre.
 * Follows "DCT - Process Flow-Case Flow.pdf" step by step.
 */

export const CASE_TYPES = {
  INSTALLATION: 'Installation & Commissioning',
  AUDIT_AT: 'Audit / Acceptance Testing (AT)',
  PM: 'Preventive Maintenance',
  FAULT_DURING_PM: 'Fault During PM',
  CM: 'Corrective Maintenance',
  PAID_REPAIR: 'Paid Repair',
  JOB_WARRANTY: 'Job Warranty',
  SYSTEM_UPGRADE: 'System Upgrade',
  EXCEPTIONAL: 'Exceptional',
} as const;
export type CaseTypeCode = keyof typeof CASE_TYPES;

/** Types the call centre can log directly (the "Direct Case Logging" box). FAULT = customer complaint. */
export const CALL_TYPES = ['FAULT', 'INSTALLATION', 'AUDIT_AT', 'PM', 'FAULT_DURING_PM', 'JOB_WARRANTY', 'SYSTEM_UPGRADE'] as const;

export const STATUS = { NEW: 'New', IN_PROCESS: 'In-Process', CLOSED: 'Closed', REJECTED: 'Rejected' };
export const STAGE = {
  OPEN: 'Open',
  PENDING_SCH: 'Pending SCH Confirmation',
  PENDING_QUOTATION: 'Pending Quotation',
  ASSIGNED_TO_DISPATCHER: 'Assigned to Dispatcher',
  RESOLVED: 'Resolved',
};

const CHECKLIST_FIELDS = [
  'product_serial_no', 'product_part_code', 'customer_name', 'site_ref', 'contact_name', 'contact_mobile',
  'circle_state', 'district_city', 'smr_type', 'system_type', 'installed_capacity_a', 'ultimate_capacity_a',
  'controller_sw_version', 'dg_rating_kva', 'dg_voltage_v', 'dg_neutral_earthed', 'dg_frequency_hz',
  'dg_ne_voltage_no_load', 'dg_ne_voltage_on_load', 'eb_ne_voltage_no_load', 'eb_ne_voltage_on_load',
  'eb_rn_no_load', 'eb_yn_no_load', 'eb_bn_no_load', 'eb_rn_on_load', 'eb_yn_on_load', 'eb_bn_on_load',
  'battery_capacity_ah', 'battery_count', 'lpu_class_b_available', 'ltp_fuse_count', 'fuse_condition',
  'class_b_earth_ok', 'class_c_connections_ok', 'fault_observed',
];

/** CC may create assets and sites only for RJIL (Case Flow chart); SCH does it for other customers. */
export function isRjil(accountName: unknown): boolean {
  return /\bRJIL\b|reliance\s*jio/i.test(String(accountName || ''));
}

function isCallCentreOnly(user: AuthUser): boolean {
  return !user.isAdmin && /call\s*cent/i.test(String(user.profileName || ''));
}

const who = (u: AuthUser) => `${u.name} (${u.userId})`;

const label = lovLabel;

const STAGE_CODE: Record<string, string> = {
  'Open': 'OPEN',
  'Pending SCH Confirmation': 'PENDING_SCH_CONFIRMATION',
  'Pending Quotation': 'PENDING_QUOTATION',
  'Assigned to Dispatcher': 'ASSIGNED_TO_DISPATCHER',
  'Resolved': 'RESOLVED',
};
const TYPE_CODE: Record<string, string> = Object.fromEntries(Object.entries(CASE_TYPES).map(([k, v]) => [v, k]));

/** Case type and stage names as written in the master table */
const STATUS_CODE: Record<string, string> = { 'New': 'NEW', 'In-Process': 'IN_PROCESS', 'Closed': 'CLOSED', 'Rejected': 'REJECTED' };
export const statusName = (s: string) => label('CASE_STATUS', STATUS_CODE[s] || '', s);
const draftName = (code: 'DRAFT' | 'ACCEPTED' | 'IGNORED') =>
  label('DRAFT_STATUS', code, { DRAFT: 'Draft', ACCEPTED: 'Accepted', IGNORED: 'Ignored' }[code]);

async function masterNames(type: string, stage: string): Promise<{ type: string; stage: string }> {
  return {
    type: await label('CASE_TYPE', TYPE_CODE[type] || '', type),
    stage: await label('CASE_STAGE', STAGE_CODE[stage] || '', stage),
  };
}

async function one<T = any>(sql: string, args: unknown[], conn: { query: any } = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}

export { addCaseHistory, notify } from '../cases/case-events';

/** Warranty / AMC check on the asset (Case Flow: "Asset Under Warranty/AMC?") */
function warrantyOf(asset: any): 'Under Warranty' | 'Out of Warranty' | 'Unknown' {
  if (!asset?.warranty_expiry_date) return 'Unknown';
  return String(asset.warranty_expiry_date).slice(0, 10) >= localToday()
    ? 'Under Warranty'
    : 'Out of Warranty';
}

/**
 * The SCH of the circle (Approval Hierarchy: "Case will be directly assigned to SCH").
 * Uses the circle manager of the customer's division (Battery / Power / EV); otherwise the first manager set.
 */
/** Phase 13 – details for the "New case registered" message */
async function caseVars(conn: PoolConnection | typeof masterDb, caseId: number) {
  const k: any = await one(
    `SELECT k.case_number, k.case_type, k.stage, k.subject, k.description, s.site_name, s.site_id AS site_code, a.serial_no, p.product_description
       FROM cases k LEFT JOIN sites s ON s.id = k.site_id LEFT JOIN assets a ON a.id = k.asset_id LEFT JOIN products p ON p.id = a.part_code_id WHERE k.id=?`, [caseId], conn);
  return { record: k?.case_number, case_number: k?.case_number, case_type: k?.case_type, stage: k?.stage,
    site: [k?.site_code, k?.site_name].filter(Boolean).join(' – '), product: [k?.product_description, k?.serial_no].filter(Boolean).join(' / '), problem: k?.description || k?.subject };
}

export async function findSch(circleId: number | null, accountCategory?: string | null): Promise<number | null> {
  if (!circleId) return null;
  const c = await one('SELECT battery_manager_id, power_manager_id, ev_manager_id FROM circles WHERE id=?', [circleId]);
  if (!c) return null;
  const byDivision: Record<string, number | null> = {
    battery: c.battery_manager_id,
    power: c.power_manager_id,
    ev: c.ev_manager_id,
  };
  const div = String(accountCategory || '').toLowerCase();
  return byDivision[div] || c.battery_manager_id || c.power_manager_id || c.ev_manager_id || null;
}

/** The engineer looking after the site (site → service resource → user). */
async function findSiteEngineer(siteId: number | null): Promise<number | null> {
  if (!siteId) return null;
  const r = await one(
    `SELECT sr.user_id FROM sites s JOIN service_resources sr ON sr.id = s.service_resource_id
      WHERE s.id=? AND sr.is_active=1`,
    [siteId]
  );
  return r?.user_id ? Number(r.user_id) : null;
}

// ---------------------------------------------------------------- lookups

const ASSET_SQL = `
  SELECT a.id, a.serial_no, a.status, a.purchase_date, a.install_date, a.warranty_expiry_date,
         a.account_id, acc.account_name, acc.category AS account_category,
         a.site_id, s.site_id AS site_code, s.site_name,
         COALESCE(a.circle_id, s.circle_id) AS circle_id, c.circle_name,
         p.part_code, p.product_description
    FROM assets a
    LEFT JOIN accounts acc ON acc.id = a.account_id
    LEFT JOIN sites s ON s.id = a.site_id
    LEFT JOIN circles c ON c.id = COALESCE(a.circle_id, s.circle_id)
    LEFT JOIN products p ON p.id = a.part_code_id`;

const SITE_SQL = `
  SELECT s.id, s.site_id AS site_code, s.site_name, s.account_id, acc.account_name, acc.category AS account_category,
         s.circle_id, c.circle_name, s.site_address
    FROM sites s
    LEFT JOIN accounts acc ON acc.id = s.account_id
    LEFT JOIN circles c ON c.id = s.circle_id`;

/** Step 3.2 – search by serial number or site */
export async function lookup(q: string) {
  const term = q.trim();
  if (term.length < 2) throw new AppError(400, 'Type at least 2 characters of the serial number or site ID');
  const like = `%${term}%`;
  const [assets]: any = await masterDb.query(`${ASSET_SQL} WHERE a.serial_no LIKE ? ORDER BY a.serial_no = ? DESC LIMIT 20`, [like, term]);
  const [sites]: any = await masterDb.query(
    `${SITE_SQL} WHERE s.is_active = 1 AND (s.site_id LIKE ? OR s.site_name LIKE ? OR s.infra_id LIKE ?) LIMIT 20`,
    [like, like, like]
  );
  for (const a of assets) {
    a.warranty_status = warrantyOf(a);
    a.rjil = isRjil(a.account_name);
    // 7.10 – repeat within 3 months of a paid repair is not charged again
    a.repeat_of = a.warranty_status === 'Under Warranty' ? null : await one(
      `SELECT id, case_number, closed_at FROM cases WHERE asset_id=? AND case_type=? AND status=? AND closed_at >= DATE_SUB(NOW(), INTERVAL 3 MONTH)
        ORDER BY closed_at DESC LIMIT 1`, [a.id, CASE_TYPES.PAID_REPAIR, STATUS.CLOSED]);
  }
  return {
    assets,
    sites: sites.map((s: any) => ({ ...s, rjil: isRjil(s.account_name) })),
  };
}

export async function options() {
  const [accounts] = await masterDb.query('SELECT id, account_name, category FROM accounts WHERE is_active=1 ORDER BY account_name LIMIT 1000');
  const [circles] = await masterDb.query('SELECT id, circle_name, bp_code FROM circles WHERE is_active=1 ORDER BY circle_name LIMIT 500');
  const [products] = await masterDb.query('SELECT id, part_code, product_description FROM products WHERE is_active=1 ORDER BY part_code LIMIT 2000');
  const domains = ['CHK_SMR_TYPE', 'CHK_SYSTEM_TYPE', 'CHK_OK_NOTOK', 'CHK_YES_NO', 'CHK_YES_NO_NA', 'CHK_CONDITION'];
  const checklistChoices: Record<string, string[]> = {};
  for (const d of domains) checklistChoices[d] = (await lov(d)).map((v) => v.label);
  return {
    // only call types the case rules know; names and order from master
    callTypes: (await lov('CALL_TYPE')).filter((c) => (CALL_TYPES as readonly string[]).includes(c.code)),
    checklistChoices,
    accounts: (accounts as any[]).map((a) => ({ ...a, rjil: isRjil(a.account_name) })),
    circles,
    products,
  };
}

// ---------------------------------------------------------------- manual asset / site

/** Step 3.3 – Manual Asset Creation Form (CC: RJIL only) */
export async function createManualAsset(body: any, user: AuthUser) {
  const required = ['serial_no', 'part_code_id', 'account_id', 'circle_id', 'purchase_date', 'warranty_from_dod_months', 'warranty_from_install_months'];
  const missing = required.filter((k) => body?.[k] === undefined || body?.[k] === null || body?.[k] === '');
  if (missing.length) throw new AppError(400, `Fill all fields marked *: ${missing.join(', ')}`);
  const acc = await one('SELECT account_name FROM accounts WHERE id=?', [body.account_id]);
  if (!acc) throw new AppError(400, 'Customer not found');
  if (isCallCentreOnly(user) && !isRjil(acc.account_name)) {
    throw new AppError(403, 'Call Centre can create assets for RJIL only. Ask the SCH to create this asset.');
  }
  const dup = await one('SELECT id FROM assets WHERE serial_no=?', [String(body.serial_no).trim()]);
  if (dup) throw new AppError(400, 'An asset with this serial number already exists');
  const res = await assetsService.create(
    {
      serial_no: String(body.serial_no).trim(),
      part_code_id: body.part_code_id,
      account_id: body.account_id,
      site_id: body.site_id || null,
      circle_id: body.circle_id,
      status: 'Active',
      purchase_date: body.purchase_date,
      install_date: body.install_date || null,
      warranty_from_dod_months: body.warranty_from_dod_months,
      warranty_from_install_months: body.warranty_from_install_months,
      remark: body.remark || 'Created manually by call centre after product verification',
    },
    who(user)
  );
  await masterDb.query('UPDATE assets SET created_manually_by_user_id=? WHERE id=?', [user.id, res.id]);
  return (await lookup(String(body.serial_no).trim())).assets.find((a: any) => a.id === res.id);
}

/** Step 3.4 – Site not found: CC creates it (RJIL only), SCH for others */
export async function createSite(body: any, user: AuthUser) {
  for (const k of ['account_id', 'site_id', 'site_name', 'circle_id']) {
    if (!body?.[k]) throw new AppError(400, 'Customer, Site ID, Site Name and Circle are required');
  }
  const acc = await one('SELECT account_name FROM accounts WHERE id=?', [body.account_id]);
  if (!acc) throw new AppError(400, 'Customer not found');
  if (isCallCentreOnly(user) && !isRjil(acc.account_name)) {
    throw new AppError(403, 'Call Centre can create sites for RJIL only. Ask the SCH to create this site.');
  }
  if (await one('SELECT id FROM sites WHERE site_id=?', [body.site_id])) throw new AppError(400, 'This Site ID already exists');
  const circle = await one('SELECT circle_name FROM circles WHERE id=?', [body.circle_id]);
  const [r]: any = await masterDb.query(
    'INSERT INTO sites (account_id, account_name, site_id, site_name, circle_id, circle_name, site_address, is_active) VALUES (?,?,?,?,?,?,?,1)',
    [body.account_id, acc.account_name, body.site_id, body.site_name, body.circle_id, circle?.circle_name || null, body.site_address || null]
  );
  await recordAudit('CREATE', 'sites', r.insertId, who(user), null, body);
  const [rows]: any = await masterDb.query(`${SITE_SQL} WHERE s.id=?`, [r.insertId]);
  return rows[0];
}

// ---------------------------------------------------------------- the call

export interface CallInput {
  call_type: (typeof CALL_TYPES)[number];
  outcome: 'ONLINE_SUPPORT' | 'DRAFT' | 'REGISTER';
  asset_id?: number | null;
  site_id?: number | null;
  reported_serial_no?: string | null;
  caller_name?: string;
  caller_mobile?: string;
  subject?: string;
  remarks?: string;
  checklist?: Record<string, unknown>;
}

async function saveChecklist(conn: PoolConnection, data: Record<string, unknown> | undefined, userId: number): Promise<number> {
  const clean: Record<string, unknown> = {};
  for (const k of CHECKLIST_FIELDS) {
    const v = data?.[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') clean[k] = String(v).trim();
  }
  clean.created_by_user_id = userId;
  const keys = Object.keys(clean);
  const [r]: any = await conn.query(
    `INSERT INTO case_checklists (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((k) => clean[k])
  );
  return r.insertId;
}

interface CaseContext {
  asset: any | null;
  site: any | null;
  accountId: number | null;
  accountCategory: string | null;
  circleId: number | null;
  zoneId: number | null;
  warranty: string;
  /** 7.10 – paid repair on the same asset finished in the last 3 months (repeat is not charged again) */
  recentPaidRepair: { id: number; case_number: string } | null;
}

async function contextFor(assetId?: number | null, siteId?: number | null): Promise<CaseContext> {
  const asset = assetId ? await one(`${ASSET_SQL} WHERE a.id=?`, [assetId]) : null;
  if (assetId && !asset) throw new AppError(400, 'Asset not found');
  const sid = siteId || asset?.site_id || null;
  const site = sid ? await one(`${SITE_SQL} WHERE s.id=?`, [sid]) : null;
  if (siteId && !site) throw new AppError(400, 'Site not found');
  const circleId = asset?.circle_id || site?.circle_id || null;
  const zone = circleId ? await one('SELECT zone_id FROM circles WHERE id=?', [circleId]) : null;
  return {
    asset,
    site,
    accountId: asset?.account_id || site?.account_id || null,
    accountCategory: asset?.account_category || site?.account_category || null,
    circleId,
    zoneId: zone?.zone_id || null,
    warranty: asset ? warrantyOf(asset) : 'Unknown',
    recentPaidRepair: asset
      ? await one(
          `SELECT id, case_number FROM cases WHERE asset_id=? AND case_type=? AND status=? AND closed_at >= DATE_SUB(NOW(), INTERVAL 3 MONTH)
            ORDER BY closed_at DESC LIMIT 1`,
          [asset.id, CASE_TYPES.PAID_REPAIR, STATUS.CLOSED]
        )
      : null,
  };
}

/** Decides case type, status and stage from the Case Flow chart. */
function classify(input: CallInput, ctx: CaseContext) {
  if (!ctx.asset) {
    // No verified asset: "Case Created under Exceptional Category", parked with SCH for final confirmation on asset
    return { type: CASE_TYPES.EXCEPTIONAL, status: STATUS.NEW, stage: STAGE.PENDING_SCH, exceptional: true };
  }
  if (input.call_type === 'FAULT') {
    if (ctx.warranty !== 'Under Warranty' && ctx.recentPaidRepair) {
      // 3-month rule: repeat fault within 3 months of a paid repair is repaired free (Job Warranty)
      return { type: CASE_TYPES.JOB_WARRANTY, status: STATUS.IN_PROCESS, stage: STAGE.ASSIGNED_TO_DISPATCHER, exceptional: false };
    }
    if (ctx.warranty === 'Under Warranty') {
      return { type: CASE_TYPES.CM, status: STATUS.IN_PROCESS, stage: STAGE.ASSIGNED_TO_DISPATCHER, exceptional: false };
    }
    // Not under warranty / AMC: "Case Created under Paid Repair", parked with SCH for quotation details
    return { type: CASE_TYPES.PAID_REPAIR, status: STATUS.NEW, stage: STAGE.PENDING_QUOTATION, exceptional: false };
  }
  return { type: CASE_TYPES[input.call_type], status: STATUS.IN_PROCESS, stage: STAGE.ASSIGNED_TO_DISPATCHER, exceptional: false };
}

export async function insertCase(conn: PoolConnection, fields: Record<string, unknown>, by: string): Promise<{ id: number; case_number: string; case_type: string; stage: string }> {
  const case_number = generateSerial('CS');
  const names = await masterNames(String(fields.case_type), String(fields.stage));
  const row = { case_number, ...fields, case_type: names.type, stage: names.stage, status: await statusName(String(fields.status)) };
  const keys = Object.keys(row);
  const [r]: any = await conn.query(
    `INSERT INTO cases (${keys.map((k) => `\`${k}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((k) => (row as any)[k])
  );
  await addCaseHistory(conn, r.insertId, 'status', null, row.status, by, `Case opened as ${names.type} – stage ${names.stage}`);
  return { id: r.insertId, case_number, case_type: names.type, stage: names.stage };
}

/** Steps 3.1–3.10 – one call, one outcome */
export async function handleCall(input: CallInput, user: AuthUser) {
  if (!CALL_TYPES.includes(input.call_type)) throw new AppError(400, 'Choose what the call is about');
  if (!['ONLINE_SUPPORT', 'DRAFT', 'REGISTER'].includes(input.outcome)) throw new AppError(400, 'Choose the outcome of the call');
  if (!input.asset_id && !input.site_id) throw new AppError(400, 'Select the asset (serial number) or the site first');
  if (!input.caller_name || !input.caller_mobile) throw new AppError(400, 'Caller name and mobile are required');
  if (!String(input.checklist?.fault_observed || input.subject || '').trim()) {
    throw new AppError(400, 'Write the fault / request reported by the customer');
  }

  const ctx = await contextFor(input.asset_id, input.site_id);
  await mustBeLive(ctx.circleId); // Phase 17.5 – circle by circle go-live
  const kind = classify(input, ctx);
  const isFaultCm = input.call_type === 'FAULT' && kind.type === CASE_TYPES.CM;

  // Phone fix and the Draft only apply to a CM complaint (chart: "Is Fault Resolved by CC Team?")
  if (input.outcome !== 'REGISTER' && !isFaultCm) {
    throw new AppError(
      400,
      kind.exceptional
        ? 'Without a verified asset the case is logged as Exceptional and goes to the SCH'
        : kind.type === CASE_TYPES.PAID_REPAIR
          ? 'This asset is not under warranty / AMC: the case is logged as Paid Repair and goes to the SCH for a quotation'
          : 'Online support and draft apply only to a fault under warranty (CM)'
    );
  }

  const by = who(user);
  const subject = String(input.subject || input.checklist?.fault_observed || kind.type).slice(0, 250);
  const conn = await masterDb.getConnection();
  try {
    await conn.beginTransaction();
    const checklistId = await saveChecklist(conn, input.checklist, user.id);
    const base = {
      subject,
      description: input.checklist?.fault_observed ? String(input.checklist.fault_observed) : null,
      case_type: kind.type,
      case_origin: await label('CASE_ORIGIN', 'PHONE', 'Phone'),
      account_id: ctx.accountId,
      asset_id: ctx.asset?.id || null,
      site_id: ctx.site?.id || null,
      circle_id: ctx.circleId,
      zone_id: ctx.zoneId,
      warranty_status: ctx.warranty,
      caller_name: input.caller_name,
      caller_mobile: input.caller_mobile,
      reported_serial_no: input.reported_serial_no || ctx.asset?.serial_no || null,
      remarks: input.remarks || null,
      checklist_id: checklistId,
      created_by_user_id: user.id,
      reported_at: new Date(),
    };

    let result: any;
    if (input.outcome === 'ONLINE_SUPPORT') {
      // Step 3.7 – "Case closed by CC under Online Support"
      const c = await insertCase(
        conn,
        { ...base, status: STATUS.CLOSED, stage: STAGE.RESOLVED, resolution_type: await label('CASE_RESOLUTION', 'ONLINE_SUPPORT', 'Online Support'), resolution: input.remarks || 'Resolved over phone by Call Centre', closed_at: new Date(), owner_user_id: user.id },
        by
      );
      result = { outcome: 'ONLINE_SUPPORT', case: c, message: `Case ${c.case_number} closed under Online Support` };
    } else if (input.outcome === 'DRAFT') {
      // Step 3.8 – "Case will be saved in Draft Mode"; engineer gets a notification
      const engineer = await findSiteEngineer(ctx.site?.id || null);
      const number = generateSerial('PR');
      const [r]: any = await conn.query(
        `INSERT INTO pre_registration_cases
           (pre_registration_number, case_type, caller_name, caller_mobile, site_reference, asset_serial_no, complaint_summary,
            draft_status, stage, engineer_user_id, account_id, site_id, asset_id, circle_id, checklist_id, created_by_user_id, last_action)
         VALUES (?,?,?,?,?,?,?,?,'Waiting for engineer',?,?,?,?,?,?,?,?)`,
        [number, kind.type, input.caller_name, input.caller_mobile, ctx.site?.site_code || null, ctx.asset?.serial_no || null,
         base.description || subject, await draftName('DRAFT'), engineer, ctx.accountId, ctx.site?.id || null, ctx.asset?.id || null, ctx.circleId, checklistId, user.id,
         engineer ? 'Sent to site engineer' : 'No engineer mapped to the site – SCH to decide']
      );
      const sch = await findSch(ctx.circleId, ctx.accountCategory);
      const target = engineer || sch;
      // Phase 13.5 – in-app and SMS to the site engineer for a draft
      await messages.send(conn, 'DRAFT_CASE', [target], { record: number, site: ctx.site?.site_code || ctx.site?.site_name || ctx.asset?.serial_no || 'site' },
        { type: 'pre_registration_cases', id: r.insertId }, '/m/case_registration');
      result = {
        outcome: 'DRAFT',
        draft: { id: r.insertId, number, engineer_user_id: engineer, notified_user_id: target },
        message: target
          ? `Draft ${number} saved and sent for the engineer's decision`
          : `Draft ${number} saved. No engineer or SCH is mapped for this site/circle – set the site's service resource or the circle manager`,
      };
    } else {
      // Step 3.9/3.10 – register the case and give it to the SCH of the circle
      const sch = await findSch(ctx.circleId, ctx.accountCategory);
      const c = await insertCase(conn, { ...base, status: kind.status, stage: kind.stage, is_exceptional: kind.exceptional ? 1 : 0, sch_user_id: sch, owner_user_id: sch,
        ...(kind.type === CASE_TYPES.JOB_WARRANTY && ctx.recentPaidRepair ? { parent_case_id: ctx.recentPaidRepair.id } : {}) }, by);
      if (kind.type === CASE_TYPES.JOB_WARRANTY && ctx.recentPaidRepair) {
        await addCaseHistory(conn, c.id, 'case_type', null, c.case_type, by,
          `Repeat within 3 months of paid repair ${ctx.recentPaidRepair.case_number} – not charged again`);
      }
      await messages.send(conn, 'CASE_CREATED', [sch], await caseVars(conn, c.id), { type: 'cases', id: c.id }, '/m/cases');
      // Phase 4: a case ready for dispatch gets its visit at once
      const visit = kind.stage === STAGE.ASSIGNED_TO_DISPATCHER ? await createVisitForCase(conn, c.id, by, { createdBy: user.id }) : null;
      result = {
        outcome: 'REGISTER',
        case: { ...c, status: kind.status, sch_user_id: sch },
        visit,
        message: `Case ${c.case_number} registered as ${c.case_type}` + (sch ? '' : ' – no SCH is set for this circle, please set the circle manager'),
      };
    }
    await conn.commit();
    await recordAudit('CALL_HANDLED', 'cases', result.case?.id || result.draft?.id, by, null, { outcome: input.outcome, type: kind.type });
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------- drafts (pre-registration)

export async function listDrafts(user: AuthUser, seeAll: boolean) {
  const where = ['p.draft_status = ?'];
  const args: unknown[] = [await draftName('DRAFT')];
  if (!seeAll) {
    where.push('(p.engineer_user_id = ? OR p.created_by_user_id = ? OR (p.engineer_user_id IS NULL AND (c.battery_manager_id = ? OR c.power_manager_id = ? OR c.ev_manager_id = ?)))');
    args.push(user.id, user.id, user.id, user.id, user.id);
  }
  const [rows] = await masterDb.query(
    `SELECT p.*, c.circle_name, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS engineer_name
       FROM pre_registration_cases p
       LEFT JOIN circles c ON c.id = p.circle_id
       LEFT JOIN users u ON u.id = p.engineer_user_id
      WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT 200`,
    args
  );
  return rows;
}

/** Step 3.8 – engineer Accepts (case logged formally) or Ignores (not logged) */
export async function decideDraft(id: number, decision: string, remarks: string, user: AuthUser, canDecideAny: boolean) {
  if (!['ACCEPT', 'IGNORE'].includes(decision)) throw new AppError(400, 'Decision must be Accept or Ignore');
  const conn = await masterDb.getConnection();
  try {
    await conn.beginTransaction();
    const d = await one('SELECT * FROM pre_registration_cases WHERE id=? FOR UPDATE', [id], conn);
    if (!d) throw new AppError(404, 'Draft not found');
    if (d.draft_status !== (await draftName('DRAFT'))) throw new AppError(400, `This draft is already ${d.draft_status}`);
    if (!canDecideAny && d.engineer_user_id && Number(d.engineer_user_id) !== user.id) {
      throw new AppError(403, 'Only the engineer of this site (or the SCH) can decide on this draft');
    }
    const by = who(user);
    let caseRow: any = null;
    if (decision === 'ACCEPT') {
      const ctx = await contextFor(d.asset_id, d.site_id);
      const sch = await findSch(ctx.circleId, ctx.accountCategory);
      caseRow = await insertCase(
        conn,
        {
          subject: String(d.complaint_summary || 'Corrective Maintenance').slice(0, 250),
          description: d.complaint_summary,
          case_type: CASE_TYPES.CM,
          case_origin: await label('CASE_ORIGIN', 'PHONE', 'Phone'),
          status: STATUS.IN_PROCESS,
          stage: STAGE.ASSIGNED_TO_DISPATCHER,
          account_id: ctx.accountId,
          asset_id: d.asset_id,
          site_id: d.site_id,
          circle_id: ctx.circleId,
          zone_id: ctx.zoneId,
          warranty_status: ctx.warranty,
          caller_name: d.caller_name,
          caller_mobile: d.caller_mobile,
          reported_serial_no: d.asset_serial_no,
          checklist_id: d.checklist_id,
          pre_registration_id: d.id,
          engineer_user_id: d.engineer_user_id,
          sch_user_id: sch,
          owner_user_id: sch,
          created_by_user_id: d.created_by_user_id,
          reported_at: d.created_at,
          remarks: remarks || null,
        },
        by
      );
      await messages.send(conn, 'CASE_CREATED', [sch], await caseVars(conn, caseRow.id), { type: 'cases', id: caseRow.id }, '/m/cases');
      caseRow.visit = await createVisitForCase(conn, caseRow.id, by, { engineerUserId: d.engineer_user_id || null, createdBy: user.id });
    }
    const decided = await draftName(decision === 'ACCEPT' ? 'ACCEPTED' : 'IGNORED');
    await conn.query(
      `UPDATE pre_registration_cases SET draft_status=?, stage=?, decision_remarks=?, decided_by_user_id=?, decided_at=NOW(), converted_case_id=?, last_action=? WHERE id=?`,
      [decided, decision === 'ACCEPT' ? 'Case logged formally' : 'Case not logged', remarks || null, user.id, caseRow?.id || null, `${decided} by ${user.name}`, id]
    );
    await conn.commit();
    await recordAudit(`DRAFT_${decision}`, 'pre_registration_cases', id, by, null, { case: caseRow });
    return { ok: true, case: caseRow };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------- exceptional cases

export async function listExceptional(user: AuthUser, seeAll: boolean) {
  const [rows] = await masterDb.query(
    `SELECT k.id, k.case_number, k.subject, k.reported_serial_no, k.caller_name, k.caller_mobile, k.created_at,
            s.site_id AS site_code, s.site_name, c.circle_name, acc.account_name
       FROM cases k
       LEFT JOIN sites s ON s.id = k.site_id
       LEFT JOIN circles c ON c.id = k.circle_id
       LEFT JOIN accounts acc ON acc.id = k.account_id
      WHERE k.is_exceptional = 1 AND k.closed_at IS NULL ${seeAll ? '' : 'AND (k.sch_user_id = ? OR k.sch_user_id IS NULL)'}
      ORDER BY k.id DESC LIMIT 200`,
    seeAll ? [] : [user.id]
  );
  return rows;
}

/** Step 3.11 – SCH gives the verified asset; the case becomes a normal category (CM or Paid Repair) */
export async function confirmExceptional(caseId: number, assetId: number, remarks: string, user: AuthUser) {
  if (!assetId) throw new AppError(400, 'Choose the verified asset');
  const conn = await masterDb.getConnection();
  try {
    await conn.beginTransaction();
    const k = await one('SELECT * FROM cases WHERE id=? FOR UPDATE', [caseId], conn);
    if (!k) throw new AppError(404, 'Case not found');
    if (!k.is_exceptional) throw new AppError(400, 'This case is not waiting for SCH confirmation');
    const ctx = await contextFor(assetId, null);
    const kind = classify({ call_type: 'FAULT', outcome: 'REGISTER' }, ctx);
    const sch = k.sch_user_id || (await findSch(ctx.circleId, ctx.accountCategory));
    const by = who(user);
    const names = await masterNames(kind.type, kind.stage);
    await conn.query(
      `UPDATE cases SET asset_id=?, site_id=COALESCE(?, site_id), account_id=COALESCE(?, account_id), circle_id=COALESCE(?, circle_id),
              warranty_status=?, case_type=?, status=?, stage=?, is_exceptional=0, sch_user_id=?, owner_user_id=? WHERE id=?`,
      [assetId, ctx.site?.id || null, ctx.accountId, ctx.circleId, ctx.warranty, names.type, await statusName(kind.status), names.stage, sch, sch, caseId]
    );
    await addCaseHistory(conn, caseId, 'case_type', k.case_type, names.type, by, `SCH confirmed asset ${ctx.asset?.serial_no}. ${remarks || ''}`.trim());
    await addCaseHistory(conn, caseId, 'stage', k.stage, names.stage, by, null);
    // Phase 4: no second visit if the engineer already visited without an SA (step 4.7)
    const existing = await one('SELECT id FROM service_appointments WHERE case_id=? LIMIT 1', [caseId], conn);
    let visit: any = null;
    if (existing && kind.stage === STAGE.ASSIGNED_TO_DISPATCHER) {
      const st = await label('CASE_STAGE', 'ASSIGNED_TO_ENGINEER', 'Assigned to Engineer');
      await conn.query('UPDATE cases SET stage=? WHERE id=?', [st, caseId]);
      await addCaseHistory(conn, caseId, 'stage', names.stage, st, by, 'Engineer already visited (visit without SA)');
    } else if (kind.stage === STAGE.ASSIGNED_TO_DISPATCHER) {
      visit = await createVisitForCase(conn, caseId, by, { createdBy: user.id });
    }
    await conn.commit();
    await recordAudit('EXCEPTIONAL_CONFIRMED', 'cases', caseId, by, { case_type: k.case_type }, { case_type: names.type, asset_id: assetId });
    return { ok: true, case_type: names.type, stage: (await one('SELECT stage FROM cases WHERE id=?', [caseId], conn))?.stage, visit };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function caseHistory(caseId: number) {
  const [rows] = await masterDb.query('SELECT * FROM case_history WHERE case_id=? ORDER BY changed_at, id', [caseId]);
  return rows;
}

/**
 * Phase 8 – open a case from inside the system (PM schedule, fault found during PM).
 * Same rules as a phone call: circle, SCH and visit are found the same way.
 */
export async function openCaseFor(
  conn: PoolConnection,
  o: { typeCode: CaseTypeCode; siteId?: number | null; assetId?: number | null; subject: string; description?: string | null;
       parentCaseId?: number | null; pmScheduleId?: number | null; customerPo?: string | null; originCode?: string; engineerUserId?: number | null },
  user: AuthUser
) {
  const ctx = await contextFor(o.assetId || null, o.siteId || null);
  const by = who(user);
  const type = CASE_TYPES[o.typeCode];
  const sch = await findSch(ctx.circleId, ctx.accountCategory);
  const c = await insertCase(conn, {
    subject: o.subject.slice(0, 250),
    description: o.description || null,
    case_type: type,
    case_origin: await label('CASE_ORIGIN', o.originCode || 'PHONE', 'Phone'),
    account_id: ctx.accountId,
    asset_id: ctx.asset?.id || null,
    site_id: ctx.site?.id || null,
    circle_id: ctx.circleId,
    zone_id: ctx.zoneId,
    warranty_status: ctx.warranty,
    reported_serial_no: ctx.asset?.serial_no || null,
    created_by_user_id: user.id,
    reported_at: new Date(),
    status: STATUS.IN_PROCESS,
    stage: STAGE.ASSIGNED_TO_DISPATCHER,
    is_exceptional: 0,
    sch_user_id: sch,
    owner_user_id: sch,
    parent_case_id: o.parentCaseId || null,
    pm_schedule_id: o.pmScheduleId || null,
    customer_po_number: o.customerPo || null,
  }, by);
  await messages.send(conn, 'CASE_CREATED', [sch], await caseVars(conn, c.id), { type: 'cases', id: c.id }, '/m/cases');
  const visit = await createVisitForCase(conn, c.id, by, { createdBy: user.id, engineerUserId: o.engineerUserId || null });
  return { ...c, sch_user_id: sch, visit };
}
