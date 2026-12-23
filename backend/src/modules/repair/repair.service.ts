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
import * as st from '../inventory/stock.service';
import * as inv from '../inventory/inventory.service';
import * as messages from '../messages/messages.service';
import * as sap from '../sap/sap.service';

/**
 * Phase 10 – Faulty stock and Repair Centre (NRC)
 * 10.1 Return Order: faulty part Engineer → SCH → Main Store (transfer of Faulty stock, receiver confirms)
 * 10.2 Customer material IN / OUT (not company stock) – formats from the Repair Module Requirements
 * 10.3 Service Order: Main Store → NRC; each faulty serial received at NRC becomes a repair job
 * 10.4 Central NRC login assigns jobs to repair engineers (or repairs itself)
 * 10.5–10.9 Repair: fault found (Problem Master), resolution, date, parts used by board position (BOM), result OK / BER / Scrap
 * 10.10 Quality check (heat run) for OK items; OK → "Refurbished"
 * 10.11 NRC corrects the status before sending back
 * 10.12 Send back NRC → Main Store (stock arrives when Main Store confirms)
 * 10.13 BER re-issue with management approval → item becomes Faulty again
 * 10.14 Yearly scrapping with approval
 * 10.15 Main Store faulty list, NRC faulty + repaired list
 */

type Db = PoolConnection | typeof masterDb;
const { one, nm, who } = st;
const inTx = approvals.inTx;

const isNrc = (u: AuthUser) => u.isAdmin || u.profileName === 'Repair Centre (NRC)';
const isStore = (u: AuthUser) => u.isAdmin || u.profileName === 'Main Store (Inventory)';
function mustNrc(u: AuthUser) {
  if (!isNrc(u)) throw new AppError(403, 'Only the Repair Centre (NRC) can do this');
}

async function history(conn: Db, jobId: number, action: string, from: string | null, to: string | null, remarks: string | null, user: AuthUser) {
  await conn.query('INSERT INTO repair_job_history (repair_job_id, action, from_status, to_status, remarks, by_user_id) VALUES (?,?,?,?,?,?)',
    [jobId, action, from, to, remarks, user.id]);
}

// ---------------------------------------------------------------- 10.1 / 10.3 / 10.12 – documents that move faulty or repaired stock

/** Return Order (Engineer → SCH → Main Store): faulty stock goes to the place above */
export async function returnOrder(b: any, user: AuthUser) {
  const from = await st.getPlace(masterDb, Number(b?.from_location_id));
  const to = await st.supplierOf(masterDb, from);
  if (!to) throw new AppError(400, 'This place has no store above it');
  if (!['ENGINEER', 'SCH_STORE'].includes(from.type_code)) throw new AppError(400, 'Return orders go from an engineer or an SCH store');
  const lines = (b?.lines || []).map((l: any) => ({ ...l, stock_status: 'FAULTY' }));
  const r: any = await inv.dispatch({ ...b, to_location_id: to, transfer_kind: 'FAULTY', document_type: 'RETURN_ORDER', lines }, user);
  const people = (await st.peopleOf(masterDb, to)).filter((u: number) => u !== user.id);
  await messages.send(masterDb, 'RETURN_ORDER', people, { record: r.transfer_number, initiator: user.name }, { type: 'stock_transfers', id: r.id }, '/m/inventory');
  return r;
}

/** Service Order (Main Store → NRC) */
export async function serviceOrder(b: any, user: AuthUser) {
  if (!isStore(user)) throw new AppError(403, 'Only Main Store sends service orders');
  const from = await st.getPlace(masterDb, Number(b?.from_location_id || (await st.firstOfType(masterDb, 'MAIN_STORE'))));
  if (from.type_code !== 'MAIN_STORE') throw new AppError(400, 'Service orders go from the Main Store');
  const nrc = Number(b?.to_location_id || (await inTx((c) => st.firstOfType(c, 'NRC'))));
  const lines = (b?.lines || []).map((l: any) => ({ ...l, stock_status: 'FAULTY' }));
  return inv.dispatch({ ...b, from_location_id: from.id, to_location_id: nrc, transfer_kind: 'FAULTY', document_type: 'SERVICE_ORDER', lines }, user);
}

