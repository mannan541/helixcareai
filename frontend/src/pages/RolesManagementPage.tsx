import { useEffect, useState, type FormEvent } from 'react';
import ActivityLogSection from '../components/ActivityLogSection';
import {
  assignRoleToUsers,
  createRole,
  deleteRole,
  listModules,
  listRoles,
  updateRole,
  type AppModuleItem,
  type BaseRoleType,
  type CustomRoleItem,
} from '../api/roles';
import { listUsers } from '../api/admin';
import type { User } from '../api/types';
import { errorMessage } from '../api/client';
import { Card, ConfirmDialog, ErrorMessage, Field, PageTitle, Spinner, btnPrimary, btnSecondary, inputCls } from '../components/ui';

export default function RolesManagementPage() {
  const [modules, setModules] = useState<AppModuleItem[]>([]);
  const [roles, setRoles] = useState<CustomRoleItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create / edit role form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingIsSystem, setEditingIsSystem] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [baseRole, setBaseRole] = useState<BaseRoleType>('therapist');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  // Assign users modal/panel
  const [assignRoleTarget, setAssignRoleTarget] = useState<CustomRoleItem | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [assigning, setAssigning] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CustomRoleItem | null>(null);

  const load = async () => {
    setError('');
    try {
      const [mods, roleRows, userRes] = await Promise.all([
        listModules(),
        listRoles(),
        listUsers({ limit: 100 }),
      ]);
      setModules(mods);
      setRoles(roleRows);
      setUsers(userRes.users);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setEditingIsSystem(false);
    setName('');
    setDescription('');
    setBaseRole('therapist');
    const blank: Record<string, boolean> = {};
    for (const m of modules) blank[m.key] = false;
    setPermissions(blank);
  };

  const startEdit = (r: CustomRoleItem) => {
    setEditingId(r.id);
    setEditingIsSystem(r.isSystem);
    setName(r.name);
    setDescription(r.description ?? '');
    setBaseRole(r.baseRole ?? 'therapist');
    setPermissions({ ...r.permissions });
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleModule = (key: string) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllModules = (val: boolean) => {
    const next: Record<string, boolean> = {};
    for (const m of modules) {
      next[m.key] = val && m.enabledForClinic;
    }
    setPermissions(next);
  };

  const handleSaveRole = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      if (editingId) {
        await updateRole(editingId, {
          name: name.trim(),
          description: description.trim() || null,
          baseRole: editingIsSystem ? undefined : baseRole,
          permissions,
        });
        setNotice('Role updated.');
      } else {
        await createRole({
          name: name.trim(),
          description: description.trim() || null,
          baseRole,
          permissions,
        });
        setNotice('Role created.');
      }
      resetForm();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openAssignPanel = (r: CustomRoleItem) => {
    setAssignRoleTarget(r);
    setSelectedUserIds(r.assignedUsers.map((u) => u.id));
    setUserSearch('');
    setNotice('');
  };

  const handleSaveAssignments = async () => {
    if (!assignRoleTarget) return;
    setAssigning(true);
    setError('');
    try {
      const res = await assignRoleToUsers(assignRoleTarget.id, selectedUserIds, 'replace');
      setNotice(res.message);
      setAssignRoleTarget(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAssigning(false);
    }
  };

  if (loading) return <Spinner className="mt-12" />;

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.role.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <PageTitle>Roles &amp; Permissions</PageTitle>
      <p className="text-sm text-slate-600">
        Create custom roles, allow or disallow access module-by-module, and assign roles to one or multiple users.
      </p>

      {error && <ErrorMessage error={error} />}
      {notice && (
        <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800">
          {notice}
        </div>
      )}

      {/* Create / Edit Role Card */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">
            {editingId ? 'Edit Role' : 'Create Custom Role'}
          </h2>
          {editingId && (
            <button type="button" className={btnSecondary} onClick={resetForm}>
              Cancel Edit
            </button>
          )}
        </div>
        <form onSubmit={handleSaveRole} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Role Name" required>
              <input
                className={inputCls}
                placeholder="e.g. Billing Coordinator, Senior Therapist"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="Base Access Type" required>
              <select
                className={inputCls}
                value={baseRole}
                disabled={editingIsSystem}
                onChange={(e) => setBaseRole(e.target.value as BaseRoleType)}
              >
                <option value="therapist">Therapist</option>
                <option value="parent">Parent</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
            <Field label="Description (optional)">
              <input
                className={inputCls}
                placeholder="Short summary of what this role can access"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Module Access (Allow / Disallow)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="text-xs font-semibold text-primary hover:underline"
                  onClick={() => setAllModules(true)}
                >
                  Allow All
                </button>
                <span className="text-xs text-slate-300">|</span>
                <button
                  type="button"
                  className="text-xs font-semibold text-slate-500 hover:underline"
                  onClick={() => setAllModules(false)}
                >
                  Disallow All
                </button>
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {modules.map((m) => {
                const allowed = Boolean(permissions[m.key]) && m.enabledForClinic;
                return (
                  <label
                    key={m.key}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition ${
                      !m.enabledForClinic
                        ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
                        : allowed
                          ? 'border-primary bg-primary-light/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-primary"
                      disabled={!m.enabledForClinic}
                      checked={allowed}
                      onChange={() => toggleModule(m.key)}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">
                        {m.label}
                        {!m.enabledForClinic && (
                          <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            Not in plan
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">{m.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : editingId ? 'Save Role Changes' : 'Create Role'}
            </button>
            {editingId && (
              <button type="button" className={btnSecondary} onClick={resetForm}>
                Cancel
              </button>
            )}
          </div>
        </form>
      </Card>

      {/* Multi-User Assignment Panel */}
      {assignRoleTarget && (
        <Card className="border-primary/40 bg-primary-light/10 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Assign Users to &ldquo;{assignRoleTarget.name}&rdquo;
              </h2>
              <p className="text-xs text-slate-500">
                Select one or multiple users. Selected users will follow this role&rsquo;s module permissions.
              </p>
            </div>
            <button type="button" className={btnSecondary} onClick={() => setAssignRoleTarget(null)}>
              Close
            </button>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <input
              className={`${inputCls} max-w-xs`}
              placeholder="Search users by name, email, role…"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
            />
            <button
              type="button"
              className="text-xs font-semibold text-primary hover:underline"
              onClick={() => setSelectedUserIds(filteredUsers.map((u) => u.id))}
            >
              Select visible ({filteredUsers.length})
            </button>
            <span className="text-xs text-slate-300">|</span>
            <button
              type="button"
              className="text-xs font-semibold text-slate-500 hover:underline"
              onClick={() => setSelectedUserIds([])}
            >
              Clear all
            </button>
          </div>
          <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3">
            {filteredUsers.length === 0 ? (
              <p className="text-xs text-slate-500">No users found.</p>
            ) : (
              filteredUsers.map((u) => {
                const checked = selectedUserIds.includes(u.id);
                return (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedUserIds((prev) =>
                            e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id)
                          )
                        }
                      />
                      <div>
                        <span className="font-medium text-slate-900">{u.fullName}</span>
                        <span className="ml-2 text-xs text-slate-500">{u.email}</span>
                      </div>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs capitalize text-slate-600">
                      {u.role}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button type="button" className={btnPrimary} disabled={assigning} onClick={handleSaveAssignments}>
              {assigning ? 'Assigning…' : `Save Assignments (${selectedUserIds.length} selected)`}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setAssignRoleTarget(null)}>
              Cancel
            </button>
          </div>
        </Card>
      )}

      {/* Existing Custom Roles List */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Custom Roles ({roles.length})</h2>
        {roles.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">
            No custom roles created yet. Users without a custom role use their default base role permissions (Admin, Therapist, Parent).
          </Card>
        ) : (
          roles.map((r) => {
            const allowedModules = modules.filter((m) => r.permissions[m.key]);
            const disallowedModules = modules.filter((m) => !r.permissions[m.key]);
            return (
              <Card key={r.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{r.name}</h3>
                    {r.description && <p className="text-xs text-slate-500">{r.description}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-lg border border-primary px-3 py-1.5 text-xs font-semibold text-primary-dark hover:bg-primary-light/40"
                      onClick={() => openAssignPanel(r)}
                    >
                      Assign Users ({r.assignedUsers.length})
                    </button>
                    <button
                      type="button"
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      onClick={() => startEdit(r)}
                    >
                      Edit Permissions
                    </button>
                    {!r.isSystem && (
                      <button
                        type="button"
                        className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        onClick={() => setDeleteTarget(r)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {allowedModules.map((m) => (
                    <span
                      key={m.key}
                      className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                    >
                      ✓ {m.label}
                    </span>
                  ))}
                  {disallowedModules.map((m) => (
                    <span
                      key={m.key}
                      className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-400 line-through"
                    >
                      {m.label}
                    </span>
                  ))}
                </div>

                {r.assignedUsers.length > 0 && (
                  <p className="mt-2.5 text-xs text-slate-600">
                    <span className="font-semibold">Assigned users:</span>{' '}
                    {r.assignedUsers.map((u) => `${u.fullName} (${u.role})`).join(', ')}
                  </p>
                )}
              </Card>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget != null}
        title="Delete role"
        message={`Delete "${deleteTarget?.name}"? Any assigned users will revert to their default base role permissions.`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          const id = deleteTarget!.id;
          setDeleteTarget(null);
          try {
            await deleteRole(id);
            setNotice('Role deleted.');
            await load();
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <div className="mt-6">
        <ActivityLogSection module="roles" title="Roles Activity Log" />
      </div>
    </div>
  );
}
