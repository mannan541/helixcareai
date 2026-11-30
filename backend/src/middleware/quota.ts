import { query, queryOne } from '../config/database';
import { getTenantId } from '../config/tenantContext';

type PlanLimits = {
  max_children: number | null;
  max_therapists: number | null;
  max_ai_queries_per_month: number | null;
  max_storage_mb: number | null;
  plan_name: string | null;
};

async function getTenantPlanLimits(tenantId: string): Promise<PlanLimits | null> {
  return queryOne<PlanLimits>(
    `SELECT p.max_children, p.max_therapists, p.max_ai_queries_per_month, p.max_storage_mb, p.name AS plan_name
     FROM tenants t
     LEFT JOIN saas_plans p ON p.id = t.plan_id
     WHERE t.id = $1`,
    [tenantId]
  );
}

export class QuotaExceededError extends Error {
  statusCode = 403;
  code = 'QUOTA_EXCEEDED';
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export async function enforceChildQuota(tenantId: string = getTenantId()): Promise<void> {
  const limits = await getTenantPlanLimits(tenantId);
  if (!limits || limits.max_children == null) return;
  const row = await queryOne<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM children WHERE tenant_id = $1 AND deleted_at IS NULL`,
    [tenantId]
  );
  const current = parseInt(row?.count ?? '0', 10);
  if (current >= limits.max_children) {
    throw new QuotaExceededError(
      `Your clinic has reached the ${limits.plan_name ?? 'current'} plan limit of ${limits.max_children} children. Please upgrade your plan to add more.`
    );
  }
}

export async function enforceTherapistQuota(tenantId: string = getTenantId()): Promise<void> {
  const limits = await getTenantPlanLimits(tenantId);
  if (!limits || limits.max_therapists == null) return;
  const row = await queryOne<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM users WHERE tenant_id = $1 AND role = 'therapist' AND deleted_at IS NULL AND disabled_at IS NULL`,
    [tenantId]
  );
  const current = parseInt(row?.count ?? '0', 10);
  if (current >= limits.max_therapists) {
    throw new QuotaExceededError(
      `Your clinic has reached the ${limits.plan_name ?? 'current'} plan limit of ${limits.max_therapists} therapists. Please upgrade your plan to add more.`
    );
  }
}

function currentPeriodMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function enforceAiQueryQuota(tenantId: string = getTenantId()): Promise<void> {
  const limits = await getTenantPlanLimits(tenantId);
  if (!limits || limits.max_ai_queries_per_month == null) return;
  const period = currentPeriodMonth();
  const row = await queryOne<{ ai_queries_count: number }>(
    `SELECT ai_queries_count FROM tenant_usage WHERE tenant_id = $1 AND period_month = $2`,
    [tenantId, period]
  );
  const current = row?.ai_queries_count ?? 0;
  if (current >= limits.max_ai_queries_per_month) {
    throw new QuotaExceededError(
      `Your clinic has reached its monthly AI query limit (${limits.max_ai_queries_per_month}) on the ${limits.plan_name ?? 'current'} plan. Please upgrade to continue.`
    );
  }
}

export async function recordAiQueryUsage(tenantId: string = getTenantId()): Promise<void> {
  const period = currentPeriodMonth();
  await query(
    `INSERT INTO tenant_usage (tenant_id, period_month, ai_queries_count)
     VALUES ($1, $2, 1)
     ON CONFLICT (tenant_id, period_month)
     DO UPDATE SET ai_queries_count = tenant_usage.ai_queries_count + 1, updated_at = NOW()`,
    [tenantId, period]
  ).catch((err) => console.error('[quota] recordAiQueryUsage failed:', err));
}