/** Faulty serial received at NRC → a repair job. Fault reported comes from the visit where it was taken out. */
inv.onReceived(async (conn, t, line, _qty, user) => {
  const place = await st.getPlace(conn, t.to_location_id);
  const faulty = [String(line.stock_status).toUpperCase(), String(line.stock_status)].includes('FAULTY') || line.stock_status === (await nm('STOCK_STATUS', 'FAULTY'));
  if (place.type_code !== 'NRC' || !faulty || !line.serial_no) return;
  const open = await one('SELECT id FROM repair_jobs WHERE product_id=? AND serial_no=? AND status NOT IN (?,?)',
    [line.product_id, line.serial_no, await nm('REPAIR_JOB_STATUS', 'SENT_BACK'), await nm('REPAIR_JOB_STATUS', 'RETURNED_TO_CUSTOMER')], conn);
  if (open) return;
  const came = await one(
    `SELECT t.case_id, k.description, k.subject, k.account_id, k.circle_id FROM inventory_transactions t JOIN cases k ON k.id = t.case_id
      WHERE t.product_id=? AND t.serial_no=? AND t.transaction_type=? ORDER BY t.id DESC LIMIT 1`,
    [line.product_id, line.serial_no, await nm('STOCK_TXN_TYPE', 'FAULTY_IN')], conn);
  const [r]: any = await conn.query(
    `INSERT INTO repair_jobs (job_number, source, product_id, serial_no, location_id, case_id, account_id, circle_id, fault_reported, received_at, status)
     VALUES (?,?,?,?,?,?,?,?,?,NOW(),?)`,
    [generateSerial('RJ'), 'FIELD', line.product_id, line.serial_no, place.id, came?.case_id || null, came?.account_id || null, came?.circle_id || null,
     came ? came.description || came.subject : null, await nm('REPAIR_JOB_STATUS', 'PENDING')]);
  await conn.query("UPDATE stock_serials SET source='FIELD' WHERE product_id=? AND serial_no=?", [line.product_id, line.serial_no]);
  await history(conn, r.insertId, 'Received at NRC', null, await nm('REPAIR_JOB_STATUS', 'PENDING'), `Service order ${t.transfer_number}`, user);
});

// ---------------------------------------------------------------- 10.2 customer material IN / OUT

export async function customerIn(b: any, user: AuthUser) {
  if (!isNrc(user) && !isStore(user)) throw new AppError(403, 'Only NRC / Main Store enter customer material');
  const req = ['customer_name', 'challan_number', 'challan_date', 'part_code', 'serial_no'];
  for (const f of req) if (!String(b?.[f] || '').trim()) throw new AppError(400, `Fill ${f.replace(/_/g, ' ')}`);
  if (b.challan_date > localToday()) throw new AppError(400, 'Challan date cannot be in the future');
  return inTx(async (conn) => {
    const prod = await st.productByCode(conn, b.part_code);
    const placeId = Number(b.location_id || (await st.firstOfType(conn, 'NRC')));
    const place = await st.getPlace(conn, placeId);
    if (!['NRC', 'MAIN_STORE'].includes(place.type_code)) throw new AppError(400, 'Customer material is received at NRC or Main Store');
    const open = await one('SELECT item_number FROM customer_inventory WHERE product_part_code=? AND product_serial_number=? AND COALESCE(returned,0)=0',
      [prod.part_code, b.serial_no], conn);
    if (open) throw new AppError(400, `Serial ${b.serial_no} is already in as ${open.item_number}`);
    const circle = b.circle_id ? await one('SELECT circle_name FROM circles WHERE id=?', [b.circle_id], conn) : null;
    const acct = b.account_id ? await one('SELECT account_name FROM accounts WHERE id=?', [b.account_id], conn) : null;
    const itemNo = generateSerial('CI');
    const [r]: any = await conn.query(
      `INSERT INTO customer_inventory (item_number, lot_no, customer_name, account_id, circle_name, circle_id, challan_number, challan_date, docket_number,
         product_part_code, product_id, product_description, product_serial_number, product_type, product_state, receive_date, warranty_status, remarks,
         fault_reported, location_id, returned, created_by_user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Faulty',CURDATE(),?,?,?,?,0,?)`,
      [itemNo, b.lot_no || null, acct?.account_name || b.customer_name, b.account_id || null, circle?.circle_name || b.circle_name || null, b.circle_id || null,
       b.challan_number, b.challan_date, b.docket_number || null, prod.part_code, prod.id, prod.product_description, b.serial_no, b.product_type || null,
       b.warranty_status || null, b.remarks || null, b.fault_reported || null, place.id, user.id]);
    let job: any = null;
    if (place.type_code === 'NRC') {
      const [j]: any = await conn.query(
        `INSERT INTO repair_jobs (job_number, source, product_id, serial_no, customer_item_id, location_id, account_id, circle_id, fault_reported, received_at, status)
         VALUES (?,?,?,?,?,?,?,?,?,NOW(),?)`,
        [generateSerial('RJ'), 'CUSTOMER', prod.id, b.serial_no, r.insertId, place.id, b.account_id || null, b.circle_id || null, b.fault_reported || null,
         await nm('REPAIR_JOB_STATUS', 'PENDING')]);
      await history(conn, j.insertId, 'Customer material in', null, await nm('REPAIR_JOB_STATUS', 'PENDING'), `Challan ${b.challan_number}`, user);
      job = { id: j.insertId };
    }
    return { id: r.insertId, item_number: itemNo, job };
  });
}

