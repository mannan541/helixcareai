import { AsyncLocalStorage } from 'async_hooks';

/**
 * Deterministic UUID of the default/legacy production clinic tenant.
 * All pre-SaaS production data is automatically assigned to this tenant.
 */
export const DEFAULT_TENANT_ID = '00000000-0000-4000-8000-000000000001';

export type TenantContextData = {
  tenantId: string;
  userId?: string;
  role?: string;
};

const storage = new AsyncLocalStorage<TenantContextData>();

/** Run an async or sync callback inside a bound tenant context. */
export function runWithTenantContext<T>(ctx: TenantContextData, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** Get the current request's tenant context, if any. */
export function getTenantContext(): TenantContextData | undefined {
  return storage.getStore();
}

/**
 * Get the active tenantId for the current async execution chain.
 * Falls back to DEFAULT_TENANT_ID for CLI scripts or legacy unauthenticated contexts
 * so existing tooling continues working without breaking.
 */
export function getTenantId(): string {
  return storage.getStore()?.tenantId ?? DEFAULT_TENANT_ID;
}

/** Returns true if the current request is authenticated as a platform super_admin. */
export function isSuperAdmin(): boolean {
  return storage.getStore()?.role === 'super_admin';
}
