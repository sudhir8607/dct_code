import fs from 'fs';
import path from 'path';
import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { localToday } from '../../shared/utils/date';
import { notify } from '../cases/case-events';
import { lovLabel } from '../lov/lov.service';
import * as approvals from '../approvals/approvals.service';
import { UPLOAD_DIR } from '../field-service/field-service.service';
import { findSch } from '../call-centre/call-centre.service';
import { one, nm, who } from '../inventory/stock.service';
import * as sap from '../sap/sap.service';

/**
 * Phase 12 – Vendor claims (Annexure / WCC / GRN / Invoice)
 * 12.1 vendor closes the visit → SCH accepts / rejects (built in Phase 6: Field Service → To review)
 * 12.2 vendor makes a WCC (annexure) from the accepted visits, with the rate per visit
 * 12.5 vendor invoice on the WCC: invoice no / date, PO, amount, tax, scanned copy
 * 12.3 approval SCH → Commercial → Finance (rule VENDOR_WCC_INVOICE); rejection goes back to the vendor to resubmit
 * 12.4 Commercial enters the GRN / service entry (entry sheet, MIGO, service entry no.) before approving
 * 12.6 GL code from the WCC type (Installation, AMC, OOW, UW, Upgrade); Finance may change it
 * 12.7 Finance records TDS and the hard copy; posting in SAP needs the hard copy
 */

type Db = PoolConnection | typeof masterDb;
const inTx = approvals.inTx;
const RULE = 'VENDOR_WCC_INVOICE';
const FILE_TYPES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

const isVendor = (u: AuthUser) => u.profileName === 'Vendor';
const isFinance = (u: AuthUser) => u.isAdmin || u.profileName === 'Finance';
const isCommercial = (u: AuthUser) => u.isAdmin || u.profileName === 'Commercial';
const seesAll = (u: AuthUser) => u.isAdmin || ['Finance', 'Commercial', 'HOD'].includes(String(u.profileName));

async function vendorOf(conn: Db, user: AuthUser) {
  const r = await one('SELECT id, name, circle_id FROM service_resources WHERE user_id=? AND is_vendor=1 AND is_active=1 ORDER BY id LIMIT 1', [user.id], conn);
  if (!r) throw new AppError(400, 'Your login is not set up as a vendor service resource. Ask the admin.');
  return r;
}

// ---------------------------------------------------------------- 12.2 visits ready to claim

/** Accepted vendor visits not yet in a WCC */
export async function claimable(user: AuthUser) {
  if (!isVendor(user) && !user.isAdmin) throw new AppError(403, 'Only vendors claim through WCC');
  const [rows] = await masterDb.query(
    `SELECT a.id, a.appointment_number, a.status, a.actual_end, a.work_done, a.circle_id, c.circle_name, k.case_number, k.case_type, s.site_name, s.site_id AS site_code
       FROM service_appointments a JOIN cases k ON k.id = a.case_id LEFT JOIN circles c ON c.id = a.circle_id LEFT JOIN sites s ON s.id = k.site_id
      WHERE a.engineer_user_id=? AND a.payout_type=? AND a.service_review_status=? AND a.wcc_id IS NULL AND COALESCE(a.claim_status,'') <> ?
      ORDER BY a.actual_end, a.id`,
    [user.id, await nm('PAYOUT_TYPE', 'VENDOR'), await nm('SERVICE_REVIEW', 'ACCEPTED'), await nm('SA_CLAIM_STATUS', 'NON_PAYABLE')]);
  return rows;
}

export async function options() {
  const [types] = await masterDb.query(
    "SELECT r.value_code AS code, r.display_value AS label, r.extra_value AS gl_account FROM reference_values r WHERE r.domain_code='WCC_TYPE' AND r.is_active=1 ORDER BY r.sequence_no");
  const [gl] = await masterDb.query("SELECT id, gl_account, description FROM gl_codes WHERE is_active=1 AND usage_type='Vendor WCC' ORDER BY gl_account, id");
  return { types, gl };
}

