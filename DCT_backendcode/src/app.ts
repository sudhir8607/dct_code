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
import workflowRoutes from './modules/workflow/workflow.routes';
import { createCrudRouter } from './shared/crud/crud.routes';
import { errorHandler, notFoundHandler } from './shared/middleware/errorHandler';

const app = express();

app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: '10mb' }));

// Core platform endpoints
app.use('/api/health', healthRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/workflow', workflowRoutes);
app.get('/api/modules', (_req, res) => {
  res.json(ALL_MODULES.map((m) => ({ key: m.key, table: m.table, label: m.label, fields: m.fields })));
});

// Dedicated business modules
app.use('/api/cases', casesRoutes);
app.use('/api/assets', assetsRoutes);
app.use('/api/circles', circlesRoutes);
app.use('/api/contacts', contactsRoutes);

// Standard CRUD modules
for (const mod of STANDARD_MODULES) {
  app.use(`/api/${mod.key}`, createCrudRouter(mod));
}

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
