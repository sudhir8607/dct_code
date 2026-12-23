import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser, can } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { addCaseHistory, notify } from '../cases/case-events';
import { lovCode, lovLabel } from '../lov/lov.service';
import * as approvals from '../approvals/approvals.service';
import { createVisitForCase } from '../field-service/field-service.service';
import * as messages from '../messages/messages.service';

/**
 * Phase 7 – Paid Repair, quote to invoice.
 * 7.1 Paid Repair case waits with SCH (stage Pending Quotation)
 * 7.2 CC with SCH makes the Opportunity and the Quote from the price book
 * 7.3/7.4 Quote → Store (Inventory Head) → Commercial Head (approval engine, rule PAID_REPAIR_QUOTE); reject → back for changes
 * 7.5 Quote e-mailed to the customer (Quotation template) → Quote Sent
 * 7.6 SCH follows up for the PO; reminders at 45 and 60 days
 * 7.7 PO received → Commercial enters PO no. and date → Closed Won / Work Order Received → visit to an engineer
 * 7.8 No PO → Closed Lost / Work Order Not Received → case rejected
 * 7.9 After the visit the case closes as To be Invoiced → documents → invoice (Phase 6 Case Closure)
 */

type Db = PoolConnection | typeof masterDb;
const nm = (list: string, code: string) => lovLabel(list, code, code);
const who = (u: AuthUser) => `${u.name} (${u.userId})`;
async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}
const money = (n: number) => Math.round(n * 100) / 100;
/** today's date in local (India) time – toISOString() is UTC and is a day behind before 05:30 IST */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const EDITABLE = ['DRAFT', 'REJECTED_BY_STORE', 'REJECTED_BY_COMMERCIAL'];

function canQuote(user: AuthUser) {
  return can(user, 'quotes', 'create') || can(user, 'quotes', 'edit');
}
function canPo(user: AuthUser) {
  return user.isAdmin || can(user, 'paid_repair_po', 'edit');
}
async function setStage(conn: Db, caseId: number, statusCode: string | null, stageCode: string, by: string, remarks?: string) {
  const c = await one('SELECT status, stage FROM cases WHERE id=?', [caseId], conn);
  const stage = await nm('CASE_STAGE', stageCode);
  const status = statusCode ? await nm('CASE_STATUS', statusCode) : c?.status;
  await conn.query('UPDATE cases SET status=?, stage=? WHERE id=?', [status, stage, caseId]);
  if (c?.status !== status) await addCaseHistory(conn, caseId, 'status', c?.status, status, by, remarks);
  if (c?.stage !== stage) await addCaseHistory(conn, caseId, 'stage', c?.stage, stage, by, remarks);
}
async function usersWithProfile(conn: Db, like: string): Promise<number[]> {
  const [rows]: any = await conn.query(
    'SELECT u.id FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE p.name LIKE ? AND u.is_active=1', [like]);
  return rows.map((r: any) => Number(r.id));
}

// ---------------------------------------------------------------- lists

const QUOTE_SQL = `
  SELECT q.*, k.case_number, k.status AS case_status, k.stage AS case_stage, k.sch_user_id, k.circle_id AS case_circle_id,
         o.opportunity_number, o.stage AS opportunity_stage, o.status AS opportunity_status, o.customer_po_number, o.customer_po_date, o.lost_reason,
         ac.account_name, s.site_id AS site_code, s.site_name, a.serial_no AS asset_serial_no, c.circle_name,
         TRIM(CONCAT_WS(' ', su.first_name, su.last_name)) AS sch_name,
         DATEDIFF(NOW(), q.sent_at) AS days_since_sent
    FROM quotes q
    JOIN cases k ON k.id = q.case_id
    LEFT JOIN opportunities o ON o.id = q.opportunity_id
    LEFT JOIN accounts ac ON ac.id = k.account_id LEFT JOIN sites s ON s.id = k.site_id LEFT JOIN assets a ON a.id = k.asset_id
    LEFT JOIN circles c ON c.id = k.circle_id LEFT JOIN users su ON su.id = k.sch_user_id`;

