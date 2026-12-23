import cors from 'cors';
import express from 'express';
import { env } from './config/env';
import assetsRoutes from './modules/assets/assets.routes';
import casesRoutes from './modules/cases/cases.routes';
import circlesRoutes from './modules/circles/circles.routes';
import contactsRoutes from './modules/contacts/contacts.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import healthRoutes from './modules/health/health.routes';
import { ALL_MODULES, STANDARD_MODULES } from './modules/modules.registry';
import authRoutes from './modules/auth/auth.routes';
import accessRoutes from './modules/access/access.routes';
import importRoutes from './modules/import/import.routes';
import callCentreRoutes from './modules/call-centre/call-centre.routes';
import lovRoutes from './modules/lov/lov.routes';
import fieldServiceRoutes from './modules/field-service/field-service.routes';
import approvalsRoutes from './modules/approvals/approvals.routes';
import closureRoutes from './modules/closure/closure.routes';
import paidRepairRoutes from './modules/paid-repair/paid-repair.routes';
import pmRoutes from './modules/pm/pm.routes';
import inventoryRoutes from './modules/inventory/inventory.routes';
import repairRoutes from './modules/repair/repair.routes';
import expenseRoutes from './modules/expenses/expenses.routes';
import vendorRoutes from './modules/vendor/vendor.routes';
import messageRoutes from './modules/messages/messages.routes';
import reportRoutes from './modules/reports/reports.routes';
import sapRoutes from './modules/sap/sap.routes';
import goLiveRoutes from './modules/golive/golive.routes';
import { ReferenceValuesService } from './modules/lov/lov.service';
import { requireAuth, requirePermission } from './shared/auth/auth.middleware';
import { UsersService } from './modules/users/users.service';
import { CrudService } from './shared/crud/crud.service';
import workflowRoutes from './modules/workflow/workflow.routes';
import { createCrudRouter } from './shared/crud/crud.routes';
import { errorHandler, notFoundHandler } from './shared/middleware/errorHandler';

const app = express();

app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: '10mb' }));

// Core platform endpoints
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
// Phase 15 – SAP link (its inbound call uses the SAP key, not a login)
app.use('/api/sap', sapRoutes);

// Phase 1: every route below needs a logged-in user
app.use('/api', requireAuth);
app.use('/api/access', accessRoutes);
app.use('/api/import', importRoutes);
app.use('/api/call-centre', callCentreRoutes);
app.use('/api/lov', lovRoutes);
app.use('/api/field', fieldServiceRoutes);
app.use('/api/approvals', approvalsRoutes);
app.use('/api/closure', closureRoutes);
app.use('/api/paid-repair', paidRepairRoutes);
app.use('/api/pm', pmRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/repair', repairRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/vendor', vendorRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/golive', goLiveRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/workflow', workflowRoutes);
app.get('/api/modules', (_req, res) => {
  res.json(ALL_MODULES.map((m) => ({ key: m.key, table: m.table, label: m.label, fields: m.fields })));
});

// Dedicated business modules
// Step 1.6 – without "View All", a user sees only cases they created, own, or are assigned to
app.use('/api/cases', requirePermission('cases'), (req, res, next) => {
  const u = req.user!;
  if (!u.isAdmin && !u.objects.cases?.viewAll) {
    res.locals.rowScope = {
      sql: 'owner_user_id = ? OR sch_user_id = ? OR engineer_user_id = ? OR created_by_user_id = ?',
      args: [u.id, u.id, u.id, u.id],
    };
  }
  next();
}, casesRoutes);

// Phase 4 – same rule for visits: without "View All", only visits where the user is the engineer or the SCH
const ownVisits = (req: any, res: any, next: any) => {
  const u = req.user!;
  if (!u.isAdmin && !u.objects[req.baseUrl.endsWith('vendor_service_appointments') ? 'vendor_service_appointments' : 'service_appointments']?.viewAll) {
    res.locals.rowScope = { sql: 'engineer_user_id = ? OR sch_user_id = ? OR created_by_user_id = ?', args: [u.id, u.id, u.id] };
  }
  next();
};
app.use('/api/service_appointments', ownVisits);
app.use('/api/vendor_service_appointments', ownVisits);
app.use('/api/assets', requirePermission('assets'), assetsRoutes);
app.use('/api/circles', requirePermission('circles'), circlesRoutes);
app.use('/api/contacts', requirePermission('contacts'), contactsRoutes);

// Standard CRUD modules
for (const mod of STANDARD_MODULES) {
  const service =
    mod.key === 'users' ? new UsersService(mod) : mod.key === 'reference_values' ? new ReferenceValuesService(mod) : new CrudService(mod);
  app.use(`/api/${mod.key}`, requirePermission(mod.key), createCrudRouter(mod, service));
}

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
