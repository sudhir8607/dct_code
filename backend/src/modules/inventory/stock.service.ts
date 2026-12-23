import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { generateSerial } from '../../shared/utils/serial';
import { lovLabel } from '../lov/lov.service';

/**
 * Phase 9 – stock engine (good stock; faulty stock uses the same engine in Phase 10).
 * Counted items live in lots and are issued oldest first (FIFO). Serialized items are one row per serial number.
 * Dates are always the server's clock – no back-dated entries.
 */

export type Db = PoolConnection | typeof masterDb;
export const nm = (list: string, code: string) => lovLabel(list, code, code);
export async function one<T = any>(sql: string, args: unknown[], conn: Db = masterDb): Promise<T | null> {
  const [rows]: any = await conn.query(sql, args);
  return rows[0] ?? null;
}
const who = (u: AuthUser) => `${u.name} (${u.userId})`;

// ---------------------------------------------------------------- 9.1 stock places

/** Which kinds of stock place a profile works for (besides places it owns) */
const PROFILE_PLACES: Record<string, string[]> = {
  'Main Store (Inventory)': ['MAIN_STORE', 'PLANT'],
  'Repair Centre (NRC)': ['NRC'],
};

export async function placeTypeName(code: string) {
  return nm('STOCK_PLACE_TYPE', code);
}

async function typeCodeOf(place: any): Promise<string> {
  for (const c of ['PLANT', 'MAIN_STORE', 'SCH_STORE', 'ENGINEER', 'NRC', 'REPAIR_ENGINEER']) {
    if (place?.location_type === (await placeTypeName(c))) return c;
  }
  return '';
}

export async function getPlace(conn: Db, id: number) {
  const p = await one(
    `SELECT l.*, c.circle_name, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS owner_name
       FROM locations l LEFT JOIN circles c ON c.id = l.circle_id LEFT JOIN users u ON u.id = l.owner_user_id WHERE l.id=?`, [id], conn);
  if (!p) throw new AppError(404, 'Stock place not found');
  return { ...p, type_code: await typeCodeOf(p) };
}

/** Can this user act for (send from / receive into / count) this place? */
export async function actsFor(conn: Db, user: AuthUser, place: any): Promise<boolean> {
  if (user.isAdmin) return true;
  if (Number(place.owner_user_id) === user.id) return true;
  const code = place.type_code || (await typeCodeOf(place));
  if ((PROFILE_PLACES[user.profileName || ''] || []).includes(code)) return true;
  if (code === 'SCH_STORE' && place.circle_id) {
    const sch = await one('SELECT 1 FROM circles WHERE id=? AND ? IN (battery_manager_id, power_manager_id, ev_manager_id)', [place.circle_id, user.id], conn);
    if (sch) return true;
  }
  return false;
}

export async function placesFor(conn: Db, user: AuthUser) {
  const [rows]: any = await conn.query(
    `SELECT l.id, l.name, l.location_code, l.location_type, l.circle_id, l.owner_user_id, l.supplier_location_id, c.circle_name
       FROM locations l LEFT JOIN circles c ON c.id = l.circle_id WHERE COALESCE(l.is_active,1)=1 AND COALESCE(l.inventory_location,1)=1 ORDER BY l.name`);
  const out = [];
  for (const r of rows) {
    const p = { ...r, type_code: await typeCodeOf(r) };
    if (p.type_code && (await actsFor(conn, user, p))) out.push(p);
  }
  return out;
}

async function makePlace(conn: Db, typeCode: string, name: string, extra: { circle_id?: number | null; owner_user_id?: number | null; supplier_location_id?: number | null }) {
  const [r]: any = await conn.query(
    `INSERT INTO locations (name, location_code, location_type, inventory_location, mobile_location, is_active, circle_id, owner_user_id, supplier_location_id)
     VALUES (?,?,?,1,?,1,?,?,?)`,
    [name, generateSerial(typeCode.slice(0, 3)), await placeTypeName(typeCode), typeCode === 'ENGINEER' ? 1 : 0,
     extra.circle_id || null, extra.owner_user_id || null, extra.supplier_location_id || null]);
  return r.insertId as number;
}