export async function customerOut(id: number, b: any, user: AuthUser) {
  if (!isNrc(user) && !isStore(user)) throw new AppError(403, 'Not allowed');
  for (const f of ['dispatch_date', 'dispatch_challan_no']) if (!String(b?.[f] || '').trim()) throw new AppError(400, `Fill ${f.replace(/_/g, ' ')}`);
  if (b.dispatch_date > localToday()) throw new AppError(400, 'Dispatch date cannot be in the future');
  return inTx(async (conn) => {
    const c = await one('SELECT * FROM customer_inventory WHERE id=? FOR UPDATE', [id], conn);
    if (!c) throw new AppError(404, 'Customer item not found');
    if (Number(c.returned)) throw new AppError(400, 'Already sent back to the customer');
    const job = await one('SELECT * FROM repair_jobs WHERE customer_item_id=? ORDER BY id DESC LIMIT 1', [id], conn);
    if (job && !job.final_status) throw new AppError(400, 'Finish the repair (and QC) before sending it back');
    await conn.query(
      `UPDATE customer_inventory SET returned=1, return_date=?, dispatch_date=?, dispatch_challan_no=?, dispatch_docket_no=?, product_state=?, dispatched_by_user_id=? WHERE id=?`,
      [b.dispatch_date, b.dispatch_date, b.dispatch_challan_no, b.dispatch_docket_no || null, job?.final_status || c.product_state, user.id, id]);
    if (job) {
      const to = await nm('REPAIR_JOB_STATUS', 'RETURNED_TO_CUSTOMER');
      await conn.query('UPDATE repair_jobs SET status=? WHERE id=?', [to, job.id]);
      await history(conn, job.id, 'Returned to customer', job.status, to, `Challan ${b.dispatch_challan_no}`, user);
    }
    return { ok: true };
  });
}

export async function customerItems(user: AuthUser, open: boolean) {
  if (!isNrc(user) && !isStore(user)) throw new AppError(403, 'Not allowed');
  const [rows] = await masterDb.query(
    `SELECT c.*, j.job_number, j.status AS job_status, j.final_status FROM customer_inventory c
       LEFT JOIN repair_jobs j ON j.customer_item_id = c.id ${open ? 'WHERE COALESCE(c.returned,0)=0' : ''} ORDER BY c.id DESC LIMIT 500`);
  return rows;
}

// ---------------------------------------------------------------- 10.4 – 10.11 repair jobs

const JOB_SQL = `
  SELECT j.*, p.part_code, p.product_description, ac.account_name, c.circle_name, k.case_number, l.name AS place_name,
         TRIM(CONCAT_WS(' ', a.first_name, a.last_name)) AS assigned_name, TRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS repair_engineer_name,
         pca.product_description AS pca_description
    FROM repair_jobs j JOIN products p ON p.id = j.product_id LEFT JOIN accounts ac ON ac.id = j.account_id LEFT JOIN circles c ON c.id = j.circle_id
    LEFT JOIN cases k ON k.id = j.case_id LEFT JOIN locations l ON l.id = j.location_id LEFT JOIN users a ON a.id = j.assigned_user_id
    LEFT JOIN users e ON e.id = j.repair_engineer_user_id LEFT JOIN products pca ON pca.part_code = j.pca_part_code`;

/** 10.15 NRC list: faulty received + repaired. A repair engineer (not central) sees own jobs. */
export async function jobs(user: AuthUser, view: 'pending' | 'repaired' | 'all') {
  if (!isNrc(user) && !isStore(user)) throw new AppError(403, 'Not allowed');
  const where: string[] = [];
  const args: unknown[] = [];
  const pend = [await nm('REPAIR_JOB_STATUS', 'PENDING'), await nm('REPAIR_JOB_STATUS', 'ASSIGNED'), await nm('REPAIR_JOB_STATUS', 'AWAITING_QC')];
  if (view === 'pending') { where.push('j.status IN (?)'); args.push(pend); }
  if (view === 'repaired') { where.push('j.status NOT IN (?)'); args.push(pend); }
  const central = user.isAdmin || isStore(user) || !!user.objects['repair_jobs']?.viewAll;
  if (!central) { where.push('(j.assigned_user_id IS NULL OR j.assigned_user_id=?)'); args.push(user.id); }
  const [rows] = await masterDb.query(`${JOB_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY j.received_at, j.id LIMIT 500`, args);
  return rows;
}

export async function getJob(id: number, user: AuthUser) {
  if (!isNrc(user) && !isStore(user)) throw new AppError(403, 'Not allowed');
  const j: any = await one(`${JOB_SQL} WHERE j.id=?`, [id]);
  if (!j) throw new AppError(404, 'Repair job not found');
  const [parts] = await masterDb.query(
    `SELECT r.*, p.part_code, p.product_description FROM repair_job_parts r JOIN products p ON p.id = r.component_product_id WHERE r.repair_job_id=? ORDER BY r.id`, [id]);
  const [hist] = await masterDb.query(
    `SELECT h.*, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS by_name FROM repair_job_history h LEFT JOIN users u ON u.id = h.by_user_id WHERE h.repair_job_id=? ORDER BY h.id`, [id]);
  const [bom] = await masterDb.query(
    `SELECT b.board_position, b.qty, p.part_code, p.product_description FROM product_bom b JOIN products p ON p.id = b.component_product_id WHERE b.product_id=? ORDER BY b.board_position, p.part_code`,
    [j.product_id]);
  const [engineers] = await masterDb.query(
    `SELECT u.id, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name FROM users u JOIN user_profiles p ON p.id = u.profile_id
      WHERE p.name='Repair Centre (NRC)' AND u.is_active=1 ORDER BY name`);
  return { ...j, parts, history: hist, bom, engineers };
}

