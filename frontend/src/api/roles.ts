import { api } from './client';

export type AppModuleItem = {
  key: string;
  label: string;
  description: string;
  enabledForClinic: boolean;
};

export type BaseRoleType = 'admin' | 'therapist' | 'parent';

export type CustomRoleItem = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  baseRole: BaseRoleType;
  permissions: Record<string, boolean>;
  assignedUsers: Array<{
    id: string;
    fullName: string;
    email: string;
    role: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export async function listModules(): Promise<AppModuleItem[]> {
  const { data } = await api.get('/api/roles/modules');
  return data.modules;
}

export async function listRoles(): Promise<CustomRoleItem[]> {
  const { data } = await api.get('/api/roles');
  return data.roles;
}

export async function createRole(input: {
  name: string;
  description?: string | null;
  baseRole?: BaseRoleType;
  permissions: Record<string, boolean>;
}): Promise<CustomRoleItem> {
  const { data } = await api.post('/api/roles', input);
  return data.role;
}

export async function updateRole(
  id: string,
  input: {
    name?: string;
    description?: string | null;
    baseRole?: BaseRoleType;
    permissions?: Record<string, boolean>;
  }
): Promise<CustomRoleItem> {
  const { data } = await api.patch(`/api/roles/${id}`, input);
  return data.role;
}

export async function deleteRole(id: string): Promise<void> {
  await api.delete(`/api/roles/${id}`);
}

export async function assignRoleToUsers(
  roleId: string,
  userIds: string[],
  mode: 'add' | 'replace' = 'replace'
): Promise<{ assignedCount: number; message: string }> {
  const { data } = await api.post(`/api/roles/${roleId}/assign`, { userIds, mode });
  return data;
}

export async function unassignRoleFromUser(userId: string): Promise<void> {
  await api.delete(`/api/roles/users/${userId}`);
}
