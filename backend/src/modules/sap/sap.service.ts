import fs from 'fs';
import path from 'path';
import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { nm, one } from '../inventory/stock.service';
import { notify } from '../cases/case-events';
import { UPLOAD_DIR } from '../field-service/field-service.service';

/**
 * Phase 15 – SAP link
 * 15.1 STO (stock transfer) and its receipt, 15.2 GRN, 15.3 parts used in repair, 15.4 approved claims → queued for SAP
 * 15.5 delivery challan / invoice PDFs from SAP → attached to the transfer, downloadable here
 * 15.6 only stores down to SCH level: anything to or from an engineer's own stock is not sent
 * The connection itself is set in .env (SAP_API_URL + SAP_API_KEY or SAP_API_USER/SAP_API_PASSWORD).
 * Until then every document waits as "Waiting for SAP connection"; Finance / Store can type the SAP number by hand.
 */

type Db = PoolConnection | typeof masterDb;
const connected = () => !!process.env.SAP_API_URL;
const STATUS = (c: string) => nm('SAP_SYNC_STATUS', c);

/** Store types that SAP knows (15.6). Engineer and repair-engineer stock stays inside the CRM. */
const SAP_PLACE_TYPES = ['PLANT', 'MAIN_STORE', 'SCH_STORE', 'NRC'];
async function sapPlace(conn: Db, placeId: number | null) {
  if (!placeId) return null;
  const p: any = await one('SELECT l.id, l.name, l.location_code, l.location_type, c.bp_code FROM locations l LEFT JOIN circles c ON c.id = l.circle_id WHERE l.id=?', [placeId], conn);
  if (!p) return null;
  for (const t of SAP_PLACE_TYPES) if (p.location_type === (await nm('STOCK_PLACE_TYPE', t))) return p;
  return null;
}

async function queue(conn: Db, docType: string, objType: string, objId: number, reference: string, payload: any) {
  await conn.query(
    `INSERT INTO sap_documents (doc_type, object_type, object_id, reference, payload, status) VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE id=id`,
    [docType, objType, objId, reference, JSON.stringify(payload), await STATUS(connected() ? 'QUEUED' : 'WAITING')]);
}

async function lines(conn: Db, sql: string, id: number) {
  const [r]: any = await conn.query(sql, [id]);
  return r.map((l: any) => ({ part_code: l.part_code, qty: Number(l.qty), condition: l.stock_status, serial_no: l.serial_no || undefined }));
}

/** 15.1 – called after a transfer is dispatched */
export async function onTransfer(conn: Db, transferId: number) {
  const t: any = await one('SELECT * FROM stock_transfers WHERE id=?', [transferId], conn);
  const from = await sapPlace(conn, t?.from_location_id);
  const to = await sapPlace(conn, t?.to_location_id);
  if (!t || !from || !to) return; // 15.6 – an engineer on either side: not sent
  await queue(conn, 'STO', 'stock_transfers', t.id, t.transfer_number, {
    sto_number: t.transfer_number, challan: t.challan_number, document_type: t.document_type || 'STO', date: t.created_at,
    from: { code: from.location_code, name: from.name, business_place: from.bp_code }, to: { code: to.location_code, name: to.name, business_place: to.bp_code },
    lines: await lines(conn, 'SELECT p.part_code, x.qty, x.stock_status, x.serial_no FROM stock_transfer_lines x JOIN products p ON p.id = x.product_id WHERE x.transfer_id=?', t.id),
  });
}

/** 15.1 – called after the receiving store confirms a transfer */
export async function onTransferReceived(conn: Db, transferId: number) {
  const t: any = await one('SELECT * FROM stock_transfers WHERE id=?', [transferId], conn);
  if (!t || !(await sapPlace(conn, t.from_location_id)) || !(await sapPlace(conn, t.to_location_id))) return;
  await queue(conn, 'STO_RECEIPT', 'stock_transfers', t.id, t.transfer_number, {
    sto_number: t.transfer_number, received_at: t.received_at || null, status: t.status,
    lines: await lines(conn, 'SELECT p.part_code, COALESCE(x.received_qty, x.qty) AS qty, x.stock_status, x.serial_no FROM stock_transfer_lines x JOIN products p ON p.id = x.product_id WHERE x.transfer_id=?', t.id),
  });
}

