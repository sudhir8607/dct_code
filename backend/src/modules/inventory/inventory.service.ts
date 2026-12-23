import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser, can } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';
import { generateSerial } from '../../shared/utils/serial';
import { notify } from '../cases/case-events';
import * as approvals from '../approvals/approvals.service';
import * as st from './stock.service';
import * as messages from '../messages/messages.service';
import * as sap from '../sap/sap.service';

const { one, nm, who } = st;
type Db = st.Db;
const inTx = approvals.inTx;

/** Other modules (repair) react when stock is received at a place */
type ReceivedHook = (conn: PoolConnection, t: any, line: any, qty: number, user: AuthUser) => Promise<void>;
const receivedHooks: ReceivedHook[] = [];
export function onReceived(h: ReceivedHook) {
  receivedHooks.push(h);
}

/** Inventory Head / admin see every place */
export const seesAll = (u: AuthUser) => u.isAdmin || u.profileName === 'Main Store (Inventory)' || !!u.objects['inventory']?.viewAll;

async function mustAct(conn: Db, user: AuthUser, placeId: number) {
  const p = await st.getPlace(conn, placeId);
  if (!(await st.actsFor(conn, user, p))) throw new AppError(403, `You don't work for ${p.name}`);
  return p;
}

async function tell(conn: Db, placeId: number, title: string, body: string, obj: string, id: number, skip?: number) {
  for (const uid of await st.peopleOf(conn, placeId)) if (uid !== skip) await notify(conn, uid, title, body, obj, id);
}

// ---------------------------------------------------------------- places

export async function myPlaces(user: AuthUser) {
  return inTx(async (conn) => {
    // an engineer always has a van stock
    if (user.profileName === 'Engineer') await st.engineerPlace(conn, user.id);
    const places = await st.placesFor(conn, user);
    for (const p of places) {
      const sup = await st.supplierOf(conn, p);
      (p as any).supplier_id = sup;
      (p as any).supplier_name = sup ? (await one('SELECT name FROM locations WHERE id=?', [sup], conn))?.name : null;
    }
    return places;
  });
}

export async function allPlaces(user: AuthUser) {
  if (!seesAll(user)) throw new AppError(403, 'Not allowed');
  const [rows] = await masterDb.query(
    `SELECT l.id, l.name, l.location_code, l.location_type, l.circle_id, c.circle_name, l.owner_user_id, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS owner_name,
            l.supplier_location_id, s.name AS supplier_name, l.is_active, l.address, l.sap_plant, l.sap_storage_location
       FROM locations l LEFT JOIN circles c ON c.id = l.circle_id LEFT JOIN users u ON u.id = l.owner_user_id LEFT JOIN locations s ON s.id = l.supplier_location_id
      WHERE COALESCE(l.inventory_location,1)=1 ORDER BY l.location_type, l.name`);
  return rows;
}

/** Admin: make a stock place (Plant, Main Store, SCH store, NRC, repair engineer …) */
export async function savePlace(b: any, user: AuthUser) {
  if (!user.isAdmin && user.profileName !== 'Main Store (Inventory)') throw new AppError(403, 'Only admin / Inventory Head can set up stock places');
  const typeName = await st.placeTypeName(String(b?.type_code || ''));
  if (!b?.type_code || typeName === b.type_code) throw new AppError(400, 'Choose the kind of stock place');
  if (!String(b?.name || '').trim()) throw new AppError(400, 'Enter the name');
  return inTx(async (conn) => {
    if (b.id) {
      await conn.query('UPDATE locations SET name=?, location_type=?, circle_id=?, owner_user_id=?, supplier_location_id=?, address=?, is_active=?, sap_plant=?, sap_storage_location=? WHERE id=?',
        [b.name, typeName, b.circle_id || null, b.owner_user_id || null, b.supplier_location_id || null, b.address || null, b.is_active === 0 ? 0 : 1,
         String(b.sap_plant || '').trim() || null, String(b.sap_storage_location || '').trim() || null, b.id]);
      return { id: b.id };
    }
    const [r]: any = await conn.query(
      `INSERT INTO locations (name, location_code, location_type, inventory_location, mobile_location, is_active, circle_id, owner_user_id, supplier_location_id, address, sap_plant, sap_storage_location)
       VALUES (?,?,?,1,?,1,?,?,?,?,?,?)`,
      [b.name, generateSerial(String(b.type_code).slice(0, 3)), typeName, b.type_code === 'ENGINEER' ? 1 : 0, b.circle_id || null, b.owner_user_id || null,
       b.supplier_location_id || null, b.address || null, String(b.sap_plant || '').trim() || null, String(b.sap_storage_location || '').trim() || null]);
    return { id: r.insertId };
  });
}

// ---------------------------------------------------------------- stock views (9.11)