async function lockJob(conn: Db, id: number) {
  const j = await one('SELECT * FROM repair_jobs WHERE id=? FOR UPDATE', [id], conn);
  if (!j) throw new AppError(404, 'Repair job not found');
  return j;
}

/** 10.4 central login assigns (or re-assigns) to a repair engineer */
export async function assign(id: number, userId: number, user: AuthUser) {
  mustNrc(user);
  return inTx(async (conn) => {
    const j = await lockJob(conn, id);
    if (![await nm('REPAIR_JOB_STATUS', 'PENDING'), await nm('REPAIR_JOB_STATUS', 'ASSIGNED')].includes(j.status)) throw new AppError(400, `Job is ${j.status}`);
    const eng = await one(`SELECT u.id FROM users u JOIN user_profiles p ON p.id = u.profile_id WHERE u.id=? AND p.name='Repair Centre (NRC)' AND u.is_active=1`, [userId], conn);
    if (!eng) throw new AppError(400, 'Choose a repair engineer (NRC user)');
    const to = await nm('REPAIR_JOB_STATUS', 'ASSIGNED');
    await conn.query('UPDATE repair_jobs SET assigned_user_id=?, assigned_at=NOW(), status=? WHERE id=?', [userId, to, id]);
    await history(conn, id, 'Assigned', j.status, to, null, user);
    await notify(conn, userId, `Repair job ${j.job_number}`, `Serial ${j.serial_no} assigned to you for repair.`, 'repair_jobs', id);
    return { ok: true };
  });
}

/** 10.5 – 10.9 Repair: fault found, resolution, parts used (by board position), result */
export async function repair(id: number, b: any, user: AuthUser) {
  mustNrc(user);
  const result = String(b?.result || '').toUpperCase();
  if (!['OK', 'BER', 'SCRAP'].includes(result)) throw new AppError(400, 'Choose the result: OK, BER or Scrap');
  if (!String(b?.fault_found || '').trim()) throw new AppError(400, 'Choose the fault found');
  if (!String(b?.resolution || '').trim()) throw new AppError(400, 'Write the fix done');
  const date = String(b?.repair_date || localToday());
  if (date > localToday()) throw new AppError(400, 'Repair date cannot be in the future');
  return inTx(async (conn) => {
    const j = await lockJob(conn, id);
    if (![await nm('REPAIR_JOB_STATUS', 'PENDING'), await nm('REPAIR_JOB_STATUS', 'ASSIGNED')].includes(j.status)) throw new AppError(400, `Job is ${j.status}`);
    if (j.assigned_user_id && Number(j.assigned_user_id) !== user.id && !user.isAdmin && b?.repair_engineer_user_id == null) {
      // central login may record for the assigned engineer; an individual engineer only for own jobs
      const central = !!user.objects['repair_jobs']?.viewAll;
      if (!central) throw new AppError(403, 'This job is assigned to another engineer');
    }
    const fault = (await lovLabel('REPAIR_FAULT_SMR', b.fault_found, '')) || (await lovLabel('REPAIR_FAULT_PCA', b.fault_found, ''));
    if (!fault) throw new AppError(400, 'Fault found must be from the Problem Master');
    const sub = b.sub_fault ? await lovLabel('REPAIR_SUB_FAULT', b.sub_fault, '') : null;
    if (b.sub_fault && !sub) throw new AppError(400, 'Unknown sub fault');
    const engineer = Number(b.repair_engineer_user_id || j.assigned_user_id || user.id);
    // parts used in repair come out of NRC stock (oldest first); position must match the BOM when the product has one
    const [bom]: any = await conn.query('SELECT component_product_id, board_position FROM product_bom WHERE product_id=?', [j.product_id]);
    for (const p of Array.isArray(b.parts) ? b.parts : []) {
      if (!String(p?.part_code || '').trim()) continue;
      const comp = await st.productByCode(conn, p.part_code);
      const pos = String(p.board_position || '').toUpperCase() || null;
      if (pos && !(await lovLabel('BOARD_POSITION', pos, ''))) throw new AppError(400, `Unknown board position ${pos}`);
      if (bom.length && !bom.some((x: any) => Number(x.component_product_id) === Number(comp.id) && (!pos || x.board_position === pos))) {
        throw new AppError(400, `${comp.part_code}${pos ? ' at ' + pos : ''} is not in the BOM of this product`);
      }
      await st.takeStock(conn, j.location_id, { type: 'REPAIR_USE', productId: comp.id, qty: Number(p.qty || 1), ref: j.job_number, user });
      await conn.query('INSERT INTO repair_job_parts (repair_job_id, round_no, component_product_id, board_position, qty, used_by_user_id) VALUES (?,?,?,?,?,?)',
        [id, j.round_no, comp.id, pos, Number(p.qty || 1), engineer]);
    }
    const resultName = await nm('REPAIR_RESULT', result);
    // OK goes to quality check; BER / Scrap are final
    const to = await nm('REPAIR_JOB_STATUS', result === 'OK' ? 'AWAITING_QC' : 'DONE');
    await conn.query(
      `UPDATE repair_jobs SET fault_found=?, sub_fault=?, resolution=?, repair_date=?, repair_result=?, repair_engineer_user_id=?, remarks=?, pca_part_code=COALESCE(?, pca_part_code),
              status=?, final_status=?, final_at=? WHERE id=?`,
      [fault, sub, b.resolution, date, resultName, engineer, b.remarks || null, b.pca_part_code || null, to, result === 'OK' ? null : resultName, result === 'OK' ? null : new Date(), id]);
    if (result !== 'OK') await setItemStatus(conn, j, result, user);
    await history(conn, id, `Repaired – ${resultName}`, j.status, to, `${fault}${sub ? ' / ' + sub : ''}: ${b.resolution}`, user);
    await sap.onRepairParts(conn, id, j.round_no); // Phase 15.3
    return { ok: true, status: to };
  });
}

