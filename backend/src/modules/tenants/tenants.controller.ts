import { Request, Response } from 'express';
import { getTenantId } from '../../config/tenantContext';
import { signToken } from '../auth/auth.service';
import * as tenantsService from './tenants.service';

export async function listPublicPlans(_req: Request, res: Response): Promise<void> {
  const plans = await tenantsService.listPlans(true);
  res.json({
    plans: plans.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      priceMonthlyCents: p.price_monthly_cents,
      priceYearlyCents: p.price_yearly_cents,
      currency: p.currency,
      maxChildren: p.max_children,
      maxTherapists: p.max_therapists,
      maxAiQueriesPerMonth: p.max_ai_queries_per_month,
      maxStorageMb: p.max_storage_mb,
      features: p.features,
    })),
  });
}

export async function resolveClinicBySlug(req: Request, res: Response): Promise<void> {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const tenant = await tenantsService.findTenantBySlug(slug);
  if (!tenant || tenant.status === 'suspended' || tenant.status === 'cancelled') {
    res.status(404).json({ error: 'Clinic not found' });
    return;
  }
  res.json({
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      logoUrl: tenant.logo_url,
      primaryColor: tenant.primary_color,
      currency: tenant.currency,
    },
  });
}

export async function registerClinic(req: Request, res: Response): Promise<void> {
  const {
    clinicName,
    clinicSlug,
    adminFullName,
    adminEmail,
    adminPassword,
    planSlug,
    currency,
    timezone,
    contactPhone,
  } = req.body as {
    clinicName: string;
    clinicSlug?: string;
    adminFullName: string;
    adminEmail: string;
    adminPassword: string;
    planSlug?: string;
    currency?: string;
    timezone?: string;
    contactPhone?: string;
  };

  const { tenant, adminUser } = await tenantsService.registerClinic({
    clinicName,
    clinicSlug,
    adminFullName,
    adminEmail,
    adminPassword,
    planSlug,
    currency,
    timezone,
    contactPhone,
  });

  const token = signToken({
    userId: adminUser.id,
    email: adminUser.email,
    role: adminUser.role,
    tenantId: tenant.id,
  });

  res.status(201).json({
    token,
    user: {
      id: adminUser.id,
      tenantId: tenant.id,
      email: adminUser.email,
      fullName: adminUser.full_name,
      role: adminUser.role,
      title: null,
    },
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      currency: tenant.currency,
      timezone: tenant.timezone,
      logoUrl: tenant.logo_url,
      primaryColor: tenant.primary_color,
    },
    message: 'Clinic workspace created! Your 14-day free trial has started.',
  });
}

export async function getCurrentTenant(_req: Request, res: Response): Promise<void> {
  const tenantId = getTenantId();
  const detail = await tenantsService.getTenantDetailWithUsage(tenantId);
  if (!detail) {
    res.status(404).json({ error: 'Tenant not found' });
    return;
  }
  res.json({ tenant: detail });
}

export async function updateCurrentTenant(req: Request, res: Response): Promise<void> {
  const tenantId = getTenantId();
  const { name, contactEmail, contactPhone, logoUrl, primaryColor, currency, timezone, settings } = req.body as {
    name?: string;
    contactEmail?: string | null;
    contactPhone?: string | null;
    logoUrl?: string | null;
    primaryColor?: string | null;
    currency?: string;
    timezone?: string;
    settings?: Record<string, unknown>;
  };

  const updated = await tenantsService.updateTenantSettings(tenantId, {
    name,
    contactEmail,
    contactPhone,
    logoUrl,
    primaryColor,
    currency,
    timezone,
    settings,
  });
  if (!updated) {
    res.status(404).json({ error: 'Tenant not found' });
    return;
  }
  const detail = await tenantsService.getTenantDetailWithUsage(tenantId);
  res.json({ tenant: detail });
}

// ============== SUPER ADMIN CONTROLLERS ==============

export async function superAdminOverview(_req: Request, res: Response): Promise<void> {
  const overview = await tenantsService.getPlatformOverview();
  res.json(overview);
}