export async function stock(user: AuthUser, placeId: number | null) {
  return inTx(async (conn) => {
    let ids: number[];
    if (placeId) {
      if (!seesAll(user)) await mustAct(conn, user, placeId);
      ids = [placeId];
    } else if (seesAll(user)) {
      const [rows]: any = await conn.query('SELECT id FROM locations WHERE COALESCE(inventory_location,1)=1');
      ids = rows.map((r: any) => Number(r.id));
    } else {
      if (user.profileName === 'Engineer') await st.engineerPlace(conn, user.id);
      ids = (await st.placesFor(conn, user)).map((p: any) => Number(p.id));
    }
    const rows = await st.stockAt(conn, ids);
    const [serials] = ids.length
      ? await conn.query(
          `SELECT s.serial_no, s.location_id, l.name AS place_name, p.part_code, s.stock_status, s.received_at FROM stock_serials s
             JOIN products p ON p.id = s.product_id JOIN locations l ON l.id = s.location_id WHERE s.location_id IN (?) ORDER BY p.part_code, s.received_at`, [ids])
      : [[]];
    const [incoming] = ids.length
      ? await conn.query(
          `SELECT t.id, t.transfer_number, t.challan_number, t.status, t.dispatched_at, f.name AS from_name, d.name AS to_name, t.to_location_id
             FROM stock_transfers t JOIN locations f ON f.id = t.from_location_id JOIN locations d ON d.id = t.to_location_id
            WHERE t.to_location_id IN (?) AND t.status=? ORDER BY t.id`, [ids, await nm('TRANSFER_STATUS', 'IN_TRANSIT')])
      : [[]];
    return { stock: rows, serials, incoming };
  });
}

export async function movements(user: AuthUser, placeId: number | null, partCode: string | null) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (placeId) {
    if (!seesAll(user)) await mustAct(masterDb, user, placeId);
    where.push('(t.from_location_id=? OR t.to_location_id=?)');
    args.push(placeId, placeId);
  } else if (!seesAll(user)) {
    const ids = (await st.placesFor(masterDb, user)).map((p: any) => Number(p.id));
    if (!ids.length) return [];
    where.push('(t.from_location_id IN (?) OR t.to_location_id IN (?))');
    args.push(ids, ids);
  }
  if (partCode) { where.push('p.part_code=?'); args.push(partCode); }
  const [rows] = await masterDb.query(
    `SELECT t.id, t.transaction_number, t.transaction_type, t.transaction_at, p.part_code, t.serial_no, t.quantity, t.stock_status,
            f.name AS from_name, d.name AS to_name, t.reference_document, t.remarks, k.case_number
       FROM inventory_transactions t JOIN products p ON p.id = t.product_id LEFT JOIN locations f ON f.id = t.from_location_id
       LEFT JOIN locations d ON d.id = t.to_location_id LEFT JOIN cases k ON k.id = t.case_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.id DESC LIMIT 500`, args);
  return rows;
}

// ---------------------------------------------------------------- opening stock / adjustment

export async function adjust(b: any, user: AuthUser) {
  if (!user.isAdmin && user.profileName !== 'Main Store (Inventory)') throw new AppError(403, 'Only admin / Inventory Head can load or adjust stock');
  const reason = String(b?.reason || '').trim();
  if (!reason) throw new AppError(400, 'Give the reason');
  const qty = Number(b?.qty);
  if (!qty) throw new AppError(400, 'Enter the quantity (+ to add, − to remove)');
  return inTx(async (conn) => {
    const place = await st.getPlace(conn, Number(b.location_id));
    const prod = await st.productByCode(conn, b.part_code);
    const serials = b.serials ? String(b.serials).split(/[\s,;]+/).filter(Boolean) : [];
    const m = { type: b.opening ? 'OPENING' : 'ADJUSTMENT', productId: prod.id, qty: Math.abs(qty), status: b.stock_status || 'OK', serials, ref: reason, remarks: reason, user };
    if (qty > 0) await st.addStock(conn, place.id, m);
    else await st.takeStock(conn, place.id, m);
    await recordAudit('STOCK_ADJUSTED', 'locations', place.id, who(user), null, { part: prod.part_code, qty, reason });
    return { ok: true, on_hand: await st.onHand(conn, prod.id, place.id, b.stock_status || 'OK') };
  });
}

// ---------------------------------------------------------------- 9.2 product requests

const PR_SQL = `
  SELECT r.id, r.request_number, r.status, r.is_urgent, r.is_auto, r.needed_by, r.requested_at, r.remarks, r.reject_reason, r.case_id, k.case_number,
         r.source_location_id, s.name AS supplier_name, r.destination_location_id, d.name AS requester_name,
         TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS raised_by
    FROM product_requests r LEFT JOIN locations s ON s.id = r.source_location_id LEFT JOIN locations d ON d.id = r.destination_location_id
    LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN cases k ON k.id = r.case_id`;

export async function listRequests(user: AuthUser, box: 'mine' | 'to_me' | 'all') {
  if (box === 'all') {
    if (!seesAll(user)) throw new AppError(403, 'Not allowed');
    const [rows] = await masterDb.query(`${PR_SQL} ORDER BY r.id DESC LIMIT 500`);
    return rows;
  }
  const ids = (await st.placesFor(masterDb, user)).map((p: any) => Number(p.id));
  if (!ids.length) return [];
  const col = box === 'mine' ? 'r.destination_location_id' : 'r.source_location_id';
  const [rows] = await masterDb.query(`${PR_SQL} WHERE ${col} IN (?) ORDER BY r.is_urgent DESC, r.id DESC LIMIT 500`, [ids]);
  return rows;
}

