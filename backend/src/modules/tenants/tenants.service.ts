import { pool, query, queryOne } from '../../config/database';
import {
  ALL_MODULE_KEYS,
  DEFAULT_ROLE_PERMISSIONS,
  sanitizeEnabledModules,
  type AppModuleKey,
} from '../../config/modulesCatalog';
import * as authService from '../auth/auth.service';

export type SaasPlanRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  price_monthly_cents: number;
  price_yearly_cents: number;
  currency: string;
  max_children: number | null;
  max_therapists: number | null;
  max_ai_queries_per_month: number | null;
  max_storage_mb: number | null;
  features: Record<string, unknown>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type TenantRow = {
  id: string;
  name: string;
  slug: string;
  status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
  plan_id: string | null;
  trial_ends_at: string | null;
  access_expires_at: string | null;
  bandwidth_limit_mb: number | null;
  enabled_modules: AppModuleKey[] | null;
  subscription_status: string;
  contact_email: string | null;
  contact_phone: string | null;
  logo_url: string | null;
  primary_color: string | null;
  currency: string;
  timezone: string;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type TenantWithStats = TenantRow & {
  plan_slug: string | null;
  plan_name: string | null;
  price_monthly_cents: number | null;
  plan_bandwidth_mb: number | null;
  children_count: number;
  therapists_count: number;
  users_count: number;
  sessions_count: number;
  ai_queries_this_month: number;
  bandwidth_bytes_this_month: number;
};

const DEFAULT_SLOTS: Array<[string, string, string]> = [
  ['09:00 AM - 09:45 AM', '09:00', '09:45'],
  ['09:45 AM - 10:30 AM', '09:45', '10:30'],
  ['10:30 AM - 11:15 AM', '10:30', '11:15'],
  ['11:15 AM - 12:00 PM', '11:15', '12:00'],
  ['12:00 PM - 12:45 PM', '12:00', '12:45'],
  ['12:45 PM - 01:30 PM', '12:45', '13:30'],
  ['01:30 PM - 02:15 PM', '13:30', '14:15'],
  ['02:15 PM - 03:00 PM', '14:15', '15:00'],
];

function currentPeriodMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function slugifyClinicName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || `clinic-${Date.now()}`;
}

export async function listPlans(activeOnly = true): Promise<SaasPlanRow[]> {
  return query<SaasPlanRow>(
    activeOnly
      ? 'SELECT * FROM saas_plans WHERE is_active = true ORDER BY price_monthly_cents ASC'
      : 'SELECT * FROM saas_plans ORDER BY price_monthly_cents ASC'
  );
}

export async function findTenantBySlug(slug: string): Promise<TenantRow | null> {
  return queryOne<TenantRow>(
    'SELECT * FROM tenants WHERE slug = $1 AND deleted_at IS NULL',
    [slug.trim().toLowerCase()]
  );
}

