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
import { errorMessage, setTenantOverride } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Card, ErrorMessage, Field, Spinner, btnPrimary, inputCls } from '../components/ui';

export default function SuperAdminPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [tenants, setTenants] = useState<SuperAdminTenantItem[]>([]);
  const [plans, setPlans] = useState<Array<{ id: string; slug: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [clinicName, setClinicName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [planSlug, setPlanSlug] = useState('growth');
  const [currency, setCurrency] = useState('USD');
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setError('');
    try {
      const [ov, ts, ps] = await Promise.all([
        getSuperAdminOverview(),
        listSuperAdminTenants({ q: search.trim() || undefined }),
        listSuperAdminPlans(),
      ]);
      setOverview(ov);
      setTenants(ts);
      setPlans(ps);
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

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    try {
      await createSuperAdminTenant({
        clinicName: clinicName.trim(),
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
        planSlug,
        currency,
        status: 'active',
      });
      setShowCreate(false);
      setClinicName('');
      setAdminFullName('');
      setAdminEmail('');
      setAdminPassword('');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  if (loading) return <Spinner className="mt-16" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">SaaS Platform Admin</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage clinics, plans, quotas, and platform health across all tenants.
          </p>
        </div>
        <button className={btnPrimary} onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Close Form' : '+ Provision Clinic'}
        </button>
      </div>

      {error && <ErrorMessage error={error} />}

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
            <p className="text-xs font-medium uppercase text-slate-500">Children & Therapists</p>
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
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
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
            <div className="sm:col-span-2">
              <button type="submit" className={btnPrimary} disabled={creating}>
                {creating ? 'Provisioning…' : 'Create Clinic'}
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
                <th className="py-2 pr-3">Usage</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tenants.map((t) => (
                <tr key={t.id}>
                  <td className="py-3 pr-3">
                    <p className="font-semibold text-slate-900">{t.name}</p>
                    <p className="text-xs text-slate-500">
                      /{t.slug} · {t.contactEmail || 'no email'} · {t.currency}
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
                    {t.stats.childrenCount} children · {t.stats.therapistsCount} therapists · {t.stats.aiQueriesThisMonth} AI
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      onClick={() => handleInspectWorkspace(t.id)}
                    >
                      Open Workspace
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
