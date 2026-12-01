import { api } from './client';
import type { SaasPlan, TenantDetail, TenantSummary, User } from './types';

export async function listPublicPlans(): Promise<SaasPlan[]> {
  const { data } = await api.get('/api/tenants/plans');
  return data.plans;
}

export async function resolveClinic(slug: string): Promise<TenantSummary> {
  const { data } = await api.get(`/api/tenants/resolve/${encodeURIComponent(slug)}`);
  return data.tenant;
}

export async function registerClinic(input: {
  clinicName: string;
  clinicSlug?: string;
  adminFullName: string;
  adminEmail: string;
  adminPassword: string;
  planSlug?: string;
  currency?: string;
  timezone?: string;
  contactPhone?: string;
}): Promise<{ token: string; user: User; tenant: TenantSummary; message: string }> {
  const { data } = await api.post('/api/tenants/register', input);
  return data;
}

export async function getCurrentTenant(): Promise<TenantDetail> {
  const { data } = await api.get('/api/tenants/current');
  return data.tenant;
}

export async function updateCurrentTenant(input: {
  name?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  currency?: string;
  timezone?: string;
}): Promise<TenantDetail> {
  const { data } = await api.patch('/api/tenants/current', input);
  return data.tenant;
}

// ============== SUPER ADMIN ==============

export type PlatformOverview = {
  periodMonth: string;
  totalTenants: number;
  activeTenants: number;
  trialTenants: number;
  suspendedTenants: number;
  totalChildren: number;
  totalTherapists: number;
  totalSessions: number;
  aiQueriesThisMonth: number;
  mrrCents: number;
};

export type SuperAdminTenantItem = {
  id: string;
  name: string;
  slug: string;
  status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
  planId: string | null;
  planSlug: string | null;
  planName: string | null;
  priceMonthlyCents: number | null;
  trialEndsAt: string | null;
  accessExpiresAt: string | null;
  bandwidthLimitMb: number | null;
  customBandwidthLimitMb: number | null;
  enabledModules: string[] | null;
  contactEmail: string | null;
  contactPhone: string | null;
  currency: string;
  timezone: string;
  createdAt: string;
  stats: {
    childrenCount: number;
    therapistsCount: number;
    usersCount: number;
    sessionsCount: number;
    aiQueriesThisMonth: number;
    bandwidthBytesThisMonth: number;
    bandwidthUsedMb: number;
  };
};

export async function getSuperAdminOverview(): Promise<PlatformOverview> {
  const { data } = await api.get('/api/super-admin/overview');
  return data;
}

export async function listSuperAdminTenants(params?: { q?: string; status?: string }): Promise<SuperAdminTenantItem[]> {
  const { data } = await api.get('/api/super-admin/tenants', { params });
  return data.tenants;
}

export async function createSuperAdminTenant(input: {
  clinicName: string;
  clinicSlug?: string;
  adminFullName: string;
  adminEmail: string;
  adminPassword: string;
  contactPhone?: string;
  planSlug?: string;
  currency?: string;
  status?: 'trial' | 'active';
  enabledModules?: string[] | null;
  accessExpiresAt?: string | null;
  accessDurationDays?: number | null;
  bandwidthLimitMb?: number | null;
}) {
  const { data } = await api.post('/api/super-admin/tenants', input);
  return data;
}

export async function updateSuperAdminTenant(
  id: string,
  input: Partial<{
    name: string;
    status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
    planId: string | null;
    currency: string;
    enabledModules: string[] | null;
    accessExpiresAt: string | null;
    accessDurationDays: number | null;
    bandwidthLimitMb: number | null;
  }>
) {
  const { data } = await api.patch(`/api/super-admin/tenants/${id}`, input);
  return data.tenant;
}

export async function listSuperAdminPlans(): Promise<
  Array<{
    id: string;
    slug: string;
    name: string;
    price_monthly_cents: number;
    currency: string;
    max_children: number | null;
    max_therapists: number | null;
    max_ai_queries_per_month: number | null;
    is_active: boolean;
  }>
> {
  const { data } = await api.get('/api/super-admin/plans');
  return data.plans;
}