export async function firstOfType(conn: Db, typeCode: string, create = true): Promise<number | null> {
  const p = await one('SELECT id FROM locations WHERE location_type=? AND COALESCE(is_active,1)=1 ORDER BY id LIMIT 1', [await placeTypeName(typeCode)], conn);
  if (p) return Number(p.id);
  if (!create) return null;
  if (typeCode === 'PLANT') return makePlace(conn, 'PLANT', 'Plant', {});
  if (typeCode === 'MAIN_STORE') return makePlace(conn, 'MAIN_STORE', 'Main Store', { supplier_location_id: await firstOfType(conn, 'PLANT') });
  if (typeCode === 'NRC') return makePlace(conn, 'NRC', 'National Repair Centre (NRC)', { supplier_location_id: await firstOfType(conn, 'MAIN_STORE') });
  return null;
}

/** The SCH store of a circle (made the first time it is needed) */
export async function schStore(conn: Db, circleId: number): Promise<number> {
  const p = await one('SELECT id FROM locations WHERE location_type=? AND circle_id=? AND COALESCE(is_active,1)=1 ORDER BY id LIMIT 1',
    [await placeTypeName('SCH_STORE'), circleId], conn);
  if (p) return Number(p.id);
  const c = await one('SELECT circle_name FROM circles WHERE id=?', [circleId], conn);
  if (!c) throw new AppError(400, 'Circle not found');
  return makePlace(conn, 'SCH_STORE', `SCH Store – ${c.circle_name}`, { circle_id: circleId, supplier_location_id: await firstOfType(conn, 'MAIN_STORE') });
}

/** The engineer's own stock (van stock), made the first time it is needed and linked to the service resource */
export async function engineerPlace(conn: Db, userId: number): Promise<number> {
  const p = await one('SELECT id FROM locations WHERE location_type=? AND owner_user_id=? AND COALESCE(is_active,1)=1 ORDER BY id LIMIT 1',
    [await placeTypeName('ENGINEER'), userId], conn);
  if (p) return Number(p.id);
  const sr = await one('SELECT id, circle_id FROM service_resources WHERE user_id=? AND is_active=1 ORDER BY id LIMIT 1', [userId], conn);
  const u = await one(`SELECT TRIM(CONCAT_WS(' ', first_name, last_name)) AS name, user_id FROM users WHERE id=?`, [userId], conn);
  if (!u) throw new AppError(400, 'User not found');
  const supplier = sr?.circle_id ? await schStore(conn, sr.circle_id) : await firstOfType(conn, 'MAIN_STORE');
  const id = await makePlace(conn, 'ENGINEER', `Engineer – ${u.name || u.user_id}`, { circle_id: sr?.circle_id || null, owner_user_id: userId, supplier_location_id: supplier });
  if (sr) await conn.query('UPDATE service_resources SET location_id=? , location_name=? WHERE id=?', [id, `Engineer – ${u.name || u.user_id}`, sr.id]);
  return id;
}

/** Where a place gets its stock from: engineer → SCH store → Main Store → Plant; NRC → Main Store; repair engineer → NRC */
export async function supplierOf(conn: Db, place: any): Promise<number | null> {
  if (place.supplier_location_id) return Number(place.supplier_location_id);
  switch (place.type_code || (await typeCodeOf(place))) {
    case 'ENGINEER': return place.circle_id ? schStore(conn, place.circle_id) : firstOfType(conn, 'MAIN_STORE');
    case 'SCH_STORE': return firstOfType(conn, 'MAIN_STORE');
    case 'MAIN_STORE': return firstOfType(conn, 'PLANT');
    case 'NRC': return firstOfType(conn, 'MAIN_STORE');
    case 'REPAIR_ENGINEER': return firstOfType(conn, 'NRC');
    default: return null;
  }
}

/** People who act for a place (to be told about requests and transfers) */
export async function peopleOf(conn: Db, placeId: number): Promise<number[]> {
  const p = await getPlace(conn, placeId);
  const ids = new Set<number>();
  if (p.owner_user_id) ids.add(Number(p.owner_user_id));
  const profiles = Object.entries(PROFILE_PLACES).filter(([, types]) => types.includes(p.type_code)).map(([name]) => name);
  if (profiles.length) {
    const [rows]: any = await conn.query(
      'SELECT u.id FROM users u JOIN user_profiles pr ON pr.id = u.profile_id WHERE pr.name IN (?) AND u.is_active=1', [profiles]);
    rows.forEach((r: any) => ids.add(Number(r.id)));
  }
  if (p.type_code === 'SCH_STORE' && p.circle_id) {
    const c = await one('SELECT battery_manager_id a, power_manager_id b, ev_manager_id c FROM circles WHERE id=?', [p.circle_id], conn);
    if (c) [c.a, c.b, c.c].filter(Boolean).forEach((x: any) => ids.add(Number(x)));
  }
  return [...ids];
}

