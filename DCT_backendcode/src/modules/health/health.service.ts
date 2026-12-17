import { auditDb, masterDb } from '../../config/db';

export async function checkHealth() {
  await masterDb.query('SELECT 1');
  let pg = 'not_configured';
  try {
    await auditDb.query('SELECT 1');
    pg = 'connected';
  } catch {
    // PostgreSQL audit mirror is optional in degraded environments
  }
  return { status: 'ok', mysql: 'connected', postgres: pg };
}
