import { Request, Response } from 'express';
import { APP_MODULES } from '../../config/modulesCatalog';
import * as auditService from '../audit/audit.service';
import * as rolesService from './roles.service';

export async function listModules(req: Request, res: Response): Promise<void> {
  const enabledSet = req.enabledModules ? new Set(req.enabledModules) : null;
  const modules = APP_MODULES.map((m) => ({
    ...m,
    enabledForClinic: enabledSet ? enabledSet.has(m.key) : true,
  }));
  res.json({ modules });
}

export async function listRoles(_req: Request, res: Response): Promise<void> {
  const roles = await rolesService.listRoles();
  res.json({
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      description: r.description,
      isSystem: r.is_system,
      baseRole: r.base_role,
      permissions: r.permissions,
      assignedUsers: r.assigned_users.map((u) => ({
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        role: u.role,
      })),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
}

export async function createRole(req: Request, res: Response): Promise<void> {
  const { name, description, baseRole, permissions } = req.body as {
    name: string;
    description?: string | null;
    baseRole?: rolesService.BaseRoleType;
    permissions: Record<string, unknown>;
  };
  const role = await rolesService.createRole(req.user!.userId, { name, description, baseRole, permissions });
  await auditService
    .log({
      action: 'custom_role_created',
      adminId: req.user!.userId,
      details: { roleId: role.id, name: role.name, baseRole: role.base_role, permissions: role.permissions },
    })
    .catch(() => {});
  res.status(201).json({
    role: {
      id: role.id,
      name: role.name,
      slug: role.slug,
      description: role.description,
      isSystem: role.is_system,
      baseRole: role.base_role,
      permissions: role.permissions,
      assignedUsers: [],
      createdAt: role.created_at,
      updatedAt: role.updated_at,
    },
  });
}

export async function updateRole(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const { name, description, baseRole, permissions } = req.body as {
    name?: string;
    description?: string | null;
    baseRole?: rolesService.BaseRoleType;
    permissions?: Record<string, unknown>;
  };
  const updated = await rolesService.updateRole(id, { name, description, baseRole, permissions });
  if (!updated) {
    res.status(404).json({ error: 'Role not found' });
    return;
  }
  await auditService
    .log({
      action: 'custom_role_updated',
      adminId: req.user!.userId,
      details: { roleId: updated.id, name: updated.name, baseRole: updated.base_role, permissions: updated.permissions },
    })
    .catch(() => {});
  res.json({
    role: {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      isSystem: updated.is_system,
      baseRole: updated.base_role,
      permissions: updated.permissions,
      updatedAt: updated.updated_at,
    },
  });
}

export async function deleteRole(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const ok = await rolesService.deleteRole(id);
  if (!ok) {
    res.status(404).json({ error: 'Role not found or cannot be deleted' });
    return;
  }
  await auditService
    .log({
      action: 'custom_role_deleted',
      adminId: req.user!.userId,
      details: { roleId: id },
    })
    .catch(() => {});
  res.json({ message: 'Role deleted. Assigned users reverted to their base role permissions.' });
}

export async function assignRoleToUsers(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const { userIds, mode } = req.body as { userIds: string[]; mode?: 'add' | 'replace' };
  const result = await rolesService.assignRoleToUsers(id, userIds ?? [], mode ?? 'replace');
  await auditService
    .log({
      action: 'custom_role_assigned',
      adminId: req.user!.userId,
      details: { roleId: id, userIds, mode: mode ?? 'replace', assignedCount: result.assignedCount },
    })
    .catch(() => {});
  res.json({
    assignedCount: result.assignedCount,
    message: `Role assigned to ${result.assignedCount} user(s).`,
  });
}

export async function unassignRoleFromUser(req: Request, res: Response): Promise<void> {
  const userId = String(req.params.userId);
  const ok = await rolesService.unassignRoleFromUser(userId);
  if (!ok) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ message: 'Custom role removed from user.' });
}