export async function registerClinic(data: {
  clinicName: string;
  clinicSlug?: string;
  adminFullName: string;
  adminEmail: string;
  adminPassword: string;
  planSlug?: string;
  currency?: string;
  timezone?: string;
  contactPhone?: string;
  status?: 'trial' | 'active';
  enabledModules?: string[] | null;
  accessExpiresAt?: string | null;
  accessDurationDays?: number | null;
  bandwidthLimitMb?: number | null;
}): Promise<{
  tenant: TenantRow;
  adminUser: { id: string; email: string; full_name: string; role: string; tenant_id: string };
}> {
  const emailNorm = data.adminEmail.toLowerCase().trim();
  const existingUser = await authService.findUserByEmail(emailNorm);
  if (existingUser) {
    throw Object.assign(new Error('An account with this email already exists'), { statusCode: 409 });
  }

  let slug = data.clinicSlug ? slugifyClinicName(data.clinicSlug) : slugifyClinicName(data.clinicName);
  const existingSlug = await queryOne<{ id: string }>('SELECT id FROM tenants WHERE slug = $1', [slug]);
  if (existingSlug) {
    if (data.clinicSlug) {
      throw Object.assign(new Error('This clinic URL slug is already taken. Please choose another.'), { statusCode: 409 });
    }
    slug = `${slug}-${Math.floor(1000 + Math.random() * 9000)}`;
  }

  const planSlug = data.planSlug || 'starter';
  const plan = await queryOne<SaasPlanRow>('SELECT * FROM saas_plans WHERE slug = $1 AND is_active = true', [planSlug]);
  const planId = plan?.id ?? null;

  const passwordHash = await authService.hashPassword(data.adminPassword);
  const status = data.status ?? 'trial';
  const trialEndsAt = status === 'trial' ? new Date(Date.now() + 14 * 86400000).toISOString() : null;
  let accessExpiresAt = data.accessExpiresAt ?? null;
  if (!accessExpiresAt && data.accessDurationDays && data.accessDurationDays > 0) {
    accessExpiresAt = new Date(Date.now() + data.accessDurationDays * 86400000).toISOString();
  }
  const enabledModules = sanitizeEnabledModules(data.enabledModules);
  const bandwidthLimitMb =
    data.bandwidthLimitMb != null && data.bandwidthLimitMb > 0 ? Math.round(data.bandwidthLimitMb) : null;
  const currency = (data.currency || 'USD').toUpperCase().slice(0, 3);
  const timezone = data.timezone || 'UTC';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const tenantRes = await client.query<TenantRow>(
      `INSERT INTO tenants (name, slug, status, plan_id, trial_ends_at, access_expires_at, bandwidth_limit_mb, enabled_modules, subscription_status, contact_email, contact_phone, currency, timezone)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        data.clinicName.trim(),
        slug,
        status,
        planId,
        trialEndsAt,
        accessExpiresAt,
        bandwidthLimitMb,
        enabledModules ? JSON.stringify(enabledModules) : null,
        status === 'trial' ? 'trialing' : 'active',
        emailNorm,
        data.contactPhone?.trim() || null,
        currency,
        timezone,
      ]
    );
    const tenant = tenantRes.rows[0];

    const userRes = await client.query<{ id: string; email: string; full_name: string; role: string; tenant_id: string }>(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role, approved_at, is_active)
       VALUES ($1, $2, $3, $4, 'admin', NOW(), true)
       RETURNING id, email, full_name, role, tenant_id`,
      [tenant.id, emailNorm, passwordHash, data.adminFullName.trim()]
    );
    const adminUser = userRes.rows[0];

    // Seed initial dynamic roles (Admin, Therapist, Parent) for this clinic
    const seededRoles = [
      { name: 'Admin', slug: 'admin', baseRole: 'admin', description: 'Full clinic administration access across all enabled modules.', permissions: DEFAULT_ROLE_PERMISSIONS.admin },
      { name: 'Therapist', slug: 'therapist', baseRole: 'therapist', description: 'Clinical access to children, sessions, schedules, assessments, resources, analytics, reports, and AI assistant.', permissions: DEFAULT_ROLE_PERMISSIONS.therapist },
      { name: 'Parent', slug: 'parent', baseRole: 'parent', description: 'Parent portal access to their children, sessions, schedule, resources, billing, reports, and AI assistant.', permissions: DEFAULT_ROLE_PERMISSIONS.parent },
    ];
    let adminRoleId: string | null = null;
    for (const r of seededRoles) {
      const roleRes = await client.query<{ id: string }>(
        `INSERT INTO custom_roles (tenant_id, name, slug, description, is_system, base_role, permissions, created_by)
         VALUES ($1, $2, $3, $4, true, $5, $6::jsonb, $7)
         ON CONFLICT (tenant_id, slug) DO UPDATE SET base_role = EXCLUDED.base_role
         RETURNING id`,
        [tenant.id, r.name, r.slug, r.description, r.baseRole, JSON.stringify(r.permissions), adminUser.id]
      );
      if (r.slug === 'admin') adminRoleId = roleRes.rows[0]?.id ?? null;
    }
    if (adminRoleId) {
      await client.query(`UPDATE users SET custom_role_id = $1 WHERE id = $2`, [adminRoleId, adminUser.id]);
    }

    // Seed default clinic lookup options & appointment slots for this new tenant
    await client.query(
      `INSERT INTO therapy_centers (tenant_id, name) VALUES ($1, 'Main Center')`,
      [tenant.id]
    );
    await client.query(
      `INSERT INTO therapy_plans (tenant_id, name) VALUES ($1, 'Standard Plan'), ($1, 'Intensive Plan'), ($1, 'Early Intervention')`,
      [tenant.id]
    );
    for (const [label, start, end] of DEFAULT_SLOTS) {
      await client.query(
        `INSERT INTO clinic_slots (tenant_id, label, start_time, end_time, slot_type, created_by)
         VALUES ($1, $2, $3::time, $4::time, 'available', $5)`,
        [tenant.id, label, start, end, adminUser.id]
      );
    }

    await client.query('COMMIT');
    return { tenant, adminUser };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getTenantDetailWithUsage(tenantId: string) {
  const tenant = await queryOne<
    TenantRow & {
      plan_slug: string | null;
      plan_name: string | null;
      price_monthly_cents: number | null;
      max_children: number | null;
      max_therapists: number | null;
      max_ai_queries_per_month: number | null;
      max_storage_mb: number | null;
      max_bandwidth_mb: number | null;
      plan_features: Record<string, unknown> | null;
    }
  >(
    `SELECT t.*,
            p.slug AS plan_slug, p.name AS plan_name, p.price_monthly_cents,
            p.max_children, p.max_therapists, p.max_ai_queries_per_month, p.max_storage_mb, p.max_bandwidth_mb, p.features AS plan_features
     FROM tenants t
     LEFT JOIN saas_plans p ON p.id = t.plan_id
     WHERE t.id = $1`,
    [tenantId]
  );
  if (!tenant) return null;

  const period = currentPeriodMonth();
  const counts = await queryOne<{
    children_count: string;
    therapists_count: string;
    parents_count: string;
    sessions_count: string;
    ai_queries_count: number | null;
    bandwidth_bytes: string | null;
  }>(
    `SELECT
       (SELECT COUNT(*)::text FROM children WHERE tenant_id = $1 AND deleted_at IS NULL) AS children_count,
       (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role = 'therapist' AND deleted_at IS NULL AND disabled_at IS NULL) AS therapists_count,
       (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role = 'parent' AND deleted_at IS NULL AND disabled_at IS NULL) AS parents_count,
       (SELECT COUNT(*)::text FROM sessions WHERE tenant_id = $1 AND deleted_at IS NULL) AS sessions_count,
       (SELECT ai_queries_count FROM tenant_usage WHERE tenant_id = $1 AND period_month = $2) AS ai_queries_count,
       (SELECT bandwidth_bytes::text FROM tenant_usage WHERE tenant_id = $1 AND period_month = $2) AS bandwidth_bytes`,
    [tenantId, period]
  );

  const bandwidthBytes = parseInt(counts?.bandwidth_bytes ?? '0', 10) || 0;
  const effectiveBandwidthLimitMb = tenant.bandwidth_limit_mb ?? tenant.max_bandwidth_mb ?? null;
  const effectiveModules = sanitizeEnabledModules(tenant.enabled_modules) ?? ALL_MODULE_KEYS;

  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    status: tenant.status,
    trialEndsAt: tenant.trial_ends_at,
    accessExpiresAt: tenant.access_expires_at,
    bandwidthLimitMb: effectiveBandwidthLimitMb,
    enabledModules: effectiveModules,
    subscriptionStatus: tenant.subscription_status,
    contactEmail: tenant.contact_email,
    contactPhone: tenant.contact_phone,
    logoUrl: tenant.logo_url,
    primaryColor: tenant.primary_color,
    currency: tenant.currency,
    timezone: tenant.timezone,
    settings: tenant.settings ?? {},
    createdAt: tenant.created_at,
    plan: tenant.plan_id
      ? {
          id: tenant.plan_id,
          slug: tenant.plan_slug,
          name: tenant.plan_name,
          priceMonthlyCents: tenant.price_monthly_cents,
          maxChildren: tenant.max_children,
          maxTherapists: tenant.max_therapists,
          maxAiQueriesPerMonth: tenant.max_ai_queries_per_month,
          maxStorageMb: tenant.max_storage_mb,
          maxBandwidthMb: effectiveBandwidthLimitMb,
          features: tenant.plan_features ?? {},
        }
      : null,
    usage: {
      periodMonth: period,
      childrenCount: parseInt(counts?.children_count ?? '0', 10),
      therapistsCount: parseInt(counts?.therapists_count ?? '0', 10),
      parentsCount: parseInt(counts?.parents_count ?? '0', 10),
      sessionsCount: parseInt(counts?.sessions_count ?? '0', 10),
      aiQueriesThisMonth: counts?.ai_queries_count ?? 0,
      bandwidthBytesThisMonth: bandwidthBytes,
      bandwidthUsedMb: Math.round((bandwidthBytes / (1024 * 1024)) * 100) / 100,
    },
  };
}