export async function superAdminListTenants(req: Request, res: Response): Promise<void> {
  const search = (req.query.q as string)?.trim() || undefined;
  const status = (req.query.status as string)?.trim() || undefined;
  const rows = await tenantsService.listAllTenants({ search, status });
  res.json({
    tenants: rows.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      status: t.status,
      planId: t.plan_id,
      planSlug: t.plan_slug,
      planName: t.plan_name,
      priceMonthlyCents: t.price_monthly_cents,
      trialEndsAt: t.trial_ends_at,
      accessExpiresAt: t.access_expires_at,
      bandwidthLimitMb: t.bandwidth_limit_mb ?? t.plan_bandwidth_mb ?? null,
      customBandwidthLimitMb: t.bandwidth_limit_mb,
      enabledModules: t.enabled_modules,
      contactEmail: t.contact_email,
      contactPhone: t.contact_phone,
      currency: t.currency,
      timezone: t.timezone,
      createdAt: t.created_at,
      stats: {
        childrenCount: t.children_count,
        therapistsCount: t.therapists_count,
        usersCount: t.users_count,
        sessionsCount: t.sessions_count,
        aiQueriesThisMonth: t.ai_queries_this_month,
        bandwidthBytesThisMonth: t.bandwidth_bytes_this_month,
        bandwidthUsedMb: Math.round((t.bandwidth_bytes_this_month / (1024 * 1024)) * 100) / 100,
      },
    })),
  });
}

export async function superAdminCreateTenant(req: Request, res: Response): Promise<void> {
  const {
    clinicName,
    clinicSlug,
    adminFullName,
    adminEmail,
    adminPassword,
    planSlug,
    currency,
    timezone,
    contactPhone,
    status,
    enabledModules,
    accessExpiresAt,
    accessDurationDays,
    bandwidthLimitMb,
  } = req.body as {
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
  };

  const { tenant, adminUser } = await tenantsService.registerClinic({
    clinicName,
    clinicSlug,
    adminFullName,
    adminEmail,
    adminPassword,
    planSlug,
    currency,
    timezone,
    contactPhone,
    status: status ?? 'active',
    enabledModules,
    accessExpiresAt,
    accessDurationDays,
    bandwidthLimitMb,
  });

  res.status(201).json({
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      currency: tenant.currency,
      enabledModules: tenant.enabled_modules,
      accessExpiresAt: tenant.access_expires_at,
      bandwidthLimitMb: tenant.bandwidth_limit_mb,
    },
    adminUser: {
      id: adminUser.id,
      email: adminUser.email,
      fullName: adminUser.full_name,
    },
  });
}

export async function superAdminUpdateTenant(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const {
    name,
    status,
    planId,
    trialEndsAt,
    accessExpiresAt,
    accessDurationDays,
    bandwidthLimitMb,
    enabledModules,
    currency,
    timezone,
  } = req.body as {
    name?: string;
    status?: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
    planId?: string | null;
    trialEndsAt?: string | null;
    accessExpiresAt?: string | null;
    accessDurationDays?: number | null;
    bandwidthLimitMb?: number | null;
    enabledModules?: string[] | null;
    currency?: string;
    timezone?: string;
  };
  const updated = await tenantsService.updateTenantBySuperAdmin(id, {
    name,
    status,
    planId,
    trialEndsAt,
    accessExpiresAt,
    accessDurationDays,
    bandwidthLimitMb,
    enabledModules,
    currency,
    timezone,
  });
  if (!updated) {
    res.status(404).json({ error: 'Tenant not found' });
    return;
  }
  res.json({ tenant: updated });
}

export async function superAdminListPlans(_req: Request, res: Response): Promise<void> {
  const plans = await tenantsService.listPlans(false);
  res.json({ plans });
}

export async function superAdminCreatePlan(req: Request, res: Response): Promise<void> {
  const plan = await tenantsService.createPlan(req.body);
  res.status(201).json({ plan });
}

export async function superAdminUpdatePlan(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const plan = await tenantsService.updatePlan(id, req.body);
  if (!plan) {
    res.status(404).json({ error: 'Plan not found' });
    return;
  }
  res.json({ plan });
}