/** Make the WCC with its invoice (one invoice per WCC) */
export async function createWcc(b: any, user: AuthUser) {
  if (!isVendor(user)) throw new AppError(403, 'Only a vendor makes a WCC');
  const type = String(b?.wcc_type || '');
  const typeRow = await one("SELECT display_value, extra_value FROM reference_values WHERE domain_code='WCC_TYPE' AND value_code=? AND is_active=1", [type]);
  if (!typeRow) throw new AppError(400, 'Choose the WCC type');
  if (!String(b?.po_number || '').trim()) throw new AppError(400, 'Enter the PO number');
  const lines: any[] = Array.isArray(b?.lines) ? b.lines : [];
  if (!lines.length) throw new AppError(400, 'Choose the visits to claim');
  for (const l of lines) if (!(Number(l.rate) > 0)) throw new AppError(400, 'Enter the rate for every visit');
  return inTx(async (conn) => {
    const v = await vendorOf(conn, user);
    const ids = lines.map((l) => Number(l.service_appointment_id));
    if (new Set(ids).size !== ids.length) throw new AppError(400, 'A visit is chosen twice');
    const [visits]: any = await conn.query('SELECT * FROM service_appointments WHERE id IN (?) FOR UPDATE', [ids]);
    if (visits.length !== ids.length) throw new AppError(404, 'A visit was not found');
    const accepted = await nm('SERVICE_REVIEW', 'ACCEPTED');
    for (const a of visits) {
      if (Number(a.engineer_user_id) !== user.id) throw new AppError(403, `${a.appointment_number} is not your visit`);
      if (a.service_review_status !== accepted) throw new AppError(400, `${a.appointment_number} is not yet accepted by the SCH`);
      if (a.wcc_id) throw new AppError(400, `${a.appointment_number} is already in a WCC`);
      if (a.claim_status === (await nm('SA_CLAIM_STATUS', 'NON_PAYABLE'))) throw new AppError(400, `${a.appointment_number} is Non Payable`);
    }
    const circles = new Set(visits.map((a: any) => Number(a.circle_id)));
    if (circles.size !== 1) throw new AppError(400, 'One WCC is for one circle – make one per circle');
    const circleId = Number(visits[0].circle_id);
    const sch = visits[0].sch_user_id || (await findSch(circleId));
    if (!sch) throw new AppError(400, 'This circle has no SCH to approve the WCC');
    const gl = await one('SELECT id FROM gl_codes WHERE gl_account=? AND usage_type=? AND is_active=1 ORDER BY id LIMIT 1', [typeRow.extra_value, 'Vendor WCC'], conn);
    const total = lines.reduce((s, l) => s + Number(l.rate) * Number(l.quantity || 1), 0);
    const wccNo = generateSerial('WCC');
    const [w]: any = await conn.query(
      `INSERT INTO wcc_headers (wcc_number, vendor_user_id, circle_id, wcc_type, po_number, period_start, period_end, status, remarks, created_by_user_id, total_amount, gl_code_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [wccNo, user.id, circleId, typeRow.display_value, b.po_number, b.period_start || null, b.period_end || null, await nm('WCC_STATUS', 'DRAFT'), b.remarks || null,
       user.id, total, gl?.id || null]);
    for (const l of lines) {
      const a = visits.find((x: any) => Number(x.id) === Number(l.service_appointment_id));
      await conn.query('INSERT INTO wcc_lines (wcc_id, service_appointment_id, case_id, activity_code, activity_description, quantity, rate, amount) VALUES (?,?,?,?,?,?,?,?)',
        [w.insertId, a.id, a.case_id, type, l.activity_description || a.work_done || null, Number(l.quantity || 1), Number(l.rate), Number(l.rate) * Number(l.quantity || 1)]);
      await conn.query('UPDATE service_appointments SET wcc_id=?, claim_status=? WHERE id=?', [w.insertId, await nm('SA_CLAIM_STATUS', 'IN_WCC'), a.id]);
    }
    const invNo = generateSerial('VINV');
    const [inv]: any = await conn.query(
      `INSERT INTO vendor_invoices (invoice_number, wcc_id, vendor_user_id, vendor_name, vendor_code, circle_id, sch_user_id, po_number, po_date, invoice_amount, tax_amount,
         total_amount, gl_code_id, status, approval_status, created_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?)`,
      [invNo, w.insertId, user.id, v.name, user.userId, circleId, sch, b.po_number, b.po_date || null, total, total, gl?.id || null,
       await nm('VENDOR_INVOICE_STATUS', 'DRAFT'), await nm('VENDOR_INVOICE_STATUS', 'DRAFT'), user.id]);
    await recordAudit('WCC_CREATED', 'wcc_headers', w.insertId, who(user), null, { visits: ids, total });
    return { wcc_id: w.insertId, wcc_number: wccNo, invoice_id: inv.insertId, total };
  });
}

async function lockInvoice(conn: Db, id: number) {
  const i = await one('SELECT * FROM vendor_invoices WHERE id=? FOR UPDATE', [id], conn);
  if (!i) throw new AppError(404, 'Invoice not found');
  return i;
}
async function vendorCanEdit(i: any, user: AuthUser) {
  if (Number(i.vendor_user_id) !== user.id) throw new AppError(403, 'Only the vendor of this WCC can change it');
  const ok = [await nm('VENDOR_INVOICE_STATUS', 'DRAFT'), 'Rejected By Commercial Head', 'Rejected', await nm('VENDOR_INVOICE_STATUS', 'REJECTED_BY_FINANCE')];
  if (!ok.includes(i.status) && !String(i.status).startsWith('Rejected')) throw new AppError(400, `This invoice is ${i.status} and cannot be changed`);
}

// ---------------------------------------------------------------- 12.5 invoice details

export async function saveInvoice(id: number, b: any, user: AuthUser) {
  return inTx(async (conn) => {
    const i = await lockInvoice(conn, id);
    await vendorCanEdit(i, user);
    if (!String(b?.vendor_invoice_number || '').trim()) throw new AppError(400, 'Enter your invoice number');
    const date = String(b?.vendor_invoice_date || '');
    if (!date) throw new AppError(400, 'Enter the invoice date');
    if (date > localToday()) throw new AppError(400, 'Invoice date cannot be in the future');
    const amount = Number(b.invoice_amount);
    const tax = Number(b.tax_amount || 0);
    if (!(amount > 0)) throw new AppError(400, 'Enter the invoice amount');
    if (tax < 0) throw new AppError(400, 'Tax cannot be negative');
    const w = await one('SELECT total_amount FROM wcc_headers WHERE id=?', [i.wcc_id], conn);
    if (Math.abs(amount - Number(w.total_amount)) > 0.5) throw new AppError(400, `Invoice amount (before tax) must match the WCC total ₹${w.total_amount}`);
    const dup = await one('SELECT invoice_number FROM vendor_invoices WHERE vendor_user_id=? AND vendor_invoice_number=? AND id<>?', [i.vendor_user_id, b.vendor_invoice_number, id], conn);
    if (dup) throw new AppError(400, `Invoice number ${b.vendor_invoice_number} is already used on ${dup.invoice_number}`);
    await conn.query(
      'UPDATE vendor_invoices SET vendor_invoice_number=?, vendor_invoice_date=?, invoice_date=?, invoice_amount=?, tax_amount=?, total_amount=?, po_number=COALESCE(?, po_number), po_date=COALESCE(?, po_date), remarks=? WHERE id=?',
      [b.vendor_invoice_number, date, date, amount, tax, amount + tax, b.po_number || null, b.po_date || null, b.remarks || null, id]);
    return { ok: true };
  });
}

/** scanned invoice copy (vendor) or TDS certificate (Finance) */
export async function attach(id: number, kind: string, file: Buffer, mime: string, fileName: string, user: AuthUser) {
  const ext = FILE_TYPES[mime];
  if (!ext) throw new AppError(400, 'Upload a photo (JPG, PNG, WEBP) or a PDF');
  if (!file?.length) throw new AppError(400, 'The file is empty');
  return inTx(async (conn) => {
    const i = await lockInvoice(conn, id);
    if (kind === 'tds') { if (!isFinance(user)) throw new AppError(403, 'Only Finance uploads the TDS certificate'); }
    else await vendorCanEdit(i, user);
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const stored = `vinv-${id}-${kind}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, stored), file);
    const [r]: any = await conn.query(
      'INSERT INTO document_attachments (object_type, object_id, file_name, storage_path, mime_type, uploaded_by) VALUES (?,?,?,?,?,?)',
      ['vendor_invoices', id, String(fileName || stored).slice(0, 250), stored, mime, user.id]);
    await conn.query(`UPDATE vendor_invoices SET ${kind === 'tds' ? 'tds_certificate_attachment_id' : 'invoice_attachment_id'}=?${kind === 'tds' ? ', tds_certificate_received=1' : ', invoice_scan_path=?'} WHERE id=?`,
      kind === 'tds' ? [r.insertId, id] : [r.insertId, stored, id]);
    return { id: r.insertId };
  });
}