/** 15.2 – called after a GRN */
export async function onGrn(conn: Db, grnId: number) {
  const g: any = await one('SELECT * FROM stock_grns WHERE id=?', [grnId], conn);
  const place = await sapPlace(conn, g?.location_id);
  if (!g || !place) return;
  const [r]: any = await conn.query(
    'SELECT p.part_code, SUM(x.qty) AS qty FROM stock_grn_lines x JOIN products p ON p.id = x.product_id WHERE x.grn_id=? GROUP BY p.part_code', [g.id]);
  await queue(conn, 'GRN', 'stock_grns', g.id, g.grn_number, {
    grn_number: g.grn_number, reference_document: g.reference_document, received_from: g.received_from, date: g.created_at,
    store: { code: place.location_code, name: place.name, business_place: place.bp_code },
    lines: r.map((l: any) => ({ part_code: l.part_code, qty: Number(l.qty) })),
  });
}

/** 15.3 – called when a repair round is saved with parts */
export async function onRepairParts(conn: Db, jobId: number, round: number) {
  const j: any = await one('SELECT * FROM repair_jobs WHERE id=?', [jobId], conn);
  const place = await sapPlace(conn, j?.location_id);
  if (!j || !place) return;
  const [parts]: any = await conn.query(
    'SELECT p.part_code, SUM(r.qty) AS qty FROM repair_job_parts r JOIN products p ON p.id = r.component_product_id WHERE r.repair_job_id=? AND r.round_no=? GROUP BY p.part_code', [jobId, round]);
  if (!parts.length) return;
  await conn.query(`DELETE FROM sap_documents WHERE doc_type='REPAIR_CONSUMPTION' AND object_type='repair_jobs' AND object_id=? AND status<>?`, [jobId, await STATUS('POSTED')]);
  await queue(conn, 'REPAIR_CONSUMPTION', 'repair_jobs', jobId, `${j.job_number}/${round}`, {
    job_number: j.job_number, round, serial_no: j.serial_no, store: { code: place.location_code, name: place.name },
    lines: parts.map((p: any) => ({ part_code: p.part_code, qty: Number(p.qty) })),
  });
}

/** 15.4 – claims approved by Finance and not yet posted join the queue (checked by the sender) */
export async function collectClaims() {
  const appr = await nm('EXPENSE_STATUS', 'APPROVED_BY_FINANCE');
  const [ex]: any = await masterDb.query(
    `SELECT e.* FROM expenses e WHERE e.status=? AND e.sap_posted_at IS NULL AND NOT EXISTS (SELECT 1 FROM sap_documents s WHERE s.object_type='expenses' AND s.object_id=e.id)`, [appr]);
  for (const e of ex) {
    const [ls]: any = await masterDb.query('SELECT l.head_code, l.amount, g.gl_account AS gl_code FROM expense_lines l LEFT JOIN gl_codes g ON g.id = l.gl_code_id WHERE l.expense_id=?', [e.id]);
    await queue(masterDb, 'CLAIM_EXPENSE', 'expenses', e.id, e.expense_number, {
      expense_number: e.expense_number, employee: e.employee_name, employee_code: e.employee_code, document_date: e.document_date,
      amount: Number(e.amount_to_disburse ?? e.approved_amount ?? e.total_expense ?? 0), lines: ls,
    });
  }
  const [vs]: any = await masterDb.query(
    `SELECT a.id, a.appointment_number, a.engineer_user_id, a.actual_end, k.case_number FROM service_appointments a LEFT JOIN cases k ON k.id = a.case_id
      WHERE a.claim_status=? AND a.sap_posted_at IS NULL AND a.claim_expense_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM sap_documents s WHERE s.object_type='service_appointments' AND s.object_id=a.id)`, [await nm('SA_CLAIM_STATUS', 'APPROVED_BY_FINANCE')]);
  for (const v of vs) {
    await queue(masterDb, 'CLAIM_VISIT', 'service_appointments', v.id, v.appointment_number, {
      visit: v.appointment_number, case_number: v.case_number, engineer_user_id: v.engineer_user_id, completed_at: v.actual_end,
    });
  }
  const [vi]: any = await masterDb.query(
    `SELECT i.*, g.gl_account AS gl_code FROM vendor_invoices i LEFT JOIN gl_codes g ON g.id = i.gl_code_id
      WHERE i.status=? AND i.sap_posted_at IS NULL AND i.hard_copy_received=1 AND i.tds_amount IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sap_documents s WHERE s.object_type='vendor_invoices' AND s.object_id=i.id)`, [await nm('VENDOR_INVOICE_STATUS', 'APPROVED_BY_FINANCE')]);
  for (const i of vi) {
    await queue(masterDb, 'VENDOR_INVOICE', 'vendor_invoices', i.id, i.invoice_number, {
      invoice_number: i.invoice_number, vendor_invoice_number: i.vendor_invoice_number, date: i.invoice_date, total: Number(i.total_amount), tds: Number(i.tds_amount),
      net_payable: Number(i.net_payable), gl_code: i.gl_code, po_number: i.po_number, migo: i.migo_reference, service_entry: i.service_entry_number,
    });
  }
  return { expenses: ex.length, visits: vs.length, vendor_invoices: vi.length };
}