/** Company stock at NRC takes the final condition; OK is tagged Refurbished */
async function setItemStatus(conn: Db, j: any, code: string, user: AuthUser) {
  if (j.source !== 'FIELD') return;
  const s = await one('SELECT id FROM stock_serials WHERE product_id=? AND serial_no=? AND location_id=? FOR UPDATE', [j.product_id, j.serial_no, j.location_id], conn);
  if (!s) throw new AppError(400, `Serial ${j.serial_no} is not in stock at the NRC`);
  await conn.query('UPDATE stock_serials SET stock_status=?, is_refurbished=?, last_txn=? WHERE id=?', [await nm('STOCK_STATUS', code), code === 'OK' ? 1 : 0, 'REPAIR_RESULT', s.id]);
  await conn.query(
    `INSERT INTO inventory_transactions (transaction_number, transaction_type, product_id, product_item_reference, from_location_id, to_location_id, quantity, transaction_at,
       reference_document, remarks, stock_status, serial_no, created_by_user_id) VALUES (?,?,?,?,?,?,1,NOW(),?,?,?,?,?)`,
    [generateSerial('TXN'), await nm('STOCK_TXN_TYPE', 'REPAIR_RESULT'), j.product_id, j.serial_no, j.location_id, j.location_id, j.job_number,
     code === 'OK' ? 'Refurbished' : null, await nm('STOCK_STATUS', code), j.serial_no, user.id]);
}

/** 10.10 quality check (heat run). Pass → final status (OK = Refurbished); Fail → back to repair (rework) */
export async function qualityCheck(id: number, b: any, user: AuthUser) {
  mustNrc(user);
  const heat = String(b?.heat_run || '').toUpperCase();
  if (!['PASS', 'FAIL'].includes(heat)) throw new AppError(400, 'Choose the heat run result');
  if (heat === 'FAIL' && !String(b?.qc_fault || '').trim()) throw new AppError(400, 'Write the fault seen in the heat run');
  return inTx(async (conn) => {
    const j = await lockJob(conn, id);
    if (j.status !== (await nm('REPAIR_JOB_STATUS', 'AWAITING_QC'))) throw new AppError(400, 'This job is not waiting for QC');
    const heatName = await nm('HEAT_RUN', heat);
    if (heat === 'PASS') {
      const final = String(b.final_status || 'OK').toUpperCase();
      if (!['OK', 'BER', 'SCRAP'].includes(final)) throw new AppError(400, 'Final status must be OK, BER or Scrap');
      const to = await nm('REPAIR_JOB_STATUS', 'DONE');
      const finalName = await nm('REPAIR_RESULT', final);
      await conn.query('UPDATE repair_jobs SET qc_heat_run=?, qc_fault=?, qc_rework=?, qc_by_user_id=?, qc_at=NOW(), final_status=?, final_at=NOW(), status=? WHERE id=?',
        [heatName, b.qc_fault || null, b.qc_rework || null, user.id, finalName, to, id]);
      await setItemStatus(conn, j, final, user);
      await history(conn, id, `QC ${heatName} – ${finalName}${final === 'OK' ? ' (Refurbished)' : ''}`, j.status, to, b.qc_fault || null, user);
      return { ok: true, status: to, final_status: finalName };
    }
    const to = await nm('REPAIR_JOB_STATUS', j.assigned_user_id ? 'ASSIGNED' : 'PENDING');
    await conn.query('UPDATE repair_jobs SET qc_heat_run=?, qc_fault=?, qc_rework=?, qc_by_user_id=?, qc_at=NOW(), repair_result=NULL, round_no=round_no+1, status=? WHERE id=?',
      [heatName, b.qc_fault, b.qc_rework || 'Re-work after heat run failure', user.id, to, id]);
    await history(conn, id, 'QC Fail – back for re-work', j.status, to, b.qc_fault, user);
    if (j.assigned_user_id) await notify(conn, j.assigned_user_id, `Re-work: ${j.job_number}`, `Heat run failed: ${b.qc_fault}`, 'repair_jobs', id);
    return { ok: true, status: to };
  });
}

