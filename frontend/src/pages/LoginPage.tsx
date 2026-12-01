import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import type { TenantLoginOption } from '../api/auth';
import { errorMessage } from '../api/client';
import { Field, inputCls, btnPrimary, ErrorMessage } from '../components/ui';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [tenantOptions, setTenantOptions] = useState<TenantLoginOption[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const performLogin = async (tenantId?: string) => {
    setError('');
    setBusy(true);
    try {
      const res = await login(email.trim(), password, tenantId);
      if (res.requiresTenantSelection && res.tenants?.length) {
        setTenantOptions(res.tenants);
        return;
      }
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await performLogin();
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <div className="text-4xl">🩺</div>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">HelixCareAI</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to your account</p>
        </div>
        {error && <div className="mb-4"><ErrorMessage error={error} /></div>}
        {tenantOptions ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Your email is linked to multiple clinics. Choose which clinic workspace to sign into:
            </p>
            <div className="space-y-2">
              {tenantOptions.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  disabled={busy}
                  onClick={() => performLogin(t.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-left transition hover:border-primary hover:bg-primary-light/30"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{t.name}</p>
                    <p className="text-xs text-slate-500">/{t.slug}</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                    {t.role.replace('_', ' ')}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="w-full text-center text-xs font-medium text-slate-500 hover:underline"
              onClick={() => setTenantOptions(null)}
            >
              ← Back to sign in
            </button>
          </div>
        ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" required>
            <input
              type="email"
              className={inputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </Field>
          <Field label="Password" required>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                className={`${inputCls} pr-10`}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
              <button
                type="button"
                tabIndex={-1}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </Field>
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        )}
        <p className="mt-4 text-center text-sm text-slate-600">
          Don't have an account? <Link to="/register" className="font-semibold text-primary hover:underline">Create one</Link>
        </p>
        <p className="mt-2 text-center text-xs text-slate-500">
          Running a therapy center?{' '}
          <Link to="/signup-clinic" className="font-semibold text-primary hover:underline">
            Start a new clinic workspace
          </Link>
        </p>
      </div>
    </div>
  );
}