// ---------------------------------------------------------------- sending

async function post(doc: any): Promise<string> {
  const url = `${process.env.SAP_API_URL!.replace(/\/$/, '')}/${doc.doc_type.toLowerCase()}`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (process.env.SAP_API_KEY) headers['x-api-key'] = process.env.SAP_API_KEY;
  if (process.env.SAP_API_USER) headers.authorization = 'Basic ' + Buffer.from(`${process.env.SAP_API_USER}:${process.env.SAP_API_PASSWORD || ''}`).toString('base64');
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ type: doc.doc_type, reference: doc.reference, ...(typeof doc.payload === 'string' ? JSON.parse(doc.payload || '{}') : doc.payload || {}) }) });
  const text = await r.text();
  if (!r.ok) throw new Error(`SAP answered ${r.status}: ${text.slice(0, 300)}`);
  let body: any = {};
  try { body = JSON.parse(text); } catch { /* plain text */ }
  const no = body.document_no || body.documentNumber || body.sap_document_no || body.DocumentNo;
  if (!no) throw new Error('SAP did not return a document number');
  return String(no);
}

/** Runs every few minutes. Without a connection nothing is sent. */
export async function sendQueue(limit = 50) {
  await collectClaims();
  if (!connected()) return { sent: 0, connected: false };
  const [rows]: any = await masterDb.query('SELECT * FROM sap_documents WHERE status IN (?, ?, ?) AND attempts < 10 ORDER BY id LIMIT ?',
    [await STATUS('WAITING'), await STATUS('QUEUED'), await STATUS('FAILED'), limit]);
  let sent = 0;
  for (const d of rows) {
    try {
      const no = await post(d);
      await writeBack(d, no, 'SAP link');
      sent++;
    } catch (e: any) {
      await masterDb.query('UPDATE sap_documents SET status=?, attempts=attempts+1, last_error=?, sent_at=NOW() WHERE id=?', [await STATUS('FAILED'), String(e?.message || e).slice(0, 2000), d.id]);
    }
  }
  return { sent, connected: true, tried: rows.length };
}