/** 10.11 NRC corrects the final status before sending the item back */
export async function correct(id: number, b: any, user: AuthUser) {
  mustNrc(user);
  const final = String(b?.final_status || '').toUpperCase();
  if (!['OK', 'BER', 'SCRAP'].includes(final)) throw new AppError(400, 'Final status must be OK, BER or Scrap');
  if (!String(b?.reason || '').trim()) throw new AppError(400, 'Give the reason for the correction');
  return inTx(async (conn) => {
    const j = await lockJob(conn, id);
    if (j.status !== (await nm('REPAIR_JOB_STATUS', 'DONE'))) throw new AppError(400, 'Only a finished job not yet sent back can be corrected');
    const finalName = await nm('REPAIR_RESULT', final);
    await conn.query('UPDATE repair_jobs SET final_status=?, final_at=NOW() WHERE id=?', [finalName, id]);
    await setItemStatus(conn, j, final, user);
    await history(conn, id, `Status corrected ${j.final_status} → ${finalName}`, j.status, j.status, b.reason, user);
    return { ok: true };
  });
}

/** 10.12 send repaired / BER / scrap items back to Main Store (stock arrives when Main Store confirms) */
export async function sendBack(b: any, user: AuthUser) {
  mustNrc(user);
  const ids: number[] = (Array.isArray(b?.job_ids) ? b.job_ids : []).map(Number).filter(Boolean);
  if (!ids.length) throw new AppError(400, 'Choose the items to send back');
  const done = await nm('REPAIR_JOB_STATUS', 'DONE');
  const [jobs]: any = await masterDb.query(`${JOB_SQL} WHERE j.id IN (?)`, [ids]);
  if (jobs.length !== ids.length) throw new AppError(404, 'A job was not found');
  for (const j of jobs) {
    if (j.status !== done) throw new AppError(400, `${j.job_number} is ${j.status}`);
    if (j.source !== 'FIELD') throw new AppError(400, `${j.job_number} is customer material – send it back to the customer`);
  }
  const nrc = Number(jobs[0].location_id);
  if (jobs.some((j: any) => Number(j.location_id) !== nrc)) throw new AppError(400, 'Items must be at the same NRC');
  const main = Number(b.to_location_id || (await st.firstOfType(masterDb, 'MAIN_STORE')));
  const codes: Record<string, string> = { [await nm('REPAIR_RESULT', 'OK')]: 'OK', [await nm('REPAIR_RESULT', 'BER')]: 'BER', [await nm('REPAIR_RESULT', 'SCRAP')]: 'SCRAP' };
  const r: any = await inv.dispatch({
    from_location_id: nrc, to_location_id: main, document_type: 'REPAIRED_RETURN', courier: b.courier, tracking_number: b.tracking_number, remarks: b.remarks,
    lines: jobs.map((j: any) => ({ part_code: j.part_code, qty: 1, serials: [j.serial_no], stock_status: codes[j.final_status] })),
  }, user);
  const sent = await nm('REPAIR_JOB_STATUS', 'SENT_BACK');
  for (const j of jobs) {
    await masterDb.query('UPDATE repair_jobs SET status=?, sent_back_transfer_id=? WHERE id=?', [sent, r.id, j.id]);
    await history(masterDb, j.id, 'Sent back to Main Store', done, sent, `${r.transfer_number} / challan ${r.challan_number}`, user);
  }
  return r;
}

// ---------------------------------------------------------------- 10.15 Main Store faulty list