export async function getRequest(id: number, user: AuthUser) {
  const r: any = await one(`${PR_SQL} WHERE r.id=?`, [id]);
  if (!r) throw new AppError(404, 'Product request not found');
  if (!seesAll(user)) {
    const ok = (await st.actsFor(masterDb, user, await st.getPlace(masterDb, r.destination_location_id)))
      || (r.source_location_id && (await st.actsFor(masterDb, user, await st.getPlace(masterDb, r.source_location_id))));
    if (!ok) throw new AppError(403, 'Not allowed');
  }
  const [lines] = await masterDb.query(
    `SELECT l.*, p.part_code, p.product_description, p.is_serialized FROM product_request_lines l JOIN products p ON p.id = l.product_id WHERE l.product_request_id=? ORDER BY l.id`, [id]);
  const [transfers] = await masterDb.query('SELECT id, transfer_number, challan_number, status, dispatched_at, received_at FROM stock_transfers WHERE request_id=? ORDER BY id', [id]);
  const [grns] = await masterDb.query('SELECT id, grn_number, reference_document, created_at FROM stock_grns WHERE request_id=? ORDER BY id', [id]);
  return { ...r, lines, transfers, grns };
}

export async function createRequest(b: any, user: AuthUser, auto = false, conn0?: PoolConnection) {
  const lines: any[] = Array.isArray(b?.lines) ? b.lines.filter((l: any) => String(l?.part_code || l?.product_id || '').trim()) : [];
  if (!lines.length) throw new AppError(400, 'Add at least one part');
  const run = async (conn: PoolConnection) => {
    const place = auto ? await st.getPlace(conn, Number(b.location_id)) : await mustAct(conn, user, Number(b.location_id));
    const supplier = await st.supplierOf(conn, place);
    if (!supplier) throw new AppError(400, `${place.name} has no supplying store – set it on the stock place`);
    const number = generateSerial('PR');
    const [r]: any = await conn.query(
      `INSERT INTO product_requests (request_number, case_id, service_appointment_id, requested_by, source_location_id, destination_location_id, status, requested_at,
                                     remarks, is_urgent, is_auto, needed_by) VALUES (?,?,?,?,?,?,?,NOW(),?,?,?,?)`,
      [number, b.case_id || null, b.service_appointment_id || null, user.id, supplier, place.id, await nm('PR_STATUS', 'OPEN'), b.remarks || null,
       b.is_urgent ? 1 : 0, auto ? 1 : 0, b.needed_by || null]);
    const seen = new Set<number>();
    for (const l of lines) {
      const prod = l.product_id ? await one('SELECT id, part_code FROM products WHERE id=?', [l.product_id], conn) : await st.productByCode(conn, l.part_code);
      if (!prod) throw new AppError(400, 'Product not found');
      if (seen.has(prod.id)) throw new AppError(400, `${prod.part_code} is on the request twice`);
      seen.add(prod.id);
      const q = Number(l.qty);
      if (!(q > 0) || !Number.isInteger(q)) throw new AppError(400, `${prod.part_code}: quantity must be a whole number more than 0`);
      await conn.query('INSERT INTO product_request_lines (product_request_id, product_id, requested_qty, approved_qty, issued_qty, status) VALUES (?,?,?,?,0,?)',
        [r.insertId, prod.id, q, q, await nm('PR_STATUS', 'OPEN')]);
    }
    const sup = await st.getPlace(conn, supplier);
    // Messages sheet: "Product Request <PR No> initiated by <Initiator>"
    const people = (await st.peopleOf(conn, supplier)).filter((u) => u !== user.id);
    await messages.send(conn, 'PR_CREATED', people, { record: `${b.is_urgent ? 'URGENT ' : ''}${number}`, place: place.name, initiator: auto ? 'system (stock below MSL)' : user.name },
      { type: 'product_requests', id: r.insertId }, '/m/inventory');
    return { id: r.insertId, request_number: number, supplier: sup.name };
  };
  return conn0 ? run(conn0) : inTx(run);
}

export async function rejectRequest(id: number, reason: string, user: AuthUser) {
  if (!reason.trim()) throw new AppError(400, 'Give the reason');
  return inTx(async (conn) => {
    const r = await one('SELECT * FROM product_requests WHERE id=? FOR UPDATE', [id], conn);
    if (!r) throw new AppError(404, 'Product request not found');
    await mustAct(conn, user, r.source_location_id);
    if (r.status !== (await nm('PR_STATUS', 'OPEN'))) throw new AppError(400, `A request that is ${r.status} can't be rejected`);
    await conn.query('UPDATE product_requests SET status=?, reject_reason=?, acted_by_user_id=?, closed_at=NOW() WHERE id=?', [await nm('PR_STATUS', 'REJECTED'), reason, user.id, id]);
    await tell(conn, r.destination_location_id, `Product Request ${r.request_number} rejected`, reason, 'product_requests', id, user.id);
    return { ok: true };
  });
}

export async function cancelRequest(id: number, user: AuthUser) {
  return inTx(async (conn) => {
    const r = await one('SELECT * FROM product_requests WHERE id=? FOR UPDATE', [id], conn);
    if (!r) throw new AppError(404, 'Product request not found');
    await mustAct(conn, user, r.destination_location_id);
    if (r.status !== (await nm('PR_STATUS', 'OPEN'))) throw new AppError(400, 'Only an open request with nothing sent can be cancelled');
    await conn.query('UPDATE product_requests SET status=?, closed_at=NOW() WHERE id=?', [await nm('PR_STATUS', 'CANCELLED'), id]);
    return { ok: true };
  });
}

