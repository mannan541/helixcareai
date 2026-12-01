import { api } from './client';
import type { TenantSummary, User } from './types';

export type TenantLoginOption = {
  id: string;
  name: string;
  slug: string;
  role: string;
};

export type LoginResult =
  | { requiresTenantSelection?: false; user: User; tenant?: TenantSummary; token: string }
  | { requiresTenantSelection: true; tenants: TenantLoginOption[] };

export async function login(email: string, password: string, tenantId?: string): Promise<LoginResult> {
  const { data } = await api.post('/api/auth/login', {
    email,
    password,
    ...(tenantId ? { tenantId } : {}),
  });
  return data;
}

export async function register(input: {
  email: string;
  password: string;
  fullName: string;
  role: string;
  clinicSlug?: string;
}): Promise<{ user: User; message?: string }> {
  const { data } = await api.post('/api/auth/register', input);
  return data;
}

export async function me(): Promise<{ user: User; tenant?: TenantSummary }> {
  const { data } = await api.get('/api/auth/me');
  return { user: data.user, tenant: data.tenant };
}

export async function updateProfile(input: {
  fullName?: string;
  password?: string;
  currentPassword?: string;
  mobileNumber?: string | null;
  showMobileToParents?: boolean;
}): Promise<User> {
  const { data } = await api.patch('/api/auth/profile', input);
  return data.user;
}

export async function dashboardCounts(): Promise<{
  children: number;
  sessions: number;
  totalAppointments: number;
  pendingAppointments: number;
}> {
  const { data } = await api.get('/api/auth/dashboard/counts');
  return data;
}

export async function listTherapists(q?: string): Promise<User[]> {
  const { data } = await api.get('/api/auth/therapists', { params: { q, limit: 100 } });
  return data.users;
}