export async function attachmentFile(attId: number, user: AuthUser) {
  const att = await one("SELECT * FROM document_attachments WHERE id=? AND object_type='vendor_invoices'", [attId]);
  if (!att) throw new AppError(404, 'File not found');
  await get(Number(att.object_id), user); // same access as the invoice
  const full = path.join(UPLOAD_DIR, path.basename(att.storage_path));
  if (!fs.existsSync(full)) throw new AppError(404, 'File not found');
  return { full, mime: att.mime_type, name: att.file_name };
}

// ---------------------------------------------------------------- 12.3 submit / resubmit

export async function submit(id: number, b: any, user: AuthUser) {
  return inTx(async (conn) => {
    const i = await lockInvoice(conn, id);
    await vendorCanEdit(i, user);
    if (!i.vendor_invoice_number || !i.vendor_invoice_date) throw new AppError(400, 'Fill the invoice details first');
    if (!i.invoice_attachment_id) throw new AppError(400, 'Attach the scanned copy of the invoice');
    const wccSub = await nm('WCC_STATUS', 'SUBMITTED');
    await conn.query('UPDATE wcc_headers SET status=?, submitted_at=NOW() WHERE id=?', [wccSub, i.wcc_id]);
    const last = await approvals.latestFor(conn, RULE, id);
    if (last && [await nm('APPROVAL_STATUS', 'REJECTED'), await nm('APPROVAL_STATUS', 'SENT_BACK')].includes(last.status)) {
      await approvals.resubmit(conn, last.id, b?.remarks || 'Corrected and resubmitted', user);
    } else {
      await approvals.start(conn, RULE, id, user, `WCC for ₹${i.total_amount}`);
    }
    return { ok: true };
  });
}