async function refreshRequest(conn: Db, requestId: number) {
  const [lines]: any = await conn.query('SELECT requested_qty, issued_qty, received_qty FROM product_request_lines WHERE product_request_id=?', [requestId]);
  const sentAll = lines.every((l: any) => Number(l.issued_qty) >= Number(l.requested_qty));
  const sentAny = lines.some((l: any) => Number(l.issued_qty) > 0);
  const [open]: any = await conn.query('SELECT COUNT(*) n FROM stock_transfers WHERE request_id=? AND status=?', [requestId, await nm('TRANSFER_STATUS', 'IN_TRANSIT')]);
  let status = await nm('PR_STATUS', 'OPEN');
  if (sentAll && !Number(open[0].n)) status = await nm('PR_STATUS', 'CLOSED');
  else if (sentAll) status = await nm('PR_STATUS', 'SENT');
  else if (sentAny) status = await nm('PR_STATUS', 'PARTLY_SENT');
  await conn.query(`UPDATE product_requests SET status=?, closed_at=IF(?=1, NOW(), NULL) WHERE id=?`, [status, status === (await nm('PR_STATUS', 'CLOSED')) ? 1 : 0, requestId]);
}

// ---------------------------------------------------------------- 9.3 transfers (sender sends, receiver confirms – only then stock arrives)

export async function dispatch(b: any, user: AuthUser) {
  const lines: any[] = Array.isArray(b?.lines) ? b.lines.filter((l: any) => Number(l?.qty) > 0) : [];
  if (!lines.length) throw new AppError(400, 'Enter the quantity to send for at least one part');
  return inTx(async (conn) => {
    let req: any = null;
    let from: number;
    let to: number;
    if (b.request_id) {
      req = await one('SELECT * FROM product_requests WHERE id=? FOR UPDATE', [b.request_id], conn);
      if (!req) throw new AppError(404, 'Product request not found');
      if (![await nm('PR_STATUS', 'OPEN'), await nm('PR_STATUS', 'PARTLY_SENT')].includes(req.status)) throw new AppError(400, `The request is ${req.status}`);
      from = Number(req.source_location_id);
      to = Number(req.destination_location_id);
    } else {
      from = Number(b.from_location_id);
      to = Number(b.to_location_id);
      if (!from || !to) throw new AppError(400, 'Choose where the stock goes');
    }
    if (from === to) throw new AppError(400, 'Sender and receiver are the same place');
    const src = await mustAct(conn, user, from);
    const dest = await st.getPlace(conn, to);
    const kind = String(b.transfer_kind || 'GOOD').toUpperCase() === 'FAULTY' ? 'FAULTY' : 'GOOD';
    if (b.document_type && !['RETURN_ORDER', 'SERVICE_ORDER', 'REPAIRED_RETURN'].includes(String(b.document_type))) throw new AppError(400, 'Unknown document type');
    const docType = ['RETURN_ORDER', 'SERVICE_ORDER', 'REPAIRED_RETURN'].includes(String(b.document_type)) ? String(b.document_type) : null;
    const number = generateSerial(docType === 'RETURN_ORDER' ? 'RO' : docType === 'SERVICE_ORDER' ? 'SO' : 'PT');
    const challan = generateSerial('DC');
    const [r]: any = await conn.query(
      `INSERT INTO stock_transfers (transfer_number, challan_number, request_id, from_location_id, to_location_id, transfer_kind, status, courier, tracking_number, remarks,
                                    dispatched_by_user_id, dispatched_at, document_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW(),?)`,
      [number, challan, req?.id || null, from, to, kind, await nm('TRANSFER_STATUS', 'IN_TRANSIT'), b.courier || null, b.tracking_number || null, b.remarks || null, user.id, docType]);
    for (const l of lines) {
      let prod: any;
      let reqLine: any = null;
      if (req) {
        reqLine = await one('SELECT * FROM product_request_lines WHERE id=? AND product_request_id=? FOR UPDATE', [l.request_line_id, req.id], conn);
        if (!reqLine) throw new AppError(400, 'Request line not found');
        prod = await one('SELECT id, part_code FROM products WHERE id=?', [reqLine.product_id], conn);
        const left = Number(reqLine.requested_qty) - Number(reqLine.issued_qty);
        if (Number(l.qty) > left) throw new AppError(400, `${prod.part_code}: only ${left} still to send`);
      } else {
        prod = await st.productByCode(conn, l.part_code);
      }
      const status = String(l.stock_status || (kind === 'FAULTY' ? 'FAULTY' : 'OK')).toUpperCase();
      const serials = l.serials ? (Array.isArray(l.serials) ? l.serials : String(l.serials).split(/[\s,;]+/)).filter(Boolean) : [];
      const taken = await st.takeStock(conn, from, {
        type: docType === 'RETURN_ORDER' ? 'RETURN_ORDER' : 'DISPATCH', productId: prod.id, qty: Number(l.qty), status, serials, ref: challan, transferId: r.insertId, caseId: l.case_id || null, user,
      }, to);
      if (taken.serials.length) {
        for (const s of taken.serials) {
          await conn.query('INSERT INTO stock_transfer_lines (transfer_id, request_line_id, product_id, stock_status, qty, serial_no, oldest_received_at) VALUES (?,?,?,?,1,?,?)',
            [r.insertId, reqLine?.id || null, prod.id, status, s, taken.oldest]);
        }
      } else {
        await conn.query('INSERT INTO stock_transfer_lines (transfer_id, request_line_id, product_id, stock_status, qty, oldest_received_at) VALUES (?,?,?,?,?,?)',
          [r.insertId, reqLine?.id || null, prod.id, status, Number(l.qty), taken.oldest]);
      }
      if (reqLine) await conn.query('UPDATE product_request_lines SET issued_qty=issued_qty+? WHERE id=?', [Number(l.qty), reqLine.id]);
    }
    if (req) await refreshRequest(conn, req.id);
    await tell(conn, to, `Material on the way – ${number}`, `${src.name} sent ${number} (challan ${challan}). Confirm receipt when it arrives.`, 'stock_transfers', r.insertId, user.id);
    await sap.onTransfer(conn, r.insertId); // Phase 15.1
    return { id: r.insertId, transfer_number: number, challan_number: challan, to: dest.name };
  });
}