export async function storeFaulty(user: AuthUser) {
  if (!isStore(user) && !isNrc(user)) throw new AppError(403, 'Not allowed');
  const [places]: any = await masterDb.query('SELECT id FROM locations WHERE location_type=?', [await st.placeTypeName('MAIN_STORE')]);
  const ids = places.map((p: any) => p.id);
  if (!ids.length) return [];
  const good = await nm('STOCK_STATUS', 'OK');
  const [rows] = await masterDb.query(
    `SELECT s.id, s.serial_no, s.stock_status, s.received_at, s.is_refurbished, COALESCE(s.source,'FIELD') AS source, p.part_code, p.product_description, l.name AS place_name, s.location_id,
            (SELECT k.case_number FROM inventory_transactions t JOIN cases k ON k.id = t.case_id WHERE t.product_id = s.product_id AND t.serial_no = s.serial_no AND t.case_id IS NOT NULL ORDER BY t.id DESC LIMIT 1) AS case_number
       FROM stock_serials s JOIN products p ON p.id = s.product_id JOIN locations l ON l.id = s.location_id
      WHERE s.location_id IN (?) AND (s.stock_status<>? OR s.is_refurbished=1) ORDER BY s.stock_status, s.received_at`, [ids, good]);
  const [lots] = await masterDb.query(
    `SELECT p.part_code, p.product_description, x.stock_status, SUM(x.qty) qty, l.name AS place_name FROM stock_lots x JOIN products p ON p.id = x.product_id JOIN locations l ON l.id = x.location_id
      WHERE x.location_id IN (?) AND x.stock_status<>? GROUP BY p.part_code, p.product_description, x.stock_status, l.name`, [ids, good]);
  return { serials: rows, counted: lots };
}

// ---------------------------------------------------------------- 10.13 BER re-issue (management approval)

export async function berReissue(b: any, user: AuthUser) {
  if (!isStore(user)) throw new AppError(403, 'Main Store raises BER re-issue');
  if (!String(b?.reason || '').trim()) throw new AppError(400, 'Give the go-ahead / reason from the inspection team');
  return inTx(async (conn) => {
    const prod = await st.productByCode(conn, b.part_code);
    const s = await one('SELECT id, location_id FROM stock_serials WHERE product_id=? AND serial_no=? AND stock_status=?', [prod.id, b.serial_no, await nm('STOCK_STATUS', 'BER')], conn);
    if (!s) throw new AppError(400, `${prod.part_code} serial ${b.serial_no} is not a BER item in stock`);
    const open = await one('SELECT request_number FROM ber_reissue_requests WHERE product_id=? AND serial_no=? AND status=?', [prod.id, b.serial_no, await nm('APPROVAL_DOC_STATUS', 'PENDING')], conn);
    if (open) throw new AppError(400, `Already asked on ${open.request_number}`);
    const [r]: any = await conn.query(
      'INSERT INTO ber_reissue_requests (request_number, location_id, product_id, serial_no, reason, status, requested_by_user_id) VALUES (?,?,?,?,?,?,?)',
      [generateSerial('BER'), s.location_id, prod.id, b.serial_no, b.reason, await nm('APPROVAL_DOC_STATUS', 'PENDING'), user.id]);
    await approvals.start(conn, 'BER_REISSUE', r.insertId, user, b.reason);
    return { id: r.insertId };
  });
}

approvals.onFinish('BER_REISSUE', async (conn, inst, outcome, _by) => {
  if (outcome !== 'APPROVED') return;
  const r = await one('SELECT * FROM ber_reissue_requests WHERE id=?', [inst.object_id], conn);
  if (!r) return;
  await conn.query('UPDATE stock_serials SET stock_status=?, is_refurbished=0, last_txn=? WHERE product_id=? AND serial_no=? AND location_id=?',
    [await nm('STOCK_STATUS', 'FAULTY'), 'BER_REISSUE', r.product_id, r.serial_no, r.location_id]);
  await conn.query(
    `INSERT INTO inventory_transactions (transaction_number, transaction_type, product_id, product_item_reference, from_location_id, to_location_id, quantity, transaction_at,
       reference_document, stock_status, serial_no, created_by_user_id) VALUES (?,?,?,?,?,?,1,NOW(),?,?,?,?)`,
    [generateSerial('TXN'), await nm('STOCK_TXN_TYPE', 'BER_REISSUE'), r.product_id, r.serial_no, r.location_id, r.location_id, r.request_number,
     await nm('STOCK_STATUS', 'FAULTY'), r.serial_no, r.requested_by_user_id]);
});

// ---------------------------------------------------------------- 10.14 yearly scrapping (approval)

export async function scrapCandidates(user: AuthUser, placeId: number | null) {
  if (!isStore(user)) throw new AppError(403, 'Not allowed');
  const place = placeId || (await st.firstOfType(masterDb, 'MAIN_STORE', false));
  if (!place) return { serials: [], counted: [] };
  const scrap = await nm('STOCK_STATUS', 'SCRAP');
  const [serials] = await masterDb.query(
    `SELECT s.serial_no, p.part_code, p.product_description, p.price, s.received_at FROM stock_serials s JOIN products p ON p.id = s.product_id
      WHERE s.location_id=? AND s.stock_status=? ORDER BY s.received_at`, [place, scrap]);
  const [counted] = await masterDb.query(
    `SELECT p.part_code, p.product_description, p.price, SUM(x.qty) qty FROM stock_lots x JOIN products p ON p.id = x.product_id
      WHERE x.location_id=? AND x.stock_status=? GROUP BY p.part_code, p.product_description, p.price`, [place, scrap]);
  return { location_id: place, serials, counted };
}

