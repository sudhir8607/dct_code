import { masterDb } from '../../config/db';

const DASHBOARD_TABLES: Record<string, string> = {
  cases: 'cases',
  appointments: 'service_appointments',
  workOrders: 'work_orders',
  wcc: 'wcc_headers',
  invoices: 'vendor_invoices',
  expenses: 'expenses',
  repairs: 'repairs',
};

export async function getDashboardCounts(): Promise<Record<string, number>> {
  const stats: Record<string, number> = {};
  for (const [key, table] of Object.entries(DASHBOARD_TABLES)) {
    try {
      const [rows]: any = await masterDb.query(`SELECT COUNT(*) total FROM \`${table}\``);
      stats[key] = rows[0].total;
    } catch {
      stats[key] = 0;
    }
  }
  return stats;
}