/** 7.1 – Paid Repair cases waiting for a quote */
export async function waitingForQuote(user: AuthUser) {
  if (!canQuote(user) && !canPo(user)) throw new AppError(403, 'Not allowed');
  const all = user.isAdmin || !!user.objects['quotes']?.viewAll || user.profileName?.startsWith('Call Centre');
  const [rows] = await masterDb.query(
    `SELECT k.id, k.case_number, k.subject, k.description, k.created_at, k.stage, ac.account_name, s.site_id AS site_code, s.site_name,
            a.serial_no AS asset_serial_no, k.warranty_status, c.circle_name, TRIM(CONCAT_WS(' ', su.first_name, su.last_name)) AS sch_name,
            (SELECT q.id FROM quotes q WHERE q.case_id=k.id ORDER BY q.id DESC LIMIT 1) AS quote_id,
            (SELECT q.status FROM quotes q WHERE q.case_id=k.id ORDER BY q.id DESC LIMIT 1) AS quote_status
       FROM cases k LEFT JOIN accounts ac ON ac.id = k.account_id LEFT JOIN sites s ON s.id = k.site_id LEFT JOIN assets a ON a.id = k.asset_id
       LEFT JOIN circles c ON c.id = k.circle_id LEFT JOIN users su ON su.id = k.sch_user_id
      WHERE k.case_type=? AND k.stage=? ${all ? '' : 'AND k.sch_user_id=?'} ORDER BY k.id`,
    [await nm('CASE_TYPE', 'PAID_REPAIR'), await nm('CASE_STAGE', 'PENDING_QUOTATION'), ...(all ? [] : [user.id])]
  );
  return rows;
}

export async function listQuotes(user: AuthUser, status?: string) {
  if (!canQuote(user) && !canPo(user) && !can(user, 'quotes', 'view')) throw new AppError(403, 'Not allowed');
  const all = user.isAdmin || !!user.objects['quotes']?.viewAll || canPo(user) || user.profileName?.startsWith('Call Centre');
  const where: string[] = [];
  const args: unknown[] = [];
  if (status) { where.push('q.status=?'); args.push(status); }
  if (!all) { where.push('(k.sch_user_id=? OR q.created_by_user_id=?)'); args.push(user.id, user.id); }
  const [rows] = await masterDb.query(`${QUOTE_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY q.id DESC LIMIT 300`, args);
  return rows;
}

export async function getQuote(id: number, user: AuthUser) {
  const q: any = await one(`${QUOTE_SQL} WHERE q.id=?`, [id]);
  if (!q) throw new AppError(404, 'Quote not found');
  const approver = await one(`SELECT 1 FROM workflow_instances WHERE object_type='quotes' AND object_id=? AND current_assignee_user_id=?`, [id, user.id]);
  if (!canQuote(user) && !canPo(user) && !approver && !can(user, 'quotes', 'view')) throw new AppError(403, 'Not allowed');
  const [lines] = await masterDb.query('SELECT * FROM quote_lines WHERE quote_id=? ORDER BY line_no', [id]);
  const request = await one(
    `SELECT i.id, i.status, i.current_stage, i.round_no, i.initiated_by, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS waiting_with
       FROM workflow_instances i LEFT JOIN users u ON u.id = i.current_assignee_user_id
      WHERE i.workflow_code='PAID_REPAIR_QUOTE' AND i.object_id=? ORDER BY i.id DESC LIMIT 1`, [id]);
  const [timeline] = await masterDb.query("SELECT * FROM approval_history WHERE object_type='quotes' AND object_id=? ORDER BY id", [id]);
  return { ...q, lines, request, timeline };
}

/** Price of a product: entry in the chosen (or standard) price book, else the product list price */
export async function priceOf(conn: Db, productId: number, priceBookId: number | null) {
  const e = await one(
    `SELECT e.unit_price, e.tax_percent FROM price_book_entries e JOIN price_books b ON b.id = e.price_book_id
      WHERE e.product_id=? AND e.is_active=1 AND (b.id=? OR (? IS NULL AND b.is_standard=1)) ORDER BY (b.id <=> ?) DESC LIMIT 1`,
    [productId, priceBookId, priceBookId, priceBookId], conn);
  if (e) return { unit_price: Number(e.unit_price), tax_percent: Number(e.tax_percent) };
  const p = await one('SELECT price FROM products WHERE id=?', [productId], conn);
  return { unit_price: Number(p?.price || 0), tax_percent: 18 };
}

export async function priceLookup(partCode: string, priceBookId: number | null) {
  const p = await one('SELECT id, part_code, product_description FROM products WHERE part_code=?', [partCode]);
  if (!p) throw new AppError(404, `Part code "${partCode}" is not in the product master`);
  return { ...p, ...(await priceOf(masterDb, p.id, priceBookId)) };
}

