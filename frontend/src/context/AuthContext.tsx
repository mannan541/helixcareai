import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { getToken, setToken, setOnUnauthorized } from '../api/client';
import * as authApi from '../api/auth';
import type { TenantSummary, User } from '../api/types';

type AuthState = {
  user: User | null;
  tenant: TenantSummary | null;
  loading: boolean;
  login: (email: string, password: string, tenantId?: string) => Promise<{ requiresTenantSelection?: boolean; tenants?: authApi.TenantLoginOption[] }>;
  setSession: (user: User, tenant: TenantSummary | null, token: string) => void;
  logout: () => void;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<TenantSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = () => {
    setToken(null);
    setUser(null);
    setTenant(null);
  };

  useEffect(() => {
    setOnUnauthorized(logout);
    if (!getToken()) {
      setLoading(false);
      return;
    }
    authApi
      .me()
      .then(({ user: u, tenant: t }) => {
        setUser(u);
        setTenant(t ?? null);
      })
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string, tenantId?: string) => {
    const res = await authApi.login(email, password, tenantId);
    if (res.requiresTenantSelection) {
      return { requiresTenantSelection: true, tenants: res.tenants };
    }
    setToken(res.token);
    setUser(res.user);
    setTenant(res.tenant ?? null);
    return { requiresTenantSelection: false };
  };

  const setSession = (u: User, t: TenantSummary | null, token: string) => {
    setToken(token);
    setUser(u);
    setTenant(t);
  };

  const refreshUser = async () => {
    const { user: u, tenant: t } = await authApi.me();
    setUser(u);
    setTenant(t ?? null);
  };

  return (
    <AuthContext.Provider value={{ user, tenant, loading, login, setSession, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