/** The SAP number goes back onto the record: claims become "Posted in SAP" just as when Finance types it */
export async function writeBack(d: any, no: string, by: string) {
  const conn = await masterDb.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE sap_documents SET status=?, sap_document_no=?, posted_at=NOW(), posted_by=?, attempts=attempts+1, last_error=NULL WHERE id=?', [await STATUS('POSTED'), no, by, d.id]);
    if (d.object_type === 'expenses') {
      const e: any = await one('SELECT * FROM expenses WHERE id=? FOR UPDATE', [d.object_id], conn);
      if (e && !e.sap_posted_at) {
        await conn.query('UPDATE expenses SET status=?, sap_document_no=?, sap_posted_at=NOW() WHERE id=?', [await nm('EXPENSE_STATUS', 'POSTED_IN_SAP'), no, e.id]);
        if (e.service_appointment_id) await conn.query('UPDATE service_appointments SET claim_status=?, sap_document_no=?, sap_posted_at=NOW() WHERE id=?', [await nm('SA_CLAIM_STATUS', 'POSTED_IN_SAP'), no, e.service_appointment_id]);
        await notify(conn, e.claimant_user_id || e.created_by_user_id, `Expense posted in SAP – ${e.expense_number}`, `SAP document ${no}.`, 'expenses', e.id);
      }
    } else if (d.object_type === 'service_appointments') {
      const a: any = await one('SELECT * FROM service_appointments WHERE id=? FOR UPDATE', [d.object_id], conn);
      if (a && !a.sap_posted_at) {
        const v = await nm('SA_CLAIM_STATUS', 'POSTED_IN_SAP');
        await conn.query('UPDATE service_appointments SET claim_status=?, sap_document_no=?, sap_posted_at=NOW() WHERE id=?', [v, no, a.id]);
        await conn.query('INSERT INTO service_appointment_history (appointment_id, field_name, old_value, new_value, changed_by, remarks) VALUES (?,?,?,?,?,?)',
          [a.id, 'claim_status', a.claim_status, v, by, `SAP document ${no}`]);
        await notify(conn, a.engineer_user_id, `Claim posted in SAP – ${a.appointment_number}`, `SAP document ${no}.`, 'service_appointments', a.id);
      }
    } else if (d.object_type === 'vendor_invoices') {
      const i: any = await one('SELECT * FROM vendor_invoices WHERE id=? FOR UPDATE', [d.object_id], conn);
      if (i && !i.sap_posted_at) {
        const posted = await nm('VENDOR_INVOICE_STATUS', 'POSTED_IN_SAP');
        await conn.query('UPDATE vendor_invoices SET status=?, approval_status=?, sap_document_number=?, sap_posted_at=NOW(), finance_posting_date=CURDATE() WHERE id=?', [posted, posted, no, i.id]);
        await conn.query('UPDATE service_appointments SET claim_status=? WHERE wcc_id=?', [await nm('SA_CLAIM_STATUS', 'POSTED_IN_SAP'), i.wcc_id]);
        await notify(conn, i.vendor_user_id, `Invoice ${i.invoice_number} posted in SAP`, `SAP document ${no}.`, 'vendor_invoices', i.id);
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** When Finance posts a claim by hand on its own screen, the queued copy is closed too (no double posting) */
export async function closedByHand(conn: Db, objType: string, objId: number, no: string, by: string) {
  await conn.query(`UPDATE sap_documents SET status=?, sap_document_no=?, posted_at=NOW(), posted_by=?, remarks='Typed on the claim screen' WHERE object_type=? AND object_id=? AND status<>?`,
    [await STATUS('POSTED'), no, by, objType, objId, await STATUS('POSTED')]);
}

// ---------------------------------------------------------------- screen

const canSee = (u: AuthUser) => u.isAdmin || ['Finance', 'Main Store (Inventory)'].includes(String(u.profileName));
const STOCK_TYPES = ['STO', 'STO_RECEIPT', 'GRN', 'REPAIR_CONSUMPTION'];
const MONEY_TYPES = ['CLAIM_VISIT', 'CLAIM_EXPENSE', 'VENDOR_INVOICE'];
function mayAct(u: AuthUser, docType: string) {
  if (u.isAdmin) return true;
  if (u.profileName === 'Finance') return MONEY_TYPES.includes(docType);
  if (u.profileName === 'Main Store (Inventory)') return STOCK_TYPES.includes(docType);
  return false;
}

export async function list(u: AuthUser, f: { status?: string; doc_type?: string }) {
  if (!canSee(u)) throw new AppError(403, 'Only Finance, Main Store and admin see the SAP link');
  await collectClaims();
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.status) { where.push('s.status=?'); args.push(f.status); }
  if (f.doc_type) { where.push('s.doc_type=?'); args.push(f.doc_type); }
  if (u.profileName === 'Finance') where.push(`s.doc_type IN ('${MONEY_TYPES.join("','")}')`);
  if (u.profileName === 'Main Store (Inventory)') where.push(`s.doc_type IN ('${STOCK_TYPES.join("','")}')`);
  const [rows]: any = await masterDb.query(
    `SELECT s.id, s.doc_type, r.display_value AS doc_name, s.object_type, s.object_id, s.reference, s.status, s.attempts, s.last_error, s.sap_document_no,
            s.created_at, s.sent_at, s.posted_at, s.posted_by, s.remarks, s.payload
       FROM sap_documents s LEFT JOIN reference_values r ON r.domain_code='SAP_DOC_TYPE' AND r.value_code=s.doc_type
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 500`, args);
  const [counts]: any = await masterDb.query('SELECT status, COUNT(*) n FROM sap_documents GROUP BY status');
  return { connected: connected(), rows, counts };
}

/** Type the SAP number by hand (posted directly in SAP), or mark the document as not needed */
export async function settle(u: AuthUser, id: number, b: any) {
  const d: any = await one('SELECT * FROM sap_documents WHERE id=?', [id]);
  if (!d) throw new AppError(404, 'Document not found');
  if (!mayAct(u, d.doc_type)) throw new AppError(403, 'You cannot act on this document');
  if (d.status === (await STATUS('POSTED')) || d.status === (await STATUS('SKIPPED'))) throw new AppError(400, `Already ${d.status}`);
  if (b?.action === 'skip') {
    const why = String(b?.remarks || '').trim();
    if (!why) throw new AppError(400, 'Say why it is not needed');
    await masterDb.query('UPDATE sap_documents SET status=?, remarks=?, posted_by=? WHERE id=?', [await STATUS('SKIPPED'), why, u.name, id]);
  } else {
    const no = String(b?.sap_document_no || '').trim();
    if (!no) throw new AppError(400, 'Enter the SAP document number');
    await writeBack(d, no, u.name);
  }
  await recordAudit('SAP_DOC_SETTLED', 'sap_documents', id, u.name, { status: d.status }, b);
  return { ok: true };
}

export async function retry(u: AuthUser, id: number) {
  const d: any = await one('SELECT * FROM sap_documents WHERE id=?', [id]);
  if (!d) throw new AppError(404, 'Document not found');
  if (!mayAct(u, d.doc_type)) throw new AppError(403, 'You cannot act on this document');
  if (d.status !== (await STATUS('FAILED'))) throw new AppError(400, 'Only failed documents are retried');
  await masterDb.query('UPDATE sap_documents SET status=?, attempts=0 WHERE id=?', [await STATUS('QUEUED'), id]);
  return sendQueue(10);
}

// ---------------------------------------------------------------- 15.5 PDFs from SAP

/** SAP (or the store, by hand) sends the challan / invoice PDF for a transfer; it is kept with the transfer */
export async function attachFromSap(reference: string, kind: string, fileName: string, data: Buffer, userId: number | null) {
  if (!data?.length) throw new AppError(400, 'The file is empty');
  if (data.subarray(0, 4).toString() !== '%PDF') throw new AppError(400, 'Only PDF files');
  const k = String(kind || '').toUpperCase();
  const kindName = await nm('SAP_INBOUND_KIND', k).catch(() => null);
  if (!kindName || kindName === k && !['CHALLAN', 'INVOICE'].includes(k)) throw new AppError(400, 'Kind must be CHALLAN or INVOICE');
  const t: any = await one('SELECT id, transfer_number FROM stock_transfers WHERE transfer_number=? OR challan_number=?', [reference, reference]);
  if (!t) throw new AppError(404, `No transfer with number or challan ${reference}`);
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const safe = `${t.transfer_number}-${k}-${Date.now()}.pdf`.replace(/[^\w.-]/g, '_');
  fs.writeFileSync(path.join(UPLOAD_DIR, safe), data);
  const [r]: any = await masterDb.query(
    'INSERT INTO document_attachments (object_type, object_id, file_name, storage_path, mime_type, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,NOW())',
    ['stock_transfers', t.id, `${kindName} – ${fileName || safe}`, safe, 'application/pdf', userId]);
  return { id: r.insertId, transfer: t.transfer_number };
}

export async function transferFiles(transferId: number) {
  const [rows] = await masterDb.query(
    `SELECT d.id, d.file_name, COALESCE(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), 'SAP') AS uploaded_by, d.uploaded_at
       FROM document_attachments d LEFT JOIN users u ON u.id = d.uploaded_by WHERE d.object_type='stock_transfers' AND d.object_id=? ORDER BY d.id`, [transferId]);
  return rows;
}

export async function fileOf(id: number) {
  const f: any = await one("SELECT * FROM document_attachments WHERE id=? AND object_type='stock_transfers'", [id]);
  if (!f) throw new AppError(404, 'File not found');
  return { path: path.join(UPLOAD_DIR, f.storage_path), name: f.file_name };
}