// ---------------------------------------------------------------- products

export async function productByCode(conn: Db, code: string) {
  const p = await one('SELECT id, part_code, product_description, is_serialized FROM products WHERE part_code=?', [String(code || '').trim()], conn);
  if (!p) throw new AppError(400, `Part code "${code}" is not in the product master`);
  return p;
}

function cleanSerials(serials: unknown, qty: number, partCode: string): string[] {
  const list = (Array.isArray(serials) ? serials : String(serials || '').split(/[\s,;]+/)).map((s) => String(s).trim()).filter(Boolean);
  if (new Set(list).size !== list.length) throw new AppError(400, `${partCode}: the same serial number is given twice`);
  if (list.length !== qty) throw new AppError(400, `${partCode} is tracked by serial number – give ${qty} serial number(s), ${list.length} given`);
  return list;
}

// ---------------------------------------------------------------- moving stock

export interface Move {
  type: string; // STOCK_TXN_TYPE code
  productId: number;
  qty: number;
  status?: string; // STOCK_STATUS code, default OK
  serials?: string[];
  ref?: string | null;
  caseId?: number | null;
  saId?: number | null;
  transferId?: number | null;
  grnId?: number | null;
  remarks?: string | null;
  user: AuthUser;
}

async function txn(conn: Db, m: Move, from: number | null, to: number | null, qty: number, serial: string | null) {
  await conn.query(
    `INSERT INTO inventory_transactions (transaction_number, transaction_type, product_id, product_item_reference, from_location_id, to_location_id,
       case_id, service_appointment_id, quantity, transaction_at, reference_document, remarks, stock_status, serial_no, created_by_user_id, transfer_id, grn_id)
     VALUES (?,?,?,?,?,?,?,?,?,NOW(),?,?,?,?,?,?,?)`,
    [generateSerial('TXN'), await nm('STOCK_TXN_TYPE', m.type), m.productId, serial, from, to, m.caseId || null, m.saId || null, qty,
     m.ref || null, m.remarks || null, await nm('STOCK_STATUS', m.status || 'OK'), serial, m.user.id, m.transferId || null, m.grnId || null]);
}

/** Stock on hand of one product at one place */
export async function onHand(conn: Db, productId: number, placeId: number, status = 'OK'): Promise<number> {
  const st = await nm('STOCK_STATUS', status);
  const p = await one('SELECT is_serialized FROM products WHERE id=?', [productId], conn);
  const r = Number(p?.is_serialized)
    ? await one('SELECT COUNT(*) AS q FROM stock_serials WHERE product_id=? AND location_id=? AND stock_status=?', [productId, placeId, st], conn)
    : await one('SELECT COALESCE(SUM(qty),0) AS q FROM stock_lots WHERE product_id=? AND location_id=? AND stock_status=?', [productId, placeId, st], conn);
  return Number(r?.q || 0);
}

/** Put stock into a place. receivedAt keeps the original age so FIFO works along the chain. */
export async function addStock(conn: Db, placeId: number, m: Move, from: number | null = null, receivedAt?: string | null) {
  if (!(m.qty > 0)) throw new AppError(400, 'Quantity must be more than 0');
  const prod = await one('SELECT id, part_code, is_serialized FROM products WHERE id=?', [m.productId], conn);
  if (!prod) throw new AppError(400, 'Product not found');
  const st = await nm('STOCK_STATUS', m.status || 'OK');
  if (Number(prod.is_serialized)) {
    const serials = cleanSerials(m.serials, m.qty, prod.part_code);
    for (const s of serials) {
      const ex = await one('SELECT id, location_id, stock_status FROM stock_serials WHERE product_id=? AND serial_no=? FOR UPDATE', [prod.id, s], conn);
      if (ex && ex.location_id) throw new AppError(400, `${prod.part_code} serial ${s} is already in stock at another place`);
      if (ex) {
        await conn.query('UPDATE stock_serials SET location_id=?, stock_status=?, received_at=COALESCE(?, NOW()), transfer_id=NULL, last_txn=? WHERE id=?',
          [placeId, st, receivedAt || null, m.type, ex.id]);
      } else {
        await conn.query('INSERT INTO stock_serials (serial_no, product_id, location_id, stock_status, received_at, last_txn) VALUES (?,?,?,?,COALESCE(?, NOW()),?)',
          [s, prod.id, placeId, st, receivedAt || null, m.type]);
      }
      await txn(conn, m, from, placeId, 1, s);
    }
  } else {
    if (m.serials && (m.serials as any[]).length) throw new AppError(400, `${prod.part_code} is counted, not tracked by serial number`);
    await conn.query('INSERT INTO stock_lots (product_id, location_id, stock_status, qty, received_at, source_txn) VALUES (?,?,?,?,COALESCE(?, NOW()),?)',
      [prod.id, placeId, st, m.qty, receivedAt || null, m.type]);
    await txn(conn, m, from, placeId, m.qty, null);
  }
}