/** Steps: Commercial must have entered the GRN / service entry before approving; Finance must have the hard copy */
approvals.onAction(RULE, async (conn, inst, action, step) => {
  if (action !== 'APPROVE') {
    if (action === 'REJECT' || action === 'SEND_BACK') {
      const i = await one('SELECT vendor_user_id, invoice_number FROM vendor_invoices WHERE id=?', [inst.object_id], conn);
      await conn.query('UPDATE wcc_headers w JOIN vendor_invoices v ON v.wcc_id = w.id SET w.status=? WHERE v.id=?', [await nm('WCC_STATUS', 'REJECTED'), inst.object_id]);
      if (i) await notify(conn, i.vendor_user_id, `Invoice ${i.invoice_number} returned`, 'Your WCC / invoice was returned. Correct it and resubmit.', 'vendor_invoices', inst.object_id);
    }
    return;
  }
  const i = await one('SELECT * FROM vendor_invoices WHERE id=?', [inst.object_id], conn);
  if (step.stage_code === 'SCH') await conn.query('UPDATE wcc_headers SET status=? WHERE id=?', [await nm('WCC_STATUS', 'APPROVED_BY_SCH'), i.wcc_id]);
  if (step.stage_code === 'COMMERCIAL' && !(i.service_entry_sheet_no && i.migo_reference && i.service_entry_number)) {
    throw new AppError(400, 'Enter the GRN / service entry (entry sheet, MIGO reference, service entry number) before approving');
  }
  if (step.stage_code === 'FINANCE' && !Number(i.hard_copy_received)) throw new AppError(400, 'Mark the hard copy of the invoice as received before approving');
});

approvals.onFinish(RULE, async (conn, inst, outcome) => {
  if (outcome !== 'APPROVED') return;
  const i = await one('SELECT * FROM vendor_invoices WHERE id=?', [inst.object_id], conn);
  await conn.query('UPDATE wcc_headers SET status=?, approved_at=NOW() WHERE id=?', [await nm('WCC_STATUS', 'APPROVED'), i.wcc_id]);
  await conn.query('UPDATE service_appointments SET claim_status=? WHERE wcc_id=?', [await nm('SA_CLAIM_STATUS', 'APPROVED_BY_FINANCE'), i.wcc_id]);
  await notify(conn, i.vendor_user_id, `Invoice ${i.invoice_number} approved`, 'Approved by Finance. Payment follows after posting in SAP.', 'vendor_invoices', i.id);
});