/** b.lines: [{ id (transfer line), received_qty }] – leave out to receive everything */
export async function receive(id: number, b: any, user: AuthUser) {
  return inTx(async (conn) => {
    const t = await one('SELECT * FROM stock_transfers WHERE id=? FOR UPDATE', [id], conn);
    if (!t) throw new AppError(404, 'Transfer not found');
    await mustAct(conn, user, t.to_location_id);
    if (t.status !== (await nm('TRANSFER_STATUS', 'IN_TRANSIT'))) throw new AppError(400, `This transfer is already ${t.status}`);
    const [lines]: any = await conn.query('SELECT * FROM stock_transfer_lines WHERE transfer_id=?', [id]);
    const given = new Map<number, number>((Array.isArray(b?.lines) ? b.lines : []).map((l: any) => [Number(l.id), Number(l.received_qty)]));
    let short = false;
    for (const l of lines) {
      const got = given.has(Number(l.id)) ? given.get(Number(l.id))! : Number(l.qty);
      if (!(got >= 0) || got > Number(l.qty)) throw new AppError(400, 'Received quantity must be between 0 and the quantity sent');
      if (got < Number(l.qty)) short = true;
      if (got > 0) {
        await st.addStock(conn, t.to_location_id, {
          type: 'RECEIPT', productId: l.product_id, qty: got, status: l.stock_status, serials: l.serial_no ? [l.serial_no] : [], ref: t.challan_number, transferId: id, user,
        }, t.from_location_id, l.oldest_received_at);
      }
      await conn.query('UPDATE stock_transfer_lines SET received_qty=? WHERE id=?', [got, l.id]);
      if (got > 0) for (const h of receivedHooks) await h(conn, t, l, got, user);
      if (l.request_line_id) await conn.query('UPDATE product_request_lines SET received_qty=received_qty+? WHERE id=?', [got, l.request_line_id]);
    }
    const status = await nm('TRANSFER_STATUS', short ? 'RECEIVED_SHORT' : 'RECEIVED');
    await conn.query('UPDATE stock_transfers SET status=?, received_by_user_id=?, received_at=NOW(), receive_remarks=? WHERE id=?', [status, user.id, b?.remarks || null, id]);
    if (t.request_id) await refreshRequest(conn, t.request_id);
    if (short) await tell(conn, t.from_location_id, `Received short – ${t.transfer_number}`, `Less material received than sent on challan ${t.challan_number}. ${b?.remarks || ''}`, 'stock_transfers', id, user.id);
    await sap.onTransferReceived(conn, id); // Phase 15.1
    return { ok: true, status };
  });
}

export async function listTransfers(user: AuthUser, box: 'in' | 'out' | 'all') {
  const base = `SELECT t.id, t.transfer_number, t.challan_number, t.transfer_kind, t.status, t.dispatched_at, t.received_at, t.courier, t.tracking_number,
                       f.name AS from_name, d.name AS to_name, r.request_number, t.from_location_id, t.to_location_id
                  FROM stock_transfers t JOIN locations f ON f.id = t.from_location_id JOIN locations d ON d.id = t.to_location_id
                  LEFT JOIN product_requests r ON r.id = t.request_id`;
  if (box === 'all') {
    if (!seesAll(user)) throw new AppError(403, 'Not allowed');
    return (await masterDb.query(`${base} ORDER BY t.id DESC LIMIT 500`))[0];
  }
  const ids = (await st.placesFor(masterDb, user)).map((p: any) => Number(p.id));
  if (!ids.length) return [];
  return (await masterDb.query(`${base} WHERE ${box === 'in' ? 't.to_location_id' : 't.from_location_id'} IN (?) ORDER BY t.id DESC LIMIT 500`, [ids]))[0];
}

export async function getTransfer(id: number, user: AuthUser) {
  const t: any = await one(
    `SELECT t.*, f.name AS from_name, f.address AS from_address, d.name AS to_name, d.address AS to_address, r.request_number,
            TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS dispatched_by
       FROM stock_transfers t JOIN locations f ON f.id = t.from_location_id JOIN locations d ON d.id = t.to_location_id
       LEFT JOIN product_requests r ON r.id = t.request_id LEFT JOIN users u ON u.id = t.dispatched_by_user_id WHERE t.id=?`, [id]);
  if (!t) throw new AppError(404, 'Transfer not found');
  if (!seesAll(user)) {
    const ok = (await st.actsFor(masterDb, user, await st.getPlace(masterDb, t.from_location_id))) || (await st.actsFor(masterDb, user, await st.getPlace(masterDb, t.to_location_id)));
    if (!ok) throw new AppError(403, 'Not allowed');
  }
  const [lines] = await masterDb.query(
    `SELECT l.*, p.part_code, p.product_description, p.price FROM stock_transfer_lines l JOIN products p ON p.id = l.product_id WHERE l.transfer_id=? ORDER BY l.id`, [id]);
  return { ...t, lines };
}

