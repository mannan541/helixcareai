import express, { Request } from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { errorHandler } from './middleware/errorHandler';
import openApiSpec from './openapi.json';
import authRoutes from './modules/auth/auth.routes';
import adminRoutes from './modules/admin/admin.routes';

function specWithServer(req: Request): typeof openApiSpec & { servers: Array<{ url: string; description: string }> } {
  const baseUrl = `${req.protocol}://${req.get('host') ?? 'localhost:3000'}`;
  return { ...openApiSpec, servers: [{ url: baseUrl, description: 'This server' }] };
}
import childrenRoutes from './modules/children/children.routes';
import sessionsRoutes from './modules/sessions/sessions.routes';
import chatRoutes from './modules/chat/chat.routes';
import analyticsRoutes from './modules/analytics/analytics.routes';
import aiRoutes from './modules/ai/aiRoutes';
import notificationsRoutes from './modules/notifications/notifications.routes';
import appointmentsRoutes from './modules/appointments/appointments.routes';
import reportsRoutes from './modules/reports/reports.routes';
import assessmentsRoutes from './modules/assessments/assessments.routes';
import resourcesRoutes from './modules/resources/resources.routes';
import billingRoutes from './modules/billing/billing.routes';
import tenantsRoutes from './modules/tenants/tenants.routes';
import superAdminRoutes from './modules/tenants/superAdmin.routes';
import rolesRoutes from './modules/roles/roles.routes';
import auditRoutes from './modules/audit/audit.routes';
import { authMiddleware } from './middleware/auth';
import { requireModule } from './middleware/permissions';

const app = express();

const extraOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Allow Flutter web, frontend/backend Vercel hosts, custom SaaS domains, and localhost
app.use(
  cors({
    origin: (origin, cb) => {
      const allowed =
        !origin ||
        extraOrigins.includes(origin) ||
        /^https:\/\/(helixcareaifrontend|mobile|helixcareai|helixacareai)[\w.-]*\.vercel\.app$/i.test(origin) ||
        /^https:\/\/[\w-]+\.helixcareai\.com$/i.test(origin) ||
        /^https:\/\/helixcareai\.com$/i.test(origin) ||
        /^http:\/\/localhost(:\d+)?$/i.test(origin) ||
        /^http:\/\/127\.0\.0\.1(:\d+)?$/i.test(origin) ||
        /^http:\/\/\[::1\](:\d+)?$/i.test(origin);
      cb(null, allowed ? origin || true : false);
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

app.use('/api/auth', authRoutes);
app.use('/api/tenants', tenantsRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/roles', rolesRoutes);
app.use('/api/activity-logs', auditRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/children', authMiddleware, requireModule('children'), childrenRoutes);
app.use('/api/sessions', authMiddleware, requireModule('sessions'), sessionsRoutes);
app.use('/api/chat', authMiddleware, requireModule('ai_chat'), chatRoutes);
app.use('/api/ai', authMiddleware, requireModule('ai_chat'), aiRoutes);
app.use('/api/analytics', authMiddleware, requireModule('analytics'), analyticsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/appointments', authMiddleware, requireModule('appointments'), appointmentsRoutes);
app.use('/api/reports', authMiddleware, requireModule('reports'), reportsRoutes);
app.use('/api/assessments', authMiddleware, requireModule('assessments'), assessmentsRoutes);
app.use('/api/resources', authMiddleware, requireModule('resources'), resourcesRoutes);
app.use('/api/billing', authMiddleware, requireModule('billing'), billingRoutes);

app.get('/api-docs/spec', (req, res) => res.json(specWithServer(req)));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(null, { customSiteTitle: 'HelixCareAI API', swaggerOptions: { url: '/api-docs/spec' } }));

app.get('/', (_req, res) => res.json({ name: 'HelixCareAI API', status: 'ok', docs: '/api-docs', health: '/health' }));
app.get('/api', (_req, res) => res.json({ name: 'HelixCareAI API', status: 'ok', docs: '/api-docs', health: '/health' }));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use((_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

app.use(errorHandler);

export default app;