// ---------------------------------------------------------------- 12.4 GRN / service entry (Commercial)

export async function grn(id: number, b: any, user: AuthUser) {
  if (!isCommercial(user)) throw new AppError(403, 'Only Commercial enters the GRN / service entry');
  for (const f of ['service_entry_sheet_no', 'migo_reference', 'service_entry_number']) if (!String(b?.[f] || '').trim()) throw new AppError(400, `Enter the ${f.replace(/_/g, ' ')}`);
  if (b.grn_date && b.grn_date > localToday()) throw new AppError(400, 'GRN date cannot be in the future');
  return inTx(async (conn) => {
    const i = await lockInvoice(conn, id);
    const inst = await approvals.latestFor(conn, RULE, id);
    if (!inst || inst.status !== (await nm('APPROVAL_STATUS', 'PENDING')) || inst.current_stage !== 'COMMERCIAL') throw new AppError(400, 'The GRN is entered at the Commercial step');
    const dup = await one('SELECT invoice_number FROM vendor_invoices WHERE migo_reference=? AND id<>?', [b.migo_reference, id], conn);
    if (dup) throw new AppError(400, `MIGO reference already used on ${dup.invoice_number}`);
    await conn.query('UPDATE vendor_invoices SET service_entry_sheet_no=?, migo_reference=?, service_entry_number=?, grn_date=?, grn_by_user_id=? WHERE id=?',
      [b.service_entry_sheet_no, b.migo_reference, b.service_entry_number, b.grn_date || localToday(), user.id, id]);
    await recordAudit('VENDOR_GRN', 'vendor_invoices', id, who(user), null, b);
    return { ok: true, invoice_number: i.invoice_number };
  });
}

// ---------------------------------------------------------------- 12.6 / 12.7 Finance: GL, TDS, hard copy, SAP

export async function finance(id: number, b: any, user: AuthUser) {
  if (!isFinance(user)) throw new AppError(403, 'Only Finance can do this');
  return inTx(async (conn) => {
    const i = await lockInvoice(conn, id);
    const inst = await approvals.latestFor(conn, RULE, id);
    const atFinance = inst && inst.status === (await nm('APPROVAL_STATUS', 'PENDING')) && inst.current_stage === 'FINANCE';
    const approved = inst && inst.status === (await nm('APPROVAL_STATUS', 'APPROVED')) && !i.sap_posted_at;
    if (!atFinance && !approved) throw new AppError(400, 'Finance can change this at its step or before posting in SAP');
    if (b.gl_code_id) {
      if (!(await one("SELECT id FROM gl_codes WHERE id=? AND usage_type='Vendor WCC' AND is_active=1", [b.gl_code_id], conn))) throw new AppError(400, 'Choose a vendor GL code');
      await conn.query('UPDATE vendor_invoices SET gl_code_id=? WHERE id=?', [b.gl_code_id, id]);
    }
    if (b.tds_amount != null && b.tds_amount !== '') {
      const tds = Number(b.tds_amount);
      if (!(tds >= 0) || tds > Number(i.total_amount)) throw new AppError(400, 'TDS must be between 0 and the invoice total');
      await conn.query('UPDATE vendor_invoices SET tds_amount=?, tds_deducted=1, net_payable=? WHERE id=?', [tds, Number(i.total_amount) - tds, id]);
    }
    if (b.hard_copy_received != null) await conn.query('UPDATE vendor_invoices SET hard_copy_received=?, hard_copy_received_at=IF(?, NOW(), NULL) WHERE id=?', [b.hard_copy_received ? 1 : 0, b.hard_copy_received ? 1 : 0, id]);
    await recordAudit('VENDOR_INVOICE_FINANCE', 'vendor_invoices', id, who(user), null, b);
    return { ok: true };
  });
}