export async function updateTenantSettings(
  tenantId: string,
  data: Partial<{
    name: string;
    contactEmail: string | null;
    contactPhone: string | null;
    logoUrl: string | null;
    primaryColor: string | null;
    currency: string;
    timezone: string;
    settings: Record<string, unknown>;
  }>
): Promise<TenantRow | null> {
  const rows = await query<TenantRow>(
    `UPDATE tenants SET
       name = COALESCE($2, name),
       contact_email = COALESCE($3, contact_email),
       contact_phone = COALESCE($4, contact_phone),
       logo_url = COALESCE($5, logo_url),
       primary_color = COALESCE($6, primary_color),
       currency = COALESCE($7, currency),
       timezone = COALESCE($8, timezone),
       settings = COALESCE($9::jsonb, settings),
       updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      tenantId,
      data.name?.trim(),
      data.contactEmail !== undefined ? (data.contactEmail?.trim() || null) : undefined,
      data.contactPhone !== undefined ? (data.contactPhone?.trim() || null) : undefined,
      data.logoUrl !== undefined ? (data.logoUrl?.trim() || null) : undefined,
      data.primaryColor !== undefined ? (data.primaryColor?.trim() || null) : undefined,
      data.currency ? data.currency.toUpperCase().slice(0, 3) : undefined,
      data.timezone?.trim(),
      data.settings ? JSON.stringify(data.settings) : undefined,
    ]
  );
  return rows[0] ?? null;
}

// ============== SUPER ADMIN OPERATIONS ==============

export async function getPlatformOverview() {
  const period = currentPeriodMonth();
  const row = await queryOne<{
    total_tenants: string;
    active_tenants: string;
    trial_tenants: string;
    suspended_tenants: string;
    total_children: string;
    total_therapists: string;
    total_sessions: string;
    ai_queries_this_month: string;
    mrr_cents: string;
  }>(
    `SELECT
       (SELECT COUNT(*)::text FROM tenants WHERE deleted_at IS NULL) AS total_tenants,
       (SELECT COUNT(*)::text FROM tenants WHERE deleted_at IS NULL AND status = 'active') AS active_tenants,
       (SELECT COUNT(*)::text FROM tenants WHERE deleted_at IS NULL AND status = 'trial') AS trial_tenants,
       (SELECT COUNT(*)::text FROM tenants WHERE deleted_at IS NULL AND status = 'suspended') AS suspended_tenants,
       (SELECT COUNT(*)::text FROM children WHERE deleted_at IS NULL) AS total_children,
       (SELECT COUNT(*)::text FROM users WHERE role = 'therapist' AND deleted_at IS NULL) AS total_therapists,
       (SELECT COUNT(*)::text FROM sessions WHERE deleted_at IS NULL) AS total_sessions,
       (SELECT COALESCE(SUM(ai_queries_count), 0)::text FROM tenant_usage WHERE period_month = $1) AS ai_queries_this_month,
       (SELECT COALESCE(SUM(p.price_monthly_cents), 0)::text
        FROM tenants t JOIN saas_plans p ON p.id = t.plan_id
        WHERE t.deleted_at IS NULL AND t.status = 'active') AS mrr_cents`,
    [period]
  );

  return {
    periodMonth: period,
    totalTenants: parseInt(row?.total_tenants ?? '0', 10),
    activeTenants: parseInt(row?.active_tenants ?? '0', 10),
    trialTenants: parseInt(row?.trial_tenants ?? '0', 10),
    suspendedTenants: parseInt(row?.suspended_tenants ?? '0', 10),
    totalChildren: parseInt(row?.total_children ?? '0', 10),
    totalTherapists: parseInt(row?.total_therapists ?? '0', 10),
    totalSessions: parseInt(row?.total_sessions ?? '0', 10),
    aiQueriesThisMonth: parseInt(row?.ai_queries_this_month ?? '0', 10),
    mrrCents: parseInt(row?.mrr_cents ?? '0', 10),
  };
}

export async function listAllTenants(opts: { search?: string; status?: string } = {}): Promise<TenantWithStats[]> {
  const period = currentPeriodMonth();
  const params: unknown[] = [period];
  const where: string[] = ['t.deleted_at IS NULL'];
  if (opts.status) {
    params.push(opts.status);
    where.push(`t.status = $${params.length}`);
  }
  if (opts.search?.trim()) {
    params.push(`%${opts.search.trim()}%`);
    where.push(`(t.name ILIKE $${params.length} OR t.slug ILIKE $${params.length} OR t.contact_email ILIKE $${params.length})`);
  }
  const rows = await query<
    TenantRow & {
      plan_slug: string | null;
      plan_name: string | null;
      price_monthly_cents: number | null;
      plan_bandwidth_mb: number | null;
      children_count: string;
      therapists_count: string;
      users_count: string;
      sessions_count: string;
      ai_queries_this_month: string;
      bandwidth_bytes_this_month: string;
    }
  >(
    `SELECT t.*,
            p.slug AS plan_slug, p.name AS plan_name, p.price_monthly_cents, p.max_bandwidth_mb AS plan_bandwidth_mb,
            (SELECT COUNT(*)::text FROM children c WHERE c.tenant_id = t.id AND c.deleted_at IS NULL) AS children_count,
            (SELECT COUNT(*)::text FROM users u WHERE u.tenant_id = t.id AND u.role = 'therapist' AND u.deleted_at IS NULL) AS therapists_count,
            (SELECT COUNT(*)::text FROM users u WHERE u.tenant_id = t.id AND u.role <> 'super_admin' AND u.deleted_at IS NULL) AS users_count,
            (SELECT COUNT(*)::text FROM sessions s WHERE s.tenant_id = t.id AND s.deleted_at IS NULL) AS sessions_count,
            COALESCE((SELECT tu.ai_queries_count FROM tenant_usage tu WHERE tu.tenant_id = t.id AND tu.period_month = $1), 0)::text AS ai_queries_this_month,
            COALESCE((SELECT tu.bandwidth_bytes FROM tenant_usage tu WHERE tu.tenant_id = t.id AND tu.period_month = $1), 0)::text AS bandwidth_bytes_this_month
     FROM tenants t
     LEFT JOIN saas_plans p ON p.id = t.plan_id
     WHERE ${where.join(' AND ')}
     ORDER BY t.created_at DESC`,
    params
  );

  return rows.map((r) => ({
    ...r,
    children_count: parseInt(r.children_count, 10),
    therapists_count: parseInt(r.therapists_count, 10),
    users_count: parseInt(r.users_count, 10),
    sessions_count: parseInt(r.sessions_count, 10),
    ai_queries_this_month: parseInt(r.ai_queries_this_month, 10),
    bandwidth_bytes_this_month: parseInt(r.bandwidth_bytes_this_month, 10) || 0,
  }));
}

export async function updateTenantBySuperAdmin(
  id: string,
  data: Partial<{
    name: string;
    status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
    planId: string | null;
    trialEndsAt: string | null;
    accessExpiresAt: string | null;
    accessDurationDays: number | null;
    bandwidthLimitMb: number | null;
    enabledModules: string[] | null;
    currency: string;
    timezone: string;
  }>
): Promise<TenantRow | null> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  const push = (col: string, val: unknown, cast = '') => {
    params.push(val);
    sets.push(`${col} = $${params.length}${cast}`);
  };

  if (data.name !== undefined) push('name', data.name.trim());
  if (data.status !== undefined) push('status', data.status);
  if (data.planId !== undefined) push('plan_id', data.planId);
  if (data.trialEndsAt !== undefined) push('trial_ends_at', data.trialEndsAt);
  if (data.accessExpiresAt !== undefined) {
    push('access_expires_at', data.accessExpiresAt);
  } else if (data.accessDurationDays !== undefined) {
    const exp =
      data.accessDurationDays && data.accessDurationDays > 0
        ? new Date(Date.now() + data.accessDurationDays * 86400000).toISOString()
        : null;
    push('access_expires_at', exp);
  }
  if (data.bandwidthLimitMb !== undefined) {
    push(
      'bandwidth_limit_mb',
      data.bandwidthLimitMb != null && data.bandwidthLimitMb > 0 ? Math.round(data.bandwidthLimitMb) : null
    );
  }
  if (data.enabledModules !== undefined) {
    const sanitized = sanitizeEnabledModules(data.enabledModules);
    push('enabled_modules', sanitized ? JSON.stringify(sanitized) : null, '::jsonb');
  }
  if (data.currency !== undefined) push('currency', data.currency.toUpperCase().slice(0, 3));
  if (data.timezone !== undefined) push('timezone', data.timezone.trim());

  if (sets.length === 0) {
    return queryOne<TenantRow>('SELECT * FROM tenants WHERE id = $1 AND deleted_at IS NULL', [id]);
  }

  const rows = await query<TenantRow>(
    `UPDATE tenants SET ${sets.join(', ')}, updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    params
  );
  return rows[0] ?? null;
}

