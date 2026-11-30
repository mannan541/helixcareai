import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { listPublicPlans, registerClinic } from '../api/tenants';
import type { SaasPlan } from '../api/types';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../api/client';
import { Field, inputCls, btnPrimary, ErrorMessage } from '../components/ui';

function fmtPrice(cents: number, currency: string) {
  if (cents === 0) return 'Free';
  return `${currency} ${(cents / 100).toFixed(0)}/mo`;
}

export default function ClinicSignupPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();

  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [planSlug, setPlanSlug] = useState('starter');
  const [clinicName, setClinicName] = useState('');
  const [clinicSlug, setClinicSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listPublicPlans()
      .then((rows) => {
        setPlans(rows);
        if (rows.length > 0 && !rows.some((p) => p.slug === planSlug)) {
          setPlanSlug(rows[0].slug);
        }
      })
      .catch(() => {});
  }, []);

  const handleClinicNameChange = (val: string) => {
    setClinicName(val);
    if (!slugTouched) {
      setClinicSlug(
        val
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60)
      );
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (adminPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    setBusy(true);
    try {
      const res = await registerClinic({
        clinicName: clinicName.trim(),
        clinicSlug: clinicSlug.trim() || undefined,
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
        planSlug,
        currency,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        contactPhone: contactPhone.trim() || undefined,
      });
      setSession(res.user, res.tenant, res.token);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8 text-center">
          <div className="text-4xl">🩺</div>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">Start your clinic on HelixCareAI</h1>
          <p className="mt-2 text-sm text-slate-600">
            Launch your isolated therapy workspace in seconds with a 14-day free trial.
          </p>
        </div>

        {plans.length > 0 && (
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            {plans.map((p) => {
              const selected = p.slug === planSlug;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlanSlug(p.slug)}
                  className={`rounded-xl border p-4 text-left transition ${
                    selected
                      ? 'border-primary bg-primary-light/40 ring-2 ring-primary'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="font-semibold text-slate-900">{p.name}</span>
                    <span className="text-sm font-bold text-primary-dark">
                      {fmtPrice(p.priceMonthlyCents, p.currency)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{p.description}</p>
                  <ul className="mt-3 space-y-1 text-xs text-slate-600">
                    <li>Children: {p.maxChildren == null ? 'Unlimited' : `Up to ${p.maxChildren}`}</li>
                    <li>Therapists: {p.maxTherapists == null ? 'Unlimited' : `Up to ${p.maxTherapists}`}</li>
                    <li>AI queries: {p.maxAiQueriesPerMonth == null ? 'Unlimited' : `${p.maxAiQueriesPerMonth}/mo`}</li>
                  </ul>
                </button>
              );
            })}
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {error && (
            <div className="mb-4">
              <ErrorMessage error={error} />
            </div>
          )}
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Clinic / Center Name" required>
                <input
                  className={inputCls}
                  value={clinicName}
                  onChange={(e) => handleClinicNameChange(e.target.value)}
                  placeholder="Bright Steps Autism Center"
                  required
                />
              </Field>
              <Field label="Clinic URL Slug" required>
                <input
                  className={inputCls}
                  value={clinicSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setClinicSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                  }}
                  placeholder="bright-steps"
                  required
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Default Billing Currency" required>
                <select className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="USD">USD ($)</option>
                  <option value="AED">AED</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="SAR">SAR</option>
                  <option value="PKR">PKR</option>
                  <option value="INR">INR (₹)</option>
                  <option value="CAD">CAD</option>
                  <option value="AUD">AUD</option>
                </select>
              </Field>
              <Field label="Clinic Phone (optional)">
                <input
                  className={inputCls}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+1 555 010 2030"
                />
              </Field>
            </div>

            <hr className="my-2 border-slate-200" />
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Clinic Administrator Account
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Admin Full Name" required>
                <input
                  className={inputCls}
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  placeholder="Dr. Sarah Ahmed"
                  required
                />
              </Field>
              <Field label="Admin Email" required>
                <input
                  type="email"
                  className={inputCls}
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="sarah@brightsteps.org"
                  required
                />
              </Field>
            </div>

            <Field label="Password (min 8 characters)" required>
              <input
                type="password"
                className={inputCls}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                minLength={8}
                required
              />
            </Field>

            <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
              {busy ? 'Creating clinic workspace…' : 'Create Clinic Workspace'}
            </button>
          </form>

          <p className="mt-4 text-center text-sm text-slate-600">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