/** 9.9 – delivery challan printed from this system */
export async function challan(id: number, user: AuthUser) {
  const t = await getTransfer(id, user);
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
  const rows = (t.lines as any[]).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.part_code)}</td><td>${esc(l.product_description)}</td><td>${esc(l.serial_no || '')}</td>
    <td>${esc(l.stock_status)}</td><td class="r">${Number(l.qty)}</td><td class="r">${Number(l.price || 0).toFixed(2)}</td><td class="r">${(Number(l.qty) * Number(l.price || 0)).toFixed(2)}</td></tr>`).join('');
  const total = (t.lines as any[]).reduce((s, l) => s + Number(l.qty) * Number(l.price || 0), 0);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Delivery Challan ${esc(t.challan_number)}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;margin:24px}h1{font-size:18px;margin:0}table{border-collapse:collapse;width:100%;margin-top:10px}
td,th{border:1px solid #999;padding:5px;text-align:left}.r{text-align:right}.meta td{border:none;padding:2px 10px 2px 0}.sign{margin-top:48px;display:flex;justify-content:space-between}
@media print{button{display:none}}</style></head><body><button onclick="window.print()">Print / Save as PDF</button>
<h1>Delivery Challan</h1><p>Not for sale – stock transfer${t.transfer_kind === 'FAULTY' ? ' of faulty material for repair' : ''}</p>
<table class="meta"><tr><td><b>Challan no.</b></td><td>${esc(t.challan_number)}</td><td><b>Date</b></td><td>${esc(t.dispatched_at)}</td></tr>
<tr><td><b>Transfer no.</b></td><td>${esc(t.transfer_number)}</td><td><b>Request</b></td><td>${esc(t.request_number || '—')}</td></tr>
<tr><td><b>From</b></td><td>${esc(t.from_name)}<br>${esc(t.from_address || '')}</td><td><b>To</b></td><td>${esc(t.to_name)}<br>${esc(t.to_address || '')}</td></tr>
<tr><td><b>Courier</b></td><td>${esc(t.courier || '—')}</td><td><b>Tracking no.</b></td><td>${esc(t.tracking_number || '—')}</td></tr></table>
<table><thead><tr><th>#</th><th>Part code</th><th>Description</th><th>Serial no.</th><th>Condition</th><th class="r">Qty</th><th class="r">Value / unit</th><th class="r">Value</th></tr></thead>
<tbody>${rows}</tbody><tfoot><tr><td colspan="7" class="r"><b>Total value</b></td><td class="r"><b>${total.toFixed(2)}</b></td></tr></tfoot></table>
<div class="sign"><div>Sent by: ${esc(t.dispatched_by)}<br><br>Signature ____________</div><div>Received by: ____________<br><br>Signature ____________</div></div>
</body></html>`;
}

// ---------------------------------------------------------------- 9.8 GRN

export async function grn(b: any, user: AuthUser) {
  const lines: any[] = Array.isArray(b?.lines) ? b.lines.filter((l: any) => Number(l?.qty) > 0) : [];
  if (!lines.length) throw new AppError(400, 'Add at least one part received');
  if (!String(b?.received_from || '').trim()) throw new AppError(400, 'Who sent the material? (plant / supplier)');
  if (!String(b?.reference_document || '').trim()) throw new AppError(400, 'Enter the reference document (STO / invoice / delivery no.)');
  return inTx(async (conn) => {
    const place = await mustAct(conn, user, Number(b.location_id));
    let req: any = null;
    if (b.request_id) {
      req = await one('SELECT * FROM product_requests WHERE id=? FOR UPDATE', [b.request_id], conn);
      if (!req || Number(req.destination_location_id) !== place.id) throw new AppError(400, 'The request is not for this store');
    }
    const dup = await one('SELECT grn_number FROM stock_grns WHERE reference_document=? AND location_id=?', [b.reference_document, place.id], conn);
    if (dup) throw new AppError(400, `Reference ${b.reference_document} is already received on ${dup.grn_number}`);
    const number = generateSerial('GRN');
    const [r]: any = await conn.query(
      'INSERT INTO stock_grns (grn_number, location_id, request_id, received_from, reference_document, remarks, created_by_user_id) VALUES (?,?,?,?,?,?,?)',
      [number, place.id, req?.id || null, b.received_from, b.reference_document, b.remarks || null, user.id]);
    for (const l of lines) {
      const prod = await st.productByCode(conn, l.part_code);
      const serials = l.serials ? (Array.isArray(l.serials) ? l.serials : String(l.serials).split(/[\s,;]+/)).filter(Boolean) : [];
      await st.addStock(conn, place.id, { type: 'GRN', productId: prod.id, qty: Number(l.qty), serials, ref: number, grnId: r.insertId, user });
      for (const s of serials.length ? serials : [null]) {
        await conn.query('INSERT INTO stock_grn_lines (grn_id, product_id, qty, serial_no) VALUES (?,?,?,?)', [r.insertId, prod.id, s ? 1 : Number(l.qty), s]);
      }
      if (req) {
        const rl = await one('SELECT id FROM product_request_lines WHERE product_request_id=? AND product_id=?', [req.id, prod.id], conn);
        if (rl) await conn.query('UPDATE product_request_lines SET issued_qty=issued_qty+?, received_qty=received_qty+? WHERE id=?', [Number(l.qty), Number(l.qty), rl.id]);
      }
    }
    if (req) await refreshRequest(conn, req.id);
    await recordAudit('GRN', 'stock_grns', r.insertId, who(user), null, { ref: b.reference_document });
    await sap.onGrn(conn, r.insertId); // Phase 15.2
    return { id: r.insertId, grn_number: number };
  });
}