// ---------------------------------------------------------------- 7.2 make / change the quote

export async function saveQuote(caseId: number, body: any, user: AuthUser) {
  if (!canQuote(user)) throw new AppError(403, 'Only Call Centre / SCH can prepare quotes');
  const lines: any[] = Array.isArray(body?.lines) ? body.lines : [];
  if (!lines.length) throw new AppError(400, 'Add at least one line');
  const priceBookId = body?.price_book_id ? Number(body.price_book_id) : null;
  return approvals.inTx(async (conn) => {
    const k = await one('SELECT * FROM cases WHERE id=? FOR UPDATE', [caseId], conn);
    if (!k) throw new AppError(404, 'Case not found');
    if (k.case_type !== (await nm('CASE_TYPE', 'PAID_REPAIR'))) throw new AppError(400, 'Quotes are only for Paid Repair cases');
    if (k.stage !== (await nm('CASE_STAGE', 'PENDING_QUOTATION'))) throw new AppError(400, `The case is at stage "${k.stage}" – the quote can't be changed`);
    if (priceBookId && !(await one('SELECT id FROM price_books WHERE id=? AND is_active=1', [priceBookId], conn))) throw new AppError(400, 'Price book not found');
    const by = who(user);

    // opportunity: one per case
    let opp = await one('SELECT * FROM opportunities WHERE case_id=? ORDER BY id DESC LIMIT 1', [caseId], conn);
    if (!opp) {
      const [r]: any = await conn.query(
        `INSERT INTO opportunities (opportunity_number, case_id, opportunity_name, stage, status, account_id, circle_id, sch_user_id, created_by_user_id)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [generateSerial('OPP'), caseId, `Paid repair – case ${k.case_number}`, await nm('OPPORTUNITY_STAGE', 'PROPOSAL_PRICE_QUOTE'),
         await nm('OPPORTUNITY_STATUS', 'OPEN'), k.account_id, k.circle_id, k.sch_user_id, user.id]
      );
      opp = await one('SELECT * FROM opportunities WHERE id=?', [r.insertId], conn);
      await addCaseHistory(conn, caseId, 'opportunity', null, opp.opportunity_number, by, 'Opportunity created');
    }

    // quote: change the open one, or make a new one
    let q = body?.quote_id ? await one('SELECT * FROM quotes WHERE id=? AND case_id=? FOR UPDATE', [body.quote_id, caseId], conn) : null;
    if (body?.quote_id && !q) throw new AppError(404, 'Quote not found on this case');
    if (!q) q = await one('SELECT * FROM quotes WHERE case_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE', [caseId], conn);
    const editable = await Promise.all(EDITABLE.map((c) => nm('QUOTE_STATUS', c)));
    if (q && !editable.includes(q.status)) throw new AppError(400, `The quote is "${q.status}" and can't be changed now`);

    // price every line
    const priced: any[] = [];
    let sub = 0;
    let tax = 0;
    for (const [i, l] of lines.entries()) {
      const qty = Number(l.quantity || 1);
      if (!(qty > 0)) throw new AppError(400, `Line ${i + 1}: quantity must be more than 0`);
      const typeCode = String(l.line_type || 'PART').toUpperCase();
      if (!(await lovLabel('QUOTE_LINE_TYPE', typeCode, ''))) throw new AppError(400, `Line ${i + 1}: unknown line type`);
      let product: any = null;
      let price = { unit_price: Number(l.unit_price || 0), tax_percent: l.tax_percent != null && l.tax_percent !== '' ? Number(l.tax_percent) : 18 };
      if (typeCode === 'PART') {
        product = await one('SELECT id, part_code, product_description FROM products WHERE part_code=?', [String(l.part_code || '').trim()], conn);
        if (!product) throw new AppError(400, `Line ${i + 1}: part code "${l.part_code || ''}" is not in the product master`);
        const pb = await priceOf(conn, product.id, priceBookId);
        price = {
          unit_price: l.unit_price != null && l.unit_price !== '' ? Number(l.unit_price) : pb.unit_price,
          tax_percent: l.tax_percent != null && l.tax_percent !== '' ? Number(l.tax_percent) : pb.tax_percent,
        };
      } else if (!String(l.description || '').trim()) {
        throw new AppError(400, `Line ${i + 1}: describe the service / travel line`);
      }
      if (!(price.unit_price >= 0) || !(price.tax_percent >= 0 && price.tax_percent <= 100)) throw new AppError(400, `Line ${i + 1}: check price and tax`);
      const amount = money(qty * price.unit_price);
      const taxAmt = money((amount * price.tax_percent) / 100);
      sub += amount;
      tax += taxAmt;
      priced.push([i + 1, product?.id || null, product?.part_code || null, l.description || product?.product_description || null,
        typeCode, qty, price.unit_price, price.tax_percent, amount, taxAmt]);
    }
    sub = money(sub);
    tax = money(tax);
    const validUntil = body?.valid_until || null;
    if (validUntil && validUntil < today()) throw new AppError(400, 'Valid-until date is in the past');

    if (!q) {
      const [r]: any = await conn.query(
        `INSERT INTO quotes (quote_number, case_id, opportunity_id, quote_date, amount, sub_total, tax_total, status, remarks, price_book_id, template_id,
                             valid_until, circle_id, created_by_user_id)
         VALUES (?,?,?,CURDATE(),?,?,?,?,?,?,?,?,?,?)`,
        [generateSerial('QT'), caseId, opp.id, money(sub + tax), sub, tax, await nm('QUOTE_STATUS', 'DRAFT'), body?.remarks || null,
         priceBookId, body?.template_id || null, validUntil, k.circle_id, user.id]
      );
      q = await one('SELECT * FROM quotes WHERE id=?', [r.insertId], conn);
      await addCaseHistory(conn, caseId, 'quote', null, q.quote_number, by, 'Quote created');
    } else {
      await conn.query(
        `UPDATE quotes SET amount=?, sub_total=?, tax_total=?, remarks=?, price_book_id=?, template_id=?, valid_until=?, quote_date=CURDATE() WHERE id=?`,
        [money(sub + tax), sub, tax, body?.remarks ?? q.remarks, priceBookId, body?.template_id || q.template_id, validUntil, q.id]
      );
      await conn.query('DELETE FROM quote_lines WHERE quote_id=?', [q.id]);
    }
    for (const p of priced) {
      await conn.query(
        `INSERT INTO quote_lines (quote_id, line_no, product_id, part_code, description, line_type, quantity, unit_price, tax_percent, line_amount, tax_amount)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [q.id, ...p]);
    }
    await conn.query('UPDATE opportunities SET amount=? WHERE id=?', [money(sub + tax), opp.id]);
    return { id: q.id, quote_number: q.quote_number, total: money(sub + tax), sub_total: sub, tax_total: tax };
  });
}

/** 7.3 – send the quote for approval (Store → Commercial); after a rejection this resubmits it */
export async function submitQuote(id: number, remarks: string, user: AuthUser) {
  if (!canQuote(user)) throw new AppError(403, 'Only Call Centre / SCH can submit quotes');
  return approvals.inTx(async (conn) => {
    const q = await one('SELECT * FROM quotes WHERE id=? FOR UPDATE', [id], conn);
    if (!q) throw new AppError(404, 'Quote not found');
    const editable = await Promise.all(EDITABLE.map((c) => nm('QUOTE_STATUS', c)));
    if (!editable.includes(q.status)) throw new AppError(400, `A "${q.status}" quote can't be submitted`);
    const n = await one('SELECT COUNT(*) AS n FROM quote_lines WHERE quote_id=?', [id], conn);
    if (!Number(n?.n)) throw new AppError(400, 'The quote has no lines');
    const last = await approvals.latestFor(conn, 'PAID_REPAIR_QUOTE', id);
    const rejected = [await nm('APPROVAL_STATUS', 'REJECTED'), await nm('APPROVAL_STATUS', 'SENT_BACK')];
    let r: any;
    if (last && rejected.includes(last.status) && (Number(last.initiated_by) === user.id || user.isAdmin)) {
      r = await approvals.resubmit(conn, last.id, remarks || 'Quote changed and resubmitted', user);
    } else {
      r = await approvals.start(conn, 'PAID_REPAIR_QUOTE', id, user, remarks || undefined);
    }
    await addCaseHistory(conn, q.case_id, 'quote_status', q.status, await nm('QUOTE_STATUS', 'SUBMITTED_FOR_APPROVAL'), who(user), `Quote ${q.quote_number} sent for approval`);
    return { ok: true, ...r };
  });
}

/** Approved by Commercial → tell CC and SCH to send it to the customer */
approvals.onFinish('PAID_REPAIR_QUOTE', async (conn, inst, outcome, by) => {
  const q = await one('SELECT * FROM quotes WHERE id=?', [inst.object_id], conn);
  if (!q || !q.case_id) return;
  const k = await one('SELECT case_number, sch_user_id FROM cases WHERE id=?', [q.case_id], conn);
  await addCaseHistory(conn, q.case_id, 'quote_status', null, q.status, by, outcome === 'APPROVED' ? 'Quote approved' : 'Quote rejected');
  if (outcome === 'APPROVED') {
    // Messages sheet: "Quotation Approval (separately to CC)"
    await messages.send(conn, 'QUOTE_APPROVED', [q.created_by_user_id, k?.sch_user_id], { record: q.quote_number, case_number: k?.case_number }, { type: 'quotes', id: q.id }, '/m/paid_repair');
  } else if (k?.sch_user_id && Number(k.sch_user_id) !== Number(q.created_by_user_id)) {
    await notify(conn, k.sch_user_id, `Quote rejected – ${q.quote_number}`, `Case ${k?.case_number}: change the quote with Call Centre and resubmit.`, 'quotes', q.id);
  }
});

// ---------------------------------------------------------------- 7.5 send to customer

function quoteHtml(q: any, lines: any[], terms: string | null) {
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
  const rows = lines.map((l) => `<tr><td>${l.line_no}</td><td>${esc(l.part_code || '')}</td><td>${esc(l.description || '')}</td>
    <td class="r">${Number(l.quantity)}</td><td class="r">${Number(l.unit_price).toFixed(2)}</td><td class="r">${Number(l.tax_percent).toFixed(2)}%</td>
    <td class="r">${(Number(l.line_amount) + Number(l.tax_amount)).toFixed(2)}</td></tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Quotation ${esc(q.quote_number)}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;margin:24px;color:#111}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:12px}
td,th{border:1px solid #999;padding:5px;text-align:left}.r{text-align:right}.meta td{border:none;padding:2px 8px 2px 0}.tot td{border:none}.terms{margin-top:16px;white-space:pre-wrap}
@media print{button{display:none}}</style></head><body>
<button onclick="window.print()">Print / Save as PDF</button>
<h1>Quotation ${esc(q.quote_number)}</h1>
<table class="meta"><tr><td><b>Date</b></td><td>${esc(q.quote_date)}</td><td><b>Valid until</b></td><td>${esc(q.valid_until || '—')}</td></tr>
<tr><td><b>Customer</b></td><td>${esc(q.account_name)}</td><td><b>Case</b></td><td>${esc(q.case_number)}</td></tr>
<tr><td><b>Site</b></td><td>${esc(q.site_code)} ${esc(q.site_name)}</td><td><b>Asset</b></td><td>${esc(q.asset_serial_no)}</td></tr></table>
<table><thead><tr><th>#</th><th>Part code</th><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Tax</th><th class="r">Amount</th></tr></thead>
<tbody>${rows}</tbody></table>
<table class="tot"><tr><td class="r"><b>Sub total</b> ${Number(q.sub_total || 0).toFixed(2)} &nbsp; <b>Tax</b> ${Number(q.tax_total || 0).toFixed(2)} &nbsp;
<b>Total</b> ${Number(q.amount || 0).toFixed(2)}</td></tr></table>
${terms ? `<div class="terms"><b>Terms and conditions</b>\n${esc(terms)}</div>` : ''}
</body></html>`;
}

export async function quoteDocument(id: number, user: AuthUser) {
  const q = await getQuote(id, user);
  const t = q.template_id ? await one('SELECT terms_and_conditions FROM quote_templates WHERE id=?', [q.template_id])
    : await one('SELECT terms_and_conditions FROM quote_templates WHERE is_active=1 ORDER BY id LIMIT 1', []);
  return quoteHtml(q, q.lines, t?.terms_and_conditions || null);
}

export async function sendQuote(id: number, body: any, user: AuthUser) {
  if (!canQuote(user)) throw new AppError(403, 'Only Call Centre / SCH can send quotes');
  const email = String(body?.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(400, 'Enter the customer e-mail address');
  return approvals.inTx(async (conn) => {
    const q = await one('SELECT * FROM quotes WHERE id=? FOR UPDATE', [id], conn);
    if (!q) throw new AppError(404, 'Quote not found');
    if (q.status !== (await nm('QUOTE_STATUS', 'APPROVED_BY_COMMERCIAL'))) throw new AppError(400, 'Only a quote approved by Commercial can be sent');
    const full: any = await one(`${QUOTE_SQL} WHERE q.id=?`, [id], conn);
    const [lines]: any = await conn.query('SELECT * FROM quote_lines WHERE quote_id=? ORDER BY line_no', [id]);
    const t = await one('SELECT terms_and_conditions FROM quote_templates WHERE is_active=1 ORDER BY id LIMIT 1', [], conn);
    // Quotation e-mail (DCT – Messages Templates: "Work order request for <Quote no>")
    const subject = `Work order request for ${q.quote_number}`;
    const text = `Dear Sir/Ma'am,\n\nPlease find the attached Quotation for complaint site: ${full.site_code || ''} ${full.site_name || ''} (case ${full.case_number}).\n` +
      `Total amount: ${Number(q.amount).toFixed(2)} (incl. tax).\n\nKindly share the work order / PO to proceed.\n\n` +
      `Thank you for your continued patronage of the products and services from Exicom Tele-Systems Ltd.`;
    await conn.query(
      `INSERT INTO message_outbox (channel, to_address, subject, body, template_code, object_type, object_id, created_by_user_id) VALUES ('EMAIL',?,?,?,?,?,?,?)`,
      [email, subject, `${text}\n\n---\n${quoteHtml(full, lines, t?.terms_and_conditions || null)}`, 'QUOTATION', 'quotes', id, user.id]
    );
    const sent = await nm('QUOTE_STATUS', 'QUOTE_SENT');
    await conn.query('UPDATE quotes SET status=?, sent_at=NOW(), sent_to_email=?, sent_by_user_id=? WHERE id=?', [sent, email, user.id, id]);
    await setStage(conn, q.case_id, 'IN_PROCESS', 'QUOTE_SENT', who(user), `Quote ${q.quote_number} sent to ${email}`);
    const k = await one('SELECT case_number, sch_user_id FROM cases WHERE id=?', [q.case_id], conn);
    await notify(conn, k?.sch_user_id, `Follow up for PO – case ${k?.case_number}`, `Quote ${q.quote_number} was sent to the customer. Follow up for the work order.`, 'quotes', id);
    await recordAudit('QUOTE_SENT', 'quotes', id, who(user), null, { email });
    return { ok: true, status: sent };
  });
}

// ---------------------------------------------------------------- 7.7 / 7.8 PO received or not

export async function receivePo(id: number, body: any, user: AuthUser) {
  if (!canPo(user)) throw new AppError(403, 'Only Commercial can enter the PO');
  const po = String(body?.po_number || '').trim();
  const date = String(body?.po_date || '').trim();
  if (!po) throw new AppError(400, 'Enter the PO number');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError(400, 'Enter the PO date');
  if (date > today()) throw new AppError(400, 'The PO date cannot be in the future');
  return approvals.inTx(async (conn) => {
    const q = await one('SELECT * FROM quotes WHERE id=? FOR UPDATE', [id], conn);
    if (!q) throw new AppError(404, 'Quote not found');
    if (q.status !== (await nm('QUOTE_STATUS', 'QUOTE_SENT'))) throw new AppError(400, 'The PO can be entered only on a quote sent to the customer');
    if (q.quote_date && date < String(q.quote_date).slice(0, 10)) throw new AppError(400, 'The PO date is before the quote date');
    const dup = await one('SELECT opportunity_number FROM opportunities WHERE customer_po_number=? AND id<>?', [po, q.opportunity_id], conn);
    if (dup) throw new AppError(400, `PO ${po} is already used on ${dup.opportunity_number}`);
    const by = who(user);
    await conn.query(
      `UPDATE opportunities SET stage=?, status=?, customer_po_number=?, customer_po_date=?, po_amount=?, closed_at=NOW(), closed_by_user_id=? WHERE id=?`,
      [await nm('OPPORTUNITY_STAGE', 'CLOSED_WON'), await nm('OPPORTUNITY_STATUS', 'WON'), po, date, body?.po_amount ? Number(body.po_amount) : null, user.id, q.opportunity_id]
    );
    await conn.query('UPDATE quotes SET status=? WHERE id=?', [await nm('QUOTE_STATUS', 'WORK_ORDER_RECEIVED'), id]);
    await setStage(conn, q.case_id, 'IN_PROCESS', 'WORK_ORDER_RECEIVED', by, `PO ${po} dated ${date}`);
    const visit = await createVisitForCase(conn, q.case_id, by, { createdBy: user.id });
    const k = await one('SELECT case_number, sch_user_id, created_by_user_id FROM cases WHERE id=?', [q.case_id], conn);
    for (const uid of new Set([k?.sch_user_id, k?.created_by_user_id, q.created_by_user_id].filter(Boolean).map(Number))) {
      await notify(conn, uid, `Work order received – case ${k?.case_number}`, `PO ${po}. Visit ${visit.appointment_number} created.`, 'cases', q.case_id);
    }
    await recordAudit('PO_RECEIVED', 'quotes', id, by, null, { po, date });
    return { ok: true, visit };
  });
}

export async function markLost(id: number, body: any, user: AuthUser) {
  if (!canPo(user)) throw new AppError(403, 'Only Commercial can close the quote as lost');
  const reasonCode = String(body?.reason || '').toUpperCase();
  const reason = await lovLabel('OPP_LOST_REASON', reasonCode, '');
  if (!reason) throw new AppError(400, 'Choose why the work order was not received');
  const remarks = String(body?.remarks || '').trim();
  return approvals.inTx(async (conn) => {
    const q = await one('SELECT * FROM quotes WHERE id=? FOR UPDATE', [id], conn);
    if (!q) throw new AppError(404, 'Quote not found');
    if (q.status !== (await nm('QUOTE_STATUS', 'QUOTE_SENT'))) throw new AppError(400, 'Only a quote sent to the customer can be closed as lost');
    const by = who(user);
    const text = remarks ? `${reason} – ${remarks}` : reason;
    await conn.query('UPDATE opportunities SET stage=?, status=?, lost_reason=?, closed_at=NOW(), closed_by_user_id=? WHERE id=?',
      [await nm('OPPORTUNITY_STAGE', 'CLOSED_LOST'), await nm('OPPORTUNITY_STATUS', 'LOST'), text, user.id, q.opportunity_id]);
    await conn.query('UPDATE quotes SET status=? WHERE id=?', [await nm('QUOTE_STATUS', 'WORK_ORDER_NOT_RECEIVED'), id]);
    await setStage(conn, q.case_id, 'REJECTED', 'REJECTED', by, `Work order not received: ${text}`);
    await conn.query('UPDATE cases SET closed_at=NOW() WHERE id=?', [q.case_id]);
    const k = await one('SELECT case_number, sch_user_id FROM cases WHERE id=?', [q.case_id], conn);
    await notify(conn, k?.sch_user_id, `Work order not received – case ${k?.case_number}`, text, 'cases', q.case_id);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- 7.6 PO follow-up reminders (45 / 60 days)

export async function poReminders(): Promise<number> {
  const sent = await nm('QUOTE_STATUS', 'QUOTE_SENT');
  let n = 0;
  for (const [days, col, final] of [[45, 'reminder45_at', false], [60, 'reminder60_at', true]] as const) {
    const [rows]: any = await masterDb.query(
      `SELECT q.id, q.quote_number, q.case_id, k.case_number, k.sch_user_id FROM quotes q JOIN cases k ON k.id = q.case_id
        WHERE q.status=? AND q.sent_at <= DATE_SUB(NOW(), INTERVAL ? DAY) AND q.${col} IS NULL`, [sent, days]);
    for (const r of rows) {
      await notify(masterDb, r.sch_user_id, `${final ? 'Final reminder' : 'Reminder'}: PO pending ${days} days – case ${r.case_number}`,
        `Quote ${r.quote_number} was sent ${days} days ago and no work order is in yet. ${final ? 'Close it as lost if the customer will not order.' : 'Please follow up.'}`,
        'quotes', r.id);
      if (final) {
        for (const uid of await usersWithProfile(masterDb, 'Commercial%')) {
          await notify(masterDb, uid, `PO pending 60 days – case ${r.case_number}`, `Quote ${r.quote_number}: decide Closed Won / Lost.`, 'quotes', r.id);
        }
      }
      await masterDb.query(`UPDATE quotes SET ${col}=NOW() WHERE id=?`, [r.id]);
      n++;
    }
  }
  return n;
}

export async function caseTypeCode(name: string) {
  return lovCode('CASE_TYPE', name);
}
