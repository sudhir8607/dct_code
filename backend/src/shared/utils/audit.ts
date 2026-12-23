import { masterDb } from '../../config/db';

/**
 * Mirrors an entity mutation or workflow event into MySQL audit_events.
 * Failures are logged without blocking the primary MySQL transaction.
 */
export async function recordAudit(
  event: string,
  entity: string,
  id: string | number,
  actor: string,
  before: unknown,
  after: unknown
): Promise<void> {
  try {
    await masterDb.query(
      'INSERT INTO audit_events(event_type,entity_name,entity_id,actor,before_data,after_data) VALUES(?,?,?,?,?,?)',
      [
        event,
        entity,
        String(id),
        actor,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
      ]
    );
  } catch (err) {
    console.error('Audit mirror failed:', err);
  }
}