export async function listGrns(user: AuthUser) {
  const ids = seesAll(user) ? null : (await st.placesFor(masterDb, user)).map((p: any) => Number(p.id));
  if (ids && !ids.length) return [];
  const [rows] = await masterDb.query(
    `SELECT g.id, g.grn_number, g.created_at, g.received_from, g.reference_document, l.name AS place_name, r.request_number,
            (SELECT SUM(qty) FROM stock_grn_lines x WHERE x.grn_id = g.id) AS total_qty
       FROM stock_grns g JOIN locations l ON l.id = g.location_id LEFT JOIN product_requests r ON r.id = g.request_id
      ${ids ? 'WHERE g.location_id IN (?)' : ''} ORDER BY g.id DESC LIMIT 300`, ids ? [ids] : []);
  return rows;
}

// ---------------------------------------------------------------- 9.7 MSL / HSL

export async function levels(user: AuthUser, placeId: number) {
  if (!seesAll(user)) await mustAct(masterDb, user, placeId);
  const [rows]: any = await masterDb.query(
    `SELECT s.id, s.location_id, s.product_id, p.part_code, p.product_description, s.msl, s.hsl, s.is_active FROM stock_levels s JOIN products p ON p.id = s.product_id
      WHERE s.location_id=? ORDER BY p.part_code`, [placeId]);
  for (const r of rows) r.on_hand = await st.onHand(masterDb, r.product_id, placeId);
  return rows;
}

export async function saveLevel(b: any, user: AuthUser) {
  if (!user.isAdmin && user.profileName !== 'Main Store (Inventory)') throw new AppError(403, 'Only admin / Inventory Head set MSL and HSL');
  const msl = Number(b?.msl);
  const hsl = Number(b?.hsl);
  if (!(msl >= 0) || !(hsl > 0) || hsl < msl) throw new AppError(400, 'HSL must be more than 0 and not less than MSL');
  return inTx(async (conn) => {
    await st.getPlace(conn, Number(b.location_id));
    const prod = await st.productByCode(conn, b.part_code);
    await conn.query(
      `INSERT INTO stock_levels (location_id, product_id, msl, hsl, is_active) VALUES (?,?,?,?,1) ON DUPLICATE KEY UPDATE msl=VALUES(msl), hsl=VALUES(hsl), is_active=?`,
      [b.location_id, prod.id, msl, hsl, b.is_active === 0 ? 0 : 1]);
    return { ok: true };
  });
}

/**
 * Stock below MSL → system request for (HSL − on hand − on the way − already requested). One open system request per place.
 * Runs on its own every MSL_RUN_DAYS days (default 7 = weekly; 14 = fortnightly). Urgent needs are raised by hand.
 */
export async function mslRun(force = false): Promise<{ requests: number }> {
  const days = Math.max(1, Number(process.env.MSL_RUN_DAYS || 7));
  return inTx(async (conn) => {
    await conn.query(`CREATE TABLE IF NOT EXISTS job_runs (job VARCHAR(60) PRIMARY KEY, last_run_at DATETIME NOT NULL)`);
    const last = await one('SELECT last_run_at FROM job_runs WHERE job=? AND last_run_at > DATE_SUB(NOW(), INTERVAL ? DAY)', ['MSL', days], conn);
    if (last && !force) return { requests: 0 };
    await conn.query('INSERT INTO job_runs (job, last_run_at) VALUES (?, NOW()) ON DUPLICATE KEY UPDATE last_run_at=NOW()', ['MSL']);
    const [levels]: any = await conn.query('SELECT location_id, product_id, msl, hsl FROM stock_levels WHERE is_active=1 ORDER BY location_id');
    const open = [await nm('PR_STATUS', 'OPEN'), await nm('PR_STATUS', 'PARTLY_SENT'), await nm('PR_STATUS', 'SENT')];
    const byPlace = new Map<number, any[]>();
    for (const l of levels) {
      const have = await st.onHand(conn, l.product_id, l.location_id);
      const way = await one(
        `SELECT COALESCE(SUM(x.qty),0) q FROM stock_transfer_lines x JOIN stock_transfers t ON t.id = x.transfer_id
          WHERE t.to_location_id=? AND x.product_id=? AND t.status=? AND x.stock_status=?`,
        [l.location_id, l.product_id, await nm('TRANSFER_STATUS', 'IN_TRANSIT'), await nm('STOCK_STATUS', 'OK')], conn);
      const asked = await one(
        `SELECT COALESCE(SUM(rl.requested_qty - rl.issued_qty),0) q FROM product_request_lines rl JOIN product_requests r ON r.id = rl.product_request_id
          WHERE r.destination_location_id=? AND rl.product_id=? AND r.status IN (?)`, [l.location_id, l.product_id, open], conn);
      const total = have + Number(way?.q || 0) + Number(asked?.q || 0);
      if (total < Number(l.msl)) {
        const need = Math.ceil(Number(l.hsl) - total);
        if (need > 0) byPlace.set(l.location_id, [...(byPlace.get(l.location_id) || []), { product_id: l.product_id, qty: need }]);
      }
    }
    let n = 0;
    const sys = { id: null as any, name: 'System', userId: 'system', isAdmin: true, profileName: null, objects: {} } as unknown as AuthUser;
    for (const [placeId, lines] of byPlace) {
      const openAuto = await one('SELECT id FROM product_requests WHERE destination_location_id=? AND is_auto=1 AND status=?', [placeId, await nm('PR_STATUS', 'OPEN')], conn);
      if (openAuto) continue;
      await createRequest({ location_id: placeId, lines, remarks: 'Raised by the system: stock below MSL' }, sys, true, conn);
      // System generated mail to the store and the main warehouse (Inventory Management.pdf)
      for (const uid of await st.peopleOf(conn, placeId)) await notify(conn, uid, 'Stock below MSL', 'A product request was raised by the system for your store.', 'locations', placeId);
      n++;
    }
    return { requests: n };
  });
}

