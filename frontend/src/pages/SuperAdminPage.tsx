import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createSuperAdminTenant,
  getSuperAdminOverview,
  listSuperAdminPlans,
  listSuperAdminTenants,
  updateSuperAdminTenant,
  type PlatformOverview,
  type SuperAdminTenantItem,
} from '../api/tenants';
import { listModules, type AppModuleItem } from '../api/roles';
import { errorMessage, setTenantOverride } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Card, ErrorMessage, Field, Spinner, btnPrimary, btnSecondary, inputCls } from '../components/ui';

export default function SuperAdminPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [tenants, setTenants] = useState<SuperAdminTenantItem[]>([]);
  const [plans, setPlans] = useState<Array<{ id: string; slug: string; name: string }>>([]);
  const [allModules, setAllModules] = useState<AppModuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  // Create clinic form state
  const [clinicName, setClinicName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [planSlug, setPlanSlug] = useState('growth');
  const [currency, setCurrency] = useState('USD');
  const [createModules, setCreateModules] = useState<string[]>([]);
  const [createDurationDays, setCreateDurationDays] = useState('');
  const [createBandwidthMb, setCreateBandwidthMb] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit modules & limits panel for existing tenant
  const [limitsTarget, setLimitsTarget] = useState<SuperAdminTenantItem | null>(null);
  const [editModules, setEditModules] = useState<string[]>([]);
  const [editExpiresDate, setEditExpiresDate] = useState('');
  const [editBandwidthMb, setEditBandwidthMb] = useState('');
  const [savingLimits, setSavingLimits] = useState(false);

  const load = async () => {
    setError('');
    try {
      const [ov, ts, ps, mods] = await Promise.all([
        getSuperAdminOverview(),
        listSuperAdminTenants({ q: search.trim() || undefined }),
        listSuperAdminPlans(),
        listModules(),
      ]);
      setOverview(ov);
      setTenants(ts);
      setPlans(ps);
      setAllModules(mods);
      setCreateModules((prev) => (prev.length === 0 ? mods.map((m) => m.key) : prev));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleStatusChange = async (tenantId: string, status: SuperAdminTenantItem['status']) => {
    try {
      await updateSuperAdminTenant(tenantId, { status });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handlePlanChange = async (tenantId: string, planId: string) => {
    try {
      await updateSuperAdminTenant(tenantId, { planId: planId || null });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleInspectWorkspace = async (tenantId: string) => {
    setTenantOverride(tenantId);
    await refreshUser();
    navigate('/dashboard');
  };

  const openLimitsEditor = (t: SuperAdminTenantItem) => {
    setLimitsTarget(t);
    setEditModules(t.enabledModules ?? allModules.map((m) => m.key));
    setEditExpiresDate(t.accessExpiresAt ? t.accessExpiresAt.slice(0, 10) : '');
    setEditBandwidthMb(t.customBandwidthLimitMb != null ? String(t.customBandwidthLimitMb) : '');
    setNotice('');
  };

  const saveLimits = async (e: FormEvent) => {
    e.preventDefault();
    if (!limitsTarget) return;
    setSavingLimits(true);
    setError('');
    try {
      const allSelected = editModules.length === allModules.length;
      await updateSuperAdminTenant(limitsTarget.id, {
        enabledModules: allSelected ? null : editModules,
        accessExpiresAt: editExpiresDate ? new Date(`${editExpiresDate}T23:59:59.000Z`).toISOString() : null,
        bandwidthLimitMb: editBandwidthMb.trim() ? parseInt(editBandwidthMb, 10) : null,
      });
      setLimitsTarget(null);
      setNotice('Clinic modules and access limits updated.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingLimits(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const allSelected = createModules.length === allModules.length;
      await createSuperAdminTenant({
        clinicName: clinicName.trim(),
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
        contactPhone: contactPhone.trim() || undefined,
        planSlug,
        currency,
        status: 'active',
        enabledModules: allSelected ? null : createModules,
        accessDurationDays: createDurationDays.trim() ? parseInt(createDurationDays, 10) : null,
        bandwidthLimitMb: createBandwidthMb.trim() ? parseInt(createBandwidthMb, 10) : null,
      });
      setShowCreate(false);
      setClinicName('');
      setAdminFullName('');
      setAdminEmail('');
      setAdminPassword('');
      setContactPhone('');
      setCreateDurationDays('');
      setCreateBandwidthMb('');
      setCreateModules(allModules.map((m) => m.key));
      setNotice('New clinic provisioned with selective modules and limits.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const toggleInList = (list: string[], key: string) =>
    list.includes(key) ? list.filter((k) => k !== key) : [...list, key];

  if (loading) return <Spinner className="mt-16" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">SaaS Platform Admin</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage clinics, selective modules, time-based access, bandwidth caps, and platform health.
          </p>
        </div>
        <button className={btnPrimary} onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Close Form' : '+ Provision Clinic'}
        </button>
      </div>

      {error && <ErrorMessage error={error} />}
      {notice && (
        <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800">
          {notice}
        </div>
      )}

      {overview && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Clinics (Tenants)</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{overview.totalTenants}</p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.activeTenants} active · {overview.trialTenants} trial · {overview.suspendedTenants} suspended
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Estimated MRR</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">
              ${(overview.mrrCents / 100).toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">Active subscriptions</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Children &amp; Therapists</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {overview.totalChildren} / {overview.totalTherapists}
            </p>
            <p className="mt-1 text-xs text-slate-500">{overview.totalSessions} total sessions</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-medium uppercase text-slate-500">AI Queries ({overview.periodMonth})</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{overview.aiQueriesThisMonth}</p>
            <p className="mt-1 text-xs text-slate-500">Across all clinics</p>
          </Card>
        </div>
      )}

      {showCreate && (
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold text-slate-900">Provision New Clinic Tenant</h2>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Clinic Name" required>
                <input className={inputCls} value={clinicName} onChange={(e) => setClinicName(e.target.value)} required />
              </Field>
              <Field label="Plan">
                <select className={inputCls} value={planSlug} onChange={(e) => setPlanSlug(e.target.value)}>
                  {plans.map((p) => (
                    <option key={p.id} value={p.slug}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Admin Full Name" required>
                <input className={inputCls} value={adminFullName} onChange={(e) => setAdminFullName(e.target.value)} required />
              </Field>
              <Field label="Admin Email" required>
                <input type="email" className={inputCls} value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} required />
              </Field>
              <Field label="Phone Number">
                <input
                  type="tel"
                  className={inputCls}
                  placeholder="+971 50 123 4567"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </Field>
              <Field label="Initial Password (min 8 chars)" required>
                <input type="password" className={inputCls} value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} minLength={8} required />
              </Field>
              <Field label="Billing Currency">
                <select className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="USD">USD</option>
                  <option value="AED">AED</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="SAR">SAR</option>
                </select>
              </Field>
              <Field label="Time-Based Access Limit (days, optional)">
                <input
                  type="number"
                  min={1}
                  className={inputCls}
                  placeholder="Blank = unlimited"
                  value={createDurationDays}
                  onChange={(e) => setCreateDurationDays(e.target.value)}
                />
              </Field>
              <Field label="Monthly Data Bandwidth Limit (MB, optional)">
                <input
                  type="number"
                  min={1}
                  className={inputCls}
                  placeholder="Blank = plan default / unlimited"
                  value={createBandwidthMb}
                  onChange={(e) => setCreateBandwidthMb(e.target.value)}
                />
              </Field>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700">
                  Selective Modules ({createModules.length} / {allModules.length} enabled)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary hover:underline"
                    onClick={() => setCreateModules(allModules.map((m) => m.key))}
                  >
                    Select All
                  </button>
                  <span className="text-xs text-slate-300">|</span>
                  <button
                    type="button"
                    className="text-xs font-semibold text-slate-500 hover:underline"
                    onClick={() => setCreateModules([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {allModules.map((m) => (
                  <label
                    key={m.key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={createModules.includes(m.key)}
                      onChange={() => setCreateModules((prev) => toggleInList(prev, m.key))}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>

            <button type="submit" className={btnPrimary} disabled={creating}>
              {creating ? 'Provisioning…' : 'Create Clinic'}
            </button>
          </form>
        </Card>
      )}

      {/* Edit Selective Modules & Time/Bandwidth Limits */}
      {limitsTarget && (
        <Card className="border-primary/40 bg-primary-light/10 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Modules &amp; Access Limits — {limitsTarget.name}
              </h2>
              <p className="text-xs text-slate-500">
                Control which modules this clinic can access, set an expiry date, or cap monthly data bandwidth.
              </p>
            </div>
            <button type="button" className={btnSecondary} onClick={() => setLimitsTarget(null)}>
              Close
            </button>
          </div>
          <form onSubmit={saveLimits} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Access Expiry Date (blank = unlimited)">
                <input
                  type="date"
                  className={inputCls}
                  value={editExpiresDate}
                  onChange={(e) => setEditExpiresDate(e.target.value)}
                />
              </Field>
              <Field label="Custom Bandwidth Limit (MB/month, blank = plan default)">
                <input
                  type="number"
                  min={1}
                  className={inputCls}
                  placeholder="e.g. 2048"
                  value={editBandwidthMb}
                  onChange={(e) => setEditBandwidthMb(e.target.value)}
                />
              </Field>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700">
                  Enabled Modules ({editModules.length} / {allModules.length})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary hover:underline"
                    onClick={() => setEditModules(allModules.map((m) => m.key))}
                  >
                    Allow All
                  </button>
                  <span className="text-xs text-slate-300">|</span>
                  <button
                    type="button"
                    className="text-xs font-semibold text-slate-500 hover:underline"
                    onClick={() => setEditModules([])}
                  >
                    Clear All
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {allModules.map((m) => (
                  <label
                    key={m.key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={editModules.includes(m.key)}
                      onChange={() => setEditModules((prev) => toggleInList(prev, m.key))}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button type="submit" className={btnPrimary} disabled={savingLimits}>
                {savingLimits ? 'Saving…' : 'Save Modules & Limits'}
              </button>
              <button type="button" className={btnSecondary} onClick={() => setLimitsTarget(null)}>
                Cancel
              </button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">Clinics ({tenants.length})</h2>
          <div className="flex gap-2">
            <input
              className={inputCls}
              placeholder="Search clinic name, slug, email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
              onClick={load}
            >
              Search
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Clinic</th>
                <th className="py-2 pr-3">Plan</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Modules &amp; Limits</th>
                <th className="py-2 pr-3">Usage</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tenants.map((t) => {
                const modCount = t.enabledModules ? t.enabledModules.length : allModules.length;
                const expired = Boolean(t.accessExpiresAt && new Date(t.accessExpiresAt).getTime() < Date.now());
                return (
                  <tr key={t.id}>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-slate-900">{t.name}</p>
                      <p className="text-xs text-slate-500">
                        /{t.slug} · {t.contactEmail || 'no email'}
                        {t.contactPhone ? ` · ${t.contactPhone}` : ''} · {t.currency}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <select
                        className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                        value={t.planId ?? ''}
                        onChange={(e) => handlePlanChange(t.id, e.target.value)}
                      >
                        <option value="">No Plan</option>
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 pr-3">
                      <select
                        className="rounded-md border border-slate-300 px-2 py-1 text-xs capitalize"
                        value={t.status}
                        onChange={(e) => handleStatusChange(t.id, e.target.value as SuperAdminTenantItem['status'])}
                      >
                        <option value="trial">trial</option>
                        <option value="active">active</option>
                        <option value="past_due">past_due</option>
                        <option value="suspended">suspended</option>
                        <option value="cancelled">cancelled</option>
                      </select>
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600">
                      <div>
                        <span className="font-medium">{modCount}/{allModules.length}</span> modules
                      </div>
                      <div className={expired ? 'font-semibold text-red-600' : 'text-slate-500'}>
                        {t.accessExpiresAt
                          ? `${expired ? 'Expired' : 'Expires'} ${new Date(t.accessExpiresAt).toLocaleDateString()}`
                          : 'No time limit'}
                      </div>
                      <div className="text-slate-500">
                        BW: {t.stats.bandwidthUsedMb} / {t.bandwidthLimitMb != null ? `${t.bandwidthLimitMb} MB` : '∞'}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600">
                      {t.stats.childrenCount} children · {t.stats.therapistsCount} therapists · {t.stats.aiQueriesThisMonth} AI
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          className="rounded-md border border-indigo-300 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                          onClick={() => openLimitsEditor(t)}
                        >
                          Modules &amp; Limits
                        </button>
                        <button
                          type="button"
                          className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          onClick={() => handleInspectWorkspace(t.id)}
                        >
                          Open Workspace
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
