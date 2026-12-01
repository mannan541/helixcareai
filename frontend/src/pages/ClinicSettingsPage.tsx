import { useEffect, useState, type FormEvent } from 'react';
import { getCurrentTenant, updateCurrentTenant } from '../api/tenants';
import type { TenantDetail } from '../api/types';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Field, inputCls, btnPrimary, ErrorMessage, Spinner, Card } from '../components/ui';

function UsageBar({ label, used, max }: { label: string; used: number; max: number | null }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="text-slate-600">
          {used} / {max == null ? 'Unlimited' : max}
        </span>
      </div>
      {max != null && (
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-primary'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

export default function ClinicSettingsPage() {
  const { refreshUser } = useAuth();
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const [name, setName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [currency, setCurrency] = useState('AED');
  const [timezone, setTimezone] = useState('Asia/Dubai');

  useEffect(() => {
    getCurrentTenant()
      .then((t) => {
        setTenant(t);
        setName(t.name);
        setContactEmail(t.contactEmail ?? '');
        setContactPhone(t.contactPhone ?? '');
        setLogoUrl(t.logoUrl ?? '');
        setCurrency(t.currency);
        setTimezone(t.timezone);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    setSaving(true);
    try {
      const updated = await updateCurrentTenant({
        name: name.trim(),
        contactEmail: contactEmail.trim() || null,
        contactPhone: contactPhone.trim() || null,
        logoUrl: logoUrl.trim() || null,
        currency,
        timezone: timezone.trim() || 'UTC',
      });
      setTenant(updated);
      await refreshUser();
      setSavedMsg('Clinic settings saved.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner className="mt-16" />;
  if (!tenant) return <ErrorMessage error={error || 'Unable to load clinic settings'} />;

  const inviteUrl = `${window.location.origin}/register?clinic=${encodeURIComponent(tenant.slug)}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Clinic Settings & Subscription</h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage your clinic profile, billing currency, invite link, and SaaS plan usage.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-4 text-lg font-semibold text-slate-900">Clinic Profile</h2>
          {error && <div className="mb-4"><ErrorMessage error={error} /></div>}
          {savedMsg && (
            <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
              {savedMsg}
            </div>
          )}
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Clinic Name" required>
                <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
              </Field>
              <Field label="Clinic Slug">
                <input className={`${inputCls} bg-slate-50 text-slate-500`} value={tenant.slug} disabled />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact Email">
                <input
                  type="email"
                  className={inputCls}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
              </Field>
              <Field label="Contact Phone">
                <input className={inputCls} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Default Billing Currency">
                <select className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="AED">AED</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="SAR">SAR</option>
                  <option value="PKR">PKR</option>
                  <option value="INR">INR</option>
                  <option value="CAD">CAD</option>
                  <option value="AUD">AUD</option>
                </select>
              </Field>
              <Field label="Timezone">
                <input className={inputCls} value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              </Field>
            </div>
            <Field label="Clinic Logo URL (optional)">
              <input
                type="url"
                className={inputCls}
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://..."
              />
            </Field>
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </form>
        </Card>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="text-lg font-semibold text-slate-900">Plan & Usage</h2>
            <div className="mt-3 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">
                {tenant.plan?.name ?? 'Custom Plan'}
              </span>
              <span className="rounded-full bg-primary-light px-2.5 py-0.5 text-xs font-semibold capitalize text-primary-dark">
                {tenant.status}
              </span>
            </div>
            {tenant.trialEndsAt && tenant.status === 'trial' && (
              <p className="mt-1 text-xs text-amber-700">
                Trial ends on {new Date(tenant.trialEndsAt).toLocaleDateString()}
              </p>
            )}
            {tenant.accessExpiresAt && (
              <p className="mt-1 text-xs text-slate-600">
                Access expires on <b>{new Date(tenant.accessExpiresAt).toLocaleDateString()}</b>
              </p>
            )}
            <div className="mt-4 space-y-3">
              <UsageBar label="Children" used={tenant.usage.childrenCount} max={tenant.plan?.maxChildren ?? null} />
              <UsageBar label="Therapists" used={tenant.usage.therapistsCount} max={tenant.plan?.maxTherapists ?? null} />
              <UsageBar
                label={`AI Queries (${tenant.usage.periodMonth})`}
                used={tenant.usage.aiQueriesThisMonth}
                max={tenant.plan?.maxAiQueriesPerMonth ?? null}
              />
              <UsageBar
                label={`Data Bandwidth (MB, ${tenant.usage.periodMonth})`}
                used={tenant.usage.bandwidthUsedMb ?? 0}
                max={tenant.bandwidthLimitMb ?? null}
              />
            </div>
            {tenant.enabledModules && tenant.enabledModules.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold uppercase text-slate-500">Enabled Modules</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {tenant.enabledModules.map((m) => (
                    <span
                      key={m}
                      className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700"
                    >
                      {m.replace('_', ' ')}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-900">Parent & Therapist Signup Link</h2>
            <p className="mt-1 text-xs text-slate-500">
              Share this link so new parents or therapists register directly under your clinic.
            </p>
            <div className="mt-3 flex gap-2">
              <input className={`${inputCls} text-xs`} value={inviteUrl} readOnly />
              <button
                type="button"
                className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                onClick={() => {
                  navigator.clipboard?.writeText(inviteUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
