import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { createUser, getUser, updateUser } from '../api/admin';
import { listChildren } from '../api/children';
import { listRoles, type CustomRoleItem } from '../api/roles';
import type { Child } from '../api/types';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Card, Field, inputCls, btnPrimary, btnSecondary, PageTitle, Spinner, ErrorMessage } from '../components/ui';
import BackButton from '../components/BackButton';
import ActivityLogSection from '../components/ActivityLogSection';

const THERAPIST_TITLES = [
  'Speech Therapist',
  'Occupational Therapist',
  'Behaviour Therapist',
  'ABA Therapist',
  'Physical Therapist',
  'Special Education Teacher',
  'Clinical Psychologist',
  'Developmental Pediatrician',
  'Counselor',
];

export default function UserFormPage() {
  const { user: currentUser } = useAuth();
  const { userId } = useParams<{ userId?: string }>();
  const isEdit = Boolean(userId);
  const isSelf = Boolean(userId && currentUser?.id === userId);
  const navigate = useNavigate();
  const [children, setChildren] = useState<Child[]>([]);
  const [roles, setRoles] = useState<CustomRoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [fallbackBaseRole, setFallbackBaseRole] = useState<'admin' | 'therapist' | 'parent'>('therapist');
  const [title, setTitle] = useState('');
  const [password, setPassword] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [showMobileToParents, setShowMobileToParents] = useState(false);
  const [childIds, setChildIds] = useState<string[]>([]);
  const [customTitle, setCustomTitle] = useState(false);

  useEffect(() => {
    Promise.all([
      listChildren().then(({ children: rows }) => setChildren(rows)).catch(() => {}),
      listRoles().catch(() => [] as CustomRoleItem[]),
      userId ? getUser(userId) : Promise.resolve(null),
    ])
      .then(([, roleRows, u]) => {
        setRoles(roleRows);
        if (u) {
          setEmail(u.email);
          setFullName(u.fullName);
          const base = u.role === 'admin' || u.role === 'parent' ? u.role : 'therapist';
          setFallbackBaseRole(base);
          if (u.customRoleId && roleRows.some((r) => r.id === u.customRoleId)) {
            setSelectedRoleId(u.customRoleId);
          } else {
            const matched = roleRows.find((r) => r.slug === u.role) ?? roleRows.find((r) => r.baseRole === base);
            if (matched) setSelectedRoleId(matched.id);
          }
          setTitle(u.title ?? '');
          setCustomTitle(Boolean(u.title) && !THERAPIST_TITLES.includes(u.title ?? ''));
          setMobileNumber(u.mobileNumber ?? '');
          setShowMobileToParents(u.showMobileToParents ?? false);
          setChildIds(u.childIds ?? []);
        } else if (roleRows.length > 0) {
          const defaultTherapist = roleRows.find((r) => r.slug === 'therapist') ?? roleRows[0];
          setSelectedRoleId(defaultTherapist.id);
          setFallbackBaseRole(defaultTherapist.baseRole);
        }
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [userId]);

  const selectedRoleObj = roles.find((r) => r.id === selectedRoleId) ?? null;
  const activeBaseRole = selectedRoleObj?.baseRole ?? fallbackBaseRole;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isEdit && userId) {
        await updateUser(userId, {
          fullName: fullName.trim() || undefined,
          role: isSelf ? undefined : activeBaseRole,
          customRoleId: isSelf ? undefined : selectedRoleId || undefined,
          title: title.trim() === '' ? null : title.trim(),
          password: password.trim() || undefined,
          childIds: activeBaseRole === 'parent' ? childIds : undefined,
          mobileNumber: mobileNumber.trim() === '' ? null : mobileNumber.trim(),
          showMobileToParents: activeBaseRole === 'therapist' ? showMobileToParents : undefined,
        });
        navigate('/users');
      } else {
        const res = await createUser({
          email: email.trim(),
          fullName: fullName.trim(),
          role: activeBaseRole,
          customRoleId: selectedRoleId || undefined,
          title: title.trim() || undefined,
          childIds: activeBaseRole === 'parent' && childIds.length > 0 ? childIds : undefined,
        });
        setInfo(res.message ?? 'User created with default password 12345678.');
        setTimeout(() => navigate('/users'), 1500);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner />;

  const allowedModuleNames = selectedRoleObj
    ? Object.entries(selectedRoleObj.permissions)
        .filter(([, allowed]) => allowed)
        .map(([key]) => key.replace('_', ' '))
    : [];

  return (
    <div>
      <PageTitle back={<BackButton fallback="/users" />}>{isEdit ? 'Edit user' : 'Add user'}</PageTitle>
      {error && <div className="mb-4"><ErrorMessage error={error} /></div>}
      {info && (
        <div className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{info}</div>
      )}
      <Card className="max-w-xl">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" required>
            <input
              type="email"
              className={inputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isEdit}
              required
            />
          </Field>
          <Field label="Full name" required>
            <input className={inputCls} value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </Field>
          <Field label="Role" required>
            {roles.length > 0 ? (
              <select
                className={inputCls}
                value={selectedRoleId}
                disabled={isSelf}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedRoleId(id);
                  const found = roles.find((r) => r.id === id);
                  if (found) setFallbackBaseRole(found.baseRole);
                }}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {!r.isSystem ? ` (${r.baseRole})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <select
                className={inputCls}
                value={fallbackBaseRole}
                disabled={isSelf}
                onChange={(e) => setFallbackBaseRole(e.target.value as 'admin' | 'therapist' | 'parent')}
              >
                <option value="therapist">Therapist</option>
                <option value="parent">Parent</option>
                <option value="admin">Admin</option>
              </select>
            )}
            {isSelf ? (
              <p className="mt-1 text-xs text-slate-500">You cannot change your own role.</p>
            ) : (
              <div className="mt-1.5 space-y-1">
                {selectedRoleObj?.description && (
                  <p className="text-xs text-slate-500">{selectedRoleObj.description}</p>
                )}
                {allowedModuleNames.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {allowedModuleNames.map((m) => (
                      <span
                        key={m}
                        className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium capitalize text-emerald-700"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-slate-400">
                  Manage roles &amp; module permissions in{' '}
                  <Link to="/admin/roles" className="font-medium text-primary hover:underline">
                    Roles &amp; Permissions
                  </Link>
                  .
                </p>
              </div>
            )}
          </Field>
          <Field label="Title">
            {activeBaseRole === 'therapist' ? (
              <div className="space-y-2">
                <select
                  className={inputCls}
                  value={customTitle ? 'other' : title}
                  onChange={(e) => {
                    if (e.target.value === 'other') {
                      setCustomTitle(true);
                      setTitle('');
                    } else {
                      setCustomTitle(false);
                      setTitle(e.target.value);
                    }
                  }}
                >
                  <option value="">—</option>
                  {THERAPIST_TITLES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                  <option value="other">Other…</option>
                </select>
                {customTitle && (
                  <input
                    className={inputCls}
                    placeholder="Enter custom title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                )}
              </div>
            ) : (
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
            )}
          </Field>
          <Field label="Mobile number">
            <input className={inputCls} value={mobileNumber} onChange={(e) => setMobileNumber(e.target.value)} />
          </Field>
          {isEdit && activeBaseRole === 'therapist' && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={showMobileToParents}
                onChange={(e) => setShowMobileToParents(e.target.checked)}
              />
              Show mobile number to parents
            </label>
          )}
          {isEdit && (
            <Field label="Reset password (min 8 characters, optional)">
              <input
                type="password"
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
              />
            </Field>
          )}
          {activeBaseRole === 'parent' && (
            <Field label="Assigned children">
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-300 p-2">
                {children.length === 0 && <p className="text-xs text-slate-500">No children found</p>}
                {children.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={childIds.includes(c.id)}
                      onChange={(e) =>
                        setChildIds((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                        )
                      }
                    />
                    {c.firstName} {c.lastName}
                  </label>
                ))}
              </div>
            </Field>
          )}
          {!isEdit && (
            <p className="text-xs text-slate-500">
              New users are created with the default password <b>12345678</b> and can sign in immediately.
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={busy}>
              {busy ? 'Saving…' : isEdit ? 'Save changes' : 'Create user'}
            </button>
            <button type="button" className={btnSecondary} onClick={() => navigate('/users')}>
              Cancel
            </button>
          </div>
        </form>
      </Card>

      {isEdit && userId && (
        <div className="mt-4 max-w-lg">
          <ActivityLogSection entityType="user" entityId={userId} title="User Activity Log" />
        </div>
      )}
    </div>
  );
}