// ---------------------------------------------------------------- 9.4 stock goes down when a part is used on an SA; 9.10 part code change

/**
 * Called when an engineer saves parts on a visit. Each part used comes out of the engineer's stock (oldest first).
 * The faulty part taken out goes into the engineer's stock as FAULTY (returned in Phase 10).
 * A faulty part with a different part code than the part used starts a Part Code Change Request (Main Store approves).
 */
export async function useParts(conn: PoolConnection, saId: number, engineerUserId: number, user: AuthUser) {
  const sa = await one('SELECT id, case_id, appointment_number FROM service_appointments WHERE id=?', [saId], conn);
  const [parts]: any = await conn.query('SELECT * FROM service_appointment_parts WHERE appointment_id=? AND from_location_id IS NULL', [saId]);
  if (!parts.length) return;
  const place = await st.engineerPlace(conn, engineerUserId);
  for (const p of parts) {
    await st.takeStock(conn, place, {
      type: 'CONSUMED', productId: p.product_id, qty: Number(p.quantity), serials: p.fitted_serial_no ? [p.fitted_serial_no] : [],
      ref: sa?.appointment_number, caseId: sa?.case_id, saId, user,
    });
    await conn.query('UPDATE service_appointment_parts SET from_location_id=? WHERE id=?', [place, p.id]);
    const faultyCode = String(p.faulty_part_code || '').trim();
    const faultyProd = faultyCode && faultyCode !== p.part_code ? await st.productByCode(conn, faultyCode) : { id: p.product_id, part_code: p.part_code };
    const fprod = await one('SELECT is_serialized FROM products WHERE id=?', [faultyProd.id], conn);
    // faulty part back into the engineer's stock (serialized items only when the faulty serial is known)
    if (!Number(fprod?.is_serialized) || p.faulty_serial_no) {
      await st.addStock(conn, place, {
        type: 'FAULTY_IN', productId: faultyProd.id, qty: Number(fprod?.is_serialized) ? 1 : Number(p.quantity), status: 'FAULTY',
        serials: Number(fprod?.is_serialized) ? [p.faulty_serial_no] : [], ref: sa?.appointment_number, caseId: sa?.case_id, saId, user,
      });
    }
    if (faultyProd.id !== p.product_id) {
      const prices = await one('SELECT (SELECT price FROM products WHERE id=?) - (SELECT price FROM products WHERE id=?) AS diff', [p.product_id, faultyProd.id], conn);
      const used = await one('SELECT product_description FROM products WHERE id=?', [p.product_id], conn);
      const faulty = await one('SELECT product_description FROM products WHERE id=?', [faultyProd.id], conn);
      const [r]: any = await conn.query(
        `INSERT INTO partcode_change_request (ref_id, service_appointment, service_appointment_id, appointment_part_id, consumed_partcode, consumed_description, consumed_sl_no,
           faulty_partcode, faulty_description, faulty_sl_no, price_difference, status, consumed_product_id, faulty_product_id, requested_by_user_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [generateSerial('PCR'), sa?.appointment_number, saId, p.id, p.part_code, used?.product_description, p.fitted_serial_no, faultyCode, faulty?.product_description,
         p.faulty_serial_no, Number(prices?.diff || 0), await nm('PCR_STATUS', 'PENDING'), p.product_id, faultyProd.id, engineerUserId]);
      await approvals.start(conn, 'PART_CODE_CHANGE', r.insertId, user, `Used ${p.part_code} in place of faulty ${faultyCode}`);
    }
  }
}

export async function partCodeChanges(user: AuthUser) {
  const all = seesAll(user);
  const [rows] = await masterDb.query(
    `SELECT c.*, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS engineer FROM partcode_change_request c LEFT JOIN users u ON u.id = c.requested_by_user_id
      ${all ? '' : 'WHERE c.requested_by_user_id=?'} ORDER BY c.id DESC LIMIT 300`, all ? [] : [user.id]);
  return rows;
}

export function canSeeInventory(user: AuthUser) {
  return user.isAdmin || can(user, 'inventory', 'view') || user.profileName === 'Engineer';
}