export async function postSap(id: number, b: any, user: AuthUser) {
  if (!isFinance(user)) throw new AppError(403, 'Only Finance posts in SAP');
  const doc = String(b?.sap_document_number || '').trim();
  if (!doc) throw new AppError(400, 'Enter the SAP document number');
  return inTx(async (conn) => {
    const i = await lockInvoice(conn, id);
    const inst = await approvals.latestFor(conn, RULE, id);
    if (!inst || inst.status !== (await nm('APPROVAL_STATUS', 'APPROVED'))) throw new AppError(400, 'Only approved invoices are posted');
    if (i.sap_posted_at) throw new AppError(400, 'Already posted');
    if (!Number(i.hard_copy_received)) throw new AppError(400, 'The hard copy of the invoice has not reached Finance');
    if (i.tds_amount == null) throw new AppError(400, 'Enter the TDS (0 if none) before posting');
    const posted = await nm('VENDOR_INVOICE_STATUS', 'POSTED_IN_SAP');
    await conn.query('UPDATE vendor_invoices SET status=?, approval_status=?, sap_document_number=?, sap_posted_at=NOW(), sap_posted_by_user_id=?, finance_posting_date=CURDATE() WHERE id=?',
      [posted, posted, doc, user.id, id]);
    await conn.query('UPDATE service_appointments SET claim_status=? WHERE wcc_id=?', [await nm('SA_CLAIM_STATUS', 'POSTED_IN_SAP'), i.wcc_id]);
    await notify(conn, i.vendor_user_id, `Invoice ${i.invoice_number} posted in SAP`, `SAP document ${doc}. Net payable ₹${i.net_payable ?? i.total_amount}.`, 'vendor_invoices', id);
    await sap.closedByHand(conn, 'vendor_invoices', id, doc, user.name);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- lists

const LIST_SQL = `SELECT v.id, v.invoice_number, v.vendor_name, v.vendor_invoice_number, v.vendor_invoice_date, v.po_number, v.invoice_amount, v.tax_amount, v.total_amount,
       v.tds_amount, v.net_payable, v.status, v.sap_document_number, v.hard_copy_received, w.wcc_number, w.wcc_type, c.circle_name,
       (SELECT COUNT(*) FROM wcc_lines l WHERE l.wcc_id = w.id) AS visits,
       (SELECT i.current_stage FROM workflow_instances i WHERE i.workflow_code='${RULE}' AND i.object_id=v.id AND i.status='Pending' ORDER BY i.id DESC LIMIT 1) AS pending_step
  FROM vendor_invoices v JOIN wcc_headers w ON w.id = v.wcc_id LEFT JOIN circles c ON c.id = v.circle_id`;

export async function list(user: AuthUser) {
  if (isVendor(user)) return (await masterDb.query(`${LIST_SQL} WHERE v.vendor_user_id=? ORDER BY v.id DESC`, [user.id]))[0];
  if (seesAll(user)) return (await masterDb.query(`${LIST_SQL} ORDER BY v.id DESC LIMIT 500`))[0];
  return (await masterDb.query(`${LIST_SQL} WHERE v.sch_user_id=? ORDER BY v.id DESC LIMIT 500`, [user.id]))[0];
}

export async function get(id: number, user: AuthUser) {
  const v: any = await one(`${LIST_SQL} WHERE v.id=?`, [id]);
  if (!v) throw new AppError(404, 'Invoice not found');
  const full = await one('SELECT * FROM vendor_invoices WHERE id=?', [id]);
  if (!(seesAll(user) || Number(full.vendor_user_id) === user.id || Number(full.sch_user_id) === user.id)) throw new AppError(403, 'Not allowed');
  const [lines] = await masterDb.query(
    `SELECT l.*, a.appointment_number, a.actual_end, k.case_number FROM wcc_lines l JOIN service_appointments a ON a.id = l.service_appointment_id
       LEFT JOIN cases k ON k.id = l.case_id WHERE l.wcc_id=? ORDER BY l.id`, [full.wcc_id]);
  const [files] = await masterDb.query("SELECT id, file_name, uploaded_at FROM document_attachments WHERE object_type='vendor_invoices' AND object_id=? ORDER BY id", [id]);
  const gl = full.gl_code_id ? await one('SELECT gl_account, description FROM gl_codes WHERE id=?', [full.gl_code_id]) : null;
  const timeline = await approvals.timeline('vendor_invoices', id);
  const inst = await approvals.latestFor(masterDb, RULE, id);
  return { ...full, wcc_number: v.wcc_number, wcc_type: v.wcc_type, circle_name: v.circle_name, lines, files, gl, timeline,
    approval: inst ? { status: inst.status, current_stage: inst.current_stage } : null,
    hard_copy_note: 'Send the signed hard copy of the invoice to Finance – payment is posted only after it is received.' };
}