export async function createScrapBatch(b: any, user: AuthUser) {
  if (!isStore(user)) throw new AppError(403, 'Main Store raises the yearly scrapping');
  return inTx(async (conn) => {
    const c: any = await scrapCandidates(user, b?.location_id ? Number(b.location_id) : null);
    const items = [...c.serials.map((s: any) => ({ ...s, qty: 1 })), ...c.counted];
    if (!items.length) throw new AppError(400, 'There are no Scrap items in this store');
    const open = await one('SELECT batch_number FROM scrap_batches WHERE location_id=? AND status=?', [c.location_id, await nm('APPROVAL_DOC_STATUS', 'PENDING')], conn);
    if (open) throw new AppError(400, `Batch ${open.batch_number} is still waiting for approval`);
    let total = 0;
    const [r]: any = await conn.query(
      'INSERT INTO scrap_batches (batch_number, location_id, scrap_year, item_count, total_value, status, remarks, created_by_user_id) VALUES (?,?,?,?,0,?,?,?)',
      [generateSerial('SCR'), c.location_id, Number(b?.year || new Date().getFullYear()), items.length, await nm('APPROVAL_DOC_STATUS', 'PENDING'), b?.remarks || null, user.id]);
    for (const it of items) {
      const prod = await st.productByCode(conn, it.part_code);
      const value = Number(it.price || 0) * Number(it.qty);
      total += value;
      await conn.query('INSERT INTO scrap_batch_lines (batch_id, product_id, serial_no, qty, value) VALUES (?,?,?,?,?)', [r.insertId, prod.id, it.serial_no || null, it.qty, value]);
    }
    await conn.query('UPDATE scrap_batches SET total_value=? WHERE id=?', [total, r.insertId]);
    await approvals.start(conn, 'SCRAP_BATCH', r.insertId, user, `${items.length} items, value ${total.toFixed(2)}`);
    return { id: r.insertId, items: items.length, total_value: total };
  });
}

approvals.onFinish('SCRAP_BATCH', async (conn, inst, outcome) => {
  if (outcome !== 'APPROVED') return;
  const bt = await one('SELECT * FROM scrap_batches WHERE id=?', [inst.object_id], conn);
  if (!bt) return;
  const [lines]: any = await conn.query('SELECT * FROM scrap_batch_lines WHERE batch_id=?', [bt.id]);
  const sys = { id: bt.created_by_user_id, name: 'Scrap approval', userId: 'system', isAdmin: true, profileName: null, objects: {} } as unknown as AuthUser;
  for (const l of lines) {
    await st.takeStock(conn, bt.location_id, {
      type: 'SCRAPPED', productId: l.product_id, qty: Number(l.qty), status: 'SCRAP', serials: l.serial_no ? [l.serial_no] : [], ref: bt.batch_number, user: sys,
    });
  }
  await conn.query('UPDATE scrap_batches SET scrapped_at=NOW() WHERE id=?', [bt.id]);
});

export async function scrapBatches(user: AuthUser) {
  if (!isStore(user)) throw new AppError(403, 'Not allowed');
  const [rows] = await masterDb.query(
    `SELECT b.*, l.name AS place_name FROM scrap_batches b JOIN locations l ON l.id = b.location_id ORDER BY b.id DESC LIMIT 100`);
  return rows;
}

// ---------------------------------------------------------------- 10.8 BOM

export async function bomOf(partCode: string) {
  const prod = await st.productByCode(masterDb, partCode);
  const [rows] = await masterDb.query(
    `SELECT b.id, b.board_position, b.qty, p.part_code, p.product_description FROM product_bom b JOIN products p ON p.id = b.component_product_id WHERE b.product_id=? ORDER BY b.board_position`, [prod.id]);
  return { product: prod, lines: rows };
}

export async function saveBom(b: any, user: AuthUser) {
  if (!isStore(user) && !isNrc(user)) throw new AppError(403, 'Not allowed');
  return inTx(async (conn) => {
    const prod = await st.productByCode(conn, b.part_code);
    const comp = await st.productByCode(conn, b.component_part_code);
    if (prod.id === comp.id) throw new AppError(400, 'A product cannot be its own component');
    const pos = String(b.board_position || '').toUpperCase();
    if (!(await lovLabel('BOARD_POSITION', pos, ''))) throw new AppError(400, 'Choose the board position');
    if (b.remove) {
      await conn.query('DELETE FROM product_bom WHERE product_id=? AND component_product_id=? AND board_position=?', [prod.id, comp.id, pos]);
    } else {
      await conn.query('INSERT INTO product_bom (product_id, component_product_id, board_position, qty) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE qty=VALUES(qty)',
        [prod.id, comp.id, pos, Number(b.qty || 1)]);
    }
    await recordAudit('BOM_CHANGED', 'products', prod.id, who(user), null, { comp: comp.part_code, pos, remove: !!b.remove });
    return { ok: true };
  });
}