export async function createPlan(data: {
  slug: string;
  name: string;
  description?: string;
  priceMonthlyCents: number;
  priceYearlyCents?: number;
  currency?: string;
  maxChildren?: number | null;
  maxTherapists?: number | null;
  maxAiQueriesPerMonth?: number | null;
  maxStorageMb?: number | null;
  features?: Record<string, unknown>;
}): Promise<SaasPlanRow> {
  const rows = await query<SaasPlanRow>(
    `INSERT INTO saas_plans (slug, name, description, price_monthly_cents, price_yearly_cents, currency, max_children, max_therapists, max_ai_queries_per_month, max_storage_mb, features)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
     RETURNING *`,
    [
      slugifyClinicName(data.slug),
      data.name.trim(),
      data.description?.trim() ?? null,
      data.priceMonthlyCents,
      data.priceYearlyCents ?? data.priceMonthlyCents * 10,
      (data.currency ?? 'USD').toUpperCase().slice(0, 3),
      data.maxChildren ?? null,
      data.maxTherapists ?? null,
      data.maxAiQueriesPerMonth ?? null,
      data.maxStorageMb ?? null,
      JSON.stringify(data.features ?? {}),
    ]
  );
  return rows[0];
}

export async function updatePlan(
  id: string,
  data: Partial<{
    name: string;
    description: string | null;
    priceMonthlyCents: number;
    priceYearlyCents: number;
    maxChildren: number | null;
    maxTherapists: number | null;
    maxAiQueriesPerMonth: number | null;
    maxStorageMb: number | null;
    isActive: boolean;
    features: Record<string, unknown>;
  }>
): Promise<SaasPlanRow | null> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  const push = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
  };
  if (data.name !== undefined) push('name', data.name.trim());
  if (data.description !== undefined) push('description', data.description?.trim() ?? null);
  if (data.priceMonthlyCents !== undefined) push('price_monthly_cents', data.priceMonthlyCents);
  if (data.priceYearlyCents !== undefined) push('price_yearly_cents', data.priceYearlyCents);
  if (data.maxChildren !== undefined) push('max_children', data.maxChildren);
  if (data.maxTherapists !== undefined) push('max_therapists', data.maxTherapists);
  if (data.maxAiQueriesPerMonth !== undefined) push('max_ai_queries_per_month', data.maxAiQueriesPerMonth);
  if (data.maxStorageMb !== undefined) push('max_storage_mb', data.maxStorageMb);
  if (data.isActive !== undefined) push('is_active', data.isActive);
  if (data.features !== undefined) {
    params.push(JSON.stringify(data.features));
    sets.push(`features = $${params.length}::jsonb`);
  }
  if (sets.length === 0) return queryOne<SaasPlanRow>('SELECT * FROM saas_plans WHERE id = $1', [id]);
  const rows = await query<SaasPlanRow>(
    `UPDATE saas_plans SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
    params
  );
  return rows[0] ?? null;
}
