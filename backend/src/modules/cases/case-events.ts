import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';

/** Shared by case opening (Phase 3) and visits (Phase 4): case history lines and in-app notifications. */

export async function addCaseHistory(
  conn: PoolConnection | typeof masterDb,
  caseId: number,
  field: string,
  oldValue: unknown,
  newValue: unknown,
  by: string,
  remarks?: string | null
) {
  await conn.query(
    'INSERT INTO case_history (case_id, field_name, old_value, new_value, changed_by, remarks) VALUES (?,?,?,?,?,?)',
    [caseId, field, oldValue == null ? null : String(oldValue), newValue == null ? null : String(newValue), by, remarks || null]
  );
}

export async function notify(
  conn: PoolConnection | typeof masterDb,
  userId: number | null | undefined,
  title: string,
  message: string,
  objectType: string,
  objectId: number
) {
  if (!userId) return;
  await conn.query(
    'INSERT INTO notifications (recipient_user_id, title, message, object_type, object_id) VALUES (?,?,?,?,?)',
    [userId, title, message, objectType, objectId]
  );
}