/**
 * Take stock out of a place, oldest first. Returns the oldest received date taken (to carry the age along).
 * inTransit: serials are kept with location NULL and the transfer id until received.
 */
export async function takeStock(conn: Db, placeId: number, m: Move, to: number | null = null): Promise<{ oldest: string | null; serials: string[] }> {
  if (!(m.qty > 0)) throw new AppError(400, 'Quantity must be more than 0');
  const prod = await one('SELECT id, part_code, is_serialized FROM products WHERE id=?', [m.productId], conn);
  if (!prod) throw new AppError(400, 'Product not found');
  const st = await nm('STOCK_STATUS', m.status || 'OK');
  const place = await one('SELECT name FROM locations WHERE id=?', [placeId], conn);
  const have = await onHand(conn, prod.id, placeId, m.status || 'OK');
  if (have < m.qty) {
    throw new AppError(400, `Not enough ${st === 'OK' ? '' : st + ' '}stock of ${prod.part_code} at ${place?.name}: ${have} available, ${m.qty} needed`);
  }
  if (Number(prod.is_serialized)) {
    let serials = m.serials && m.serials.length ? cleanSerials(m.serials, m.qty, prod.part_code) : [];
    if (!serials.length) {
      const [rows]: any = await conn.query(
        'SELECT serial_no FROM stock_serials WHERE product_id=? AND location_id=? AND stock_status=? ORDER BY received_at, id LIMIT ?', [prod.id, placeId, st, m.qty]);
      serials = rows.map((r: any) => r.serial_no);
    }
    let oldest: string | null = null;
    for (const s of serials) {
      const r = await one('SELECT id, received_at FROM stock_serials WHERE product_id=? AND serial_no=? AND location_id=? AND stock_status=? FOR UPDATE',
        [prod.id, s, placeId, st], conn);
      if (!r) throw new AppError(400, `${prod.part_code} serial ${s} is not in ${st} stock at ${place?.name}`);
      if (!oldest || r.received_at < oldest) oldest = r.received_at;
      await conn.query('UPDATE stock_serials SET location_id=NULL, transfer_id=?, last_txn=? WHERE id=?', [m.transferId || null, m.type, r.id]);
      await txn(conn, m, placeId, to, 1, s);
    }
    return { oldest, serials };
  }
  const [lots]: any = await conn.query(
    'SELECT id, qty, received_at FROM stock_lots WHERE product_id=? AND location_id=? AND stock_status=? AND qty>0 ORDER BY received_at, id FOR UPDATE', [prod.id, placeId, st]);
  let left = m.qty;
  const oldest = lots[0]?.received_at || null;
  for (const l of lots) {
    if (left <= 0) break;
    const take = Math.min(Number(l.qty), left);
    if (take >= Number(l.qty)) await conn.query('DELETE FROM stock_lots WHERE id=?', [l.id]);
    else await conn.query('UPDATE stock_lots SET qty=qty-? WHERE id=?', [take, l.id]);
    left -= take;
  }
  await txn(conn, m, placeId, to, m.qty, null);
  return { oldest, serials: [] };
}

/** Stock list of one or more places, by product and condition */
export async function stockAt(conn: Db, placeIds: number[]) {
  if (!placeIds.length) return [];
  const [rows] = await conn.query(
    `SELECT x.location_id, l.name AS place_name, x.product_id, p.part_code, p.product_description, p.is_serialized, x.stock_status, SUM(x.q) AS qty,
            MIN(x.received_at) AS oldest
       FROM (SELECT location_id, product_id, stock_status, qty AS q, received_at FROM stock_lots WHERE location_id IN (?)
             UNION ALL SELECT location_id, product_id, stock_status, 1, received_at FROM stock_serials WHERE location_id IN (?)) x
       JOIN products p ON p.id = x.product_id JOIN locations l ON l.id = x.location_id
      GROUP BY x.location_id, l.name, x.product_id, p.part_code, p.product_description, p.is_serialized, x.stock_status
      HAVING qty > 0 ORDER BY l.name, p.part_code, x.stock_status`, [placeIds, placeIds]);
  return rows as any[];
}

export { who };
