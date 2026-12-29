export type AppModuleKey =
  | 'children'
  | 'sessions'
  | 'appointments'
  | 'clinic_slots'
  | 'assessments'
  | 'resources'
  | 'billing'
  | 'analytics'
  | 'reports'
  | 'ai_chat'
  | 'users'
  | 'roles'
  | 'activity_logs';

export type AppModuleMeta = {
  key: AppModuleKey;
  label: string;
  description: string;
};

export const APP_MODULES: AppModuleMeta[] = [
  { key: 'children', label: 'Children', description: 'Child profiles, clinical records, and timelines' },
  { key: 'sessions', label: 'Sessions', description: 'Therapy session logging, notes, and comments' },
  { key: 'appointments', label: 'Appointments', description: 'Booking, approval, and therapy schedules' },
  { key: 'clinic_slots', label: 'Clinic Slots', description: 'Clinic availability slots and blocked windows' },
  { key: 'assessments', label: 'Assessments', description: 'Clinical screenings and custom assessment builder' },
  { key: 'resources', label: 'Resource Library', description: 'Worksheets, PDFs, flashcards, and assignments' },
  { key: 'billing', label: 'Billing & Invoicing', description: 'Packages, parent subscriptions, and invoices' },
  { key: 'analytics', label: 'Analytics', description: 'Child metrics, therapist performance, and clinic KPIs' },
  { key: 'reports', label: 'Reports', description: 'Progress reports and CSV/PDF exports' },
  { key: 'ai_chat', label: 'AI Assistant', description: 'RAG therapy chatbot and AI note conversion' },
  { key: 'users', label: 'User Management', description: 'Approve, create, edit, and disable clinic users' },
  { key: 'roles', label: 'Roles & Permissions', description: 'Create custom roles and assign module access' },
  { key: 'activity_logs', label: 'Activity Log', description: 'View audit trail of who created, updated, or deleted records' },
];

export const ALL_MODULE_KEYS: AppModuleKey[] = APP_MODULES.map((m) => m.key);

export type ModulePermissionsMap = Record<AppModuleKey, boolean>;

export function allModulesMap(value: boolean): ModulePermissionsMap {
  return ALL_MODULE_KEYS.reduce((acc, k) => {
    acc[k] = value;
    return acc;
  }, {} as ModulePermissionsMap);
}

/** Default module permissions when a user has no custom role assigned (100% backward-compatible). */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, ModulePermissionsMap> = {
  super_admin: allModulesMap(true),
  admin: allModulesMap(true),
  therapist: {
    children: true,
    sessions: true,
    appointments: true,
    clinic_slots: false,
    assessments: true,
    resources: true,
    billing: false,
    analytics: true,
    reports: true,
    ai_chat: true,
    users: false,
    roles: false,
    activity_logs: false,
  },
  parent: {
    children: true,
    sessions: true,
    appointments: true,
    clinic_slots: false,
    assessments: true,
    resources: true,
    billing: true,
    analytics: true,
    reports: true,
    ai_chat: true,
    users: false,
    roles: false,
    activity_logs: false,
  },
};

export function sanitizeEnabledModules(input: unknown): AppModuleKey[] | null {
  if (input == null) return null;
  if (!Array.isArray(input)) return null;
  const valid = input.filter((k): k is AppModuleKey => typeof k === 'string' && (ALL_MODULE_KEYS as string[]).includes(k));
  return [...new Set(valid)];
}

export function sanitizePermissionsMap(input: unknown): ModulePermissionsMap {
  const result = allModulesMap(false);
  if (!input || typeof input !== 'object') return result;
  const obj = input as Record<string, unknown>;
  for (const key of ALL_MODULE_KEYS) {
    result[key] = obj[key] === true;
  }
  return result;
}

/**
 * Compute effective module permissions for a user:
 * - super_admin gets everything.
 * - Otherwise start from customRolePermissions (if assigned) OR DEFAULT_ROLE_PERMISSIONS[baseRole].
 * - Intersect with tenant's enabledModules (if tenant has selective modules configured).
 */
export function computeEffectivePermissions(params: {
  baseRole: string;
  customRolePermissions?: Record<string, unknown> | null;
  enabledModules?: AppModuleKey[] | null;
}): { permissions: ModulePermissionsMap; enabledModules: AppModuleKey[] } {
  const effectiveEnabled = params.enabledModules ?? ALL_MODULE_KEYS;
  if (params.baseRole === 'super_admin') {
    return { permissions: allModulesMap(true), enabledModules: ALL_MODULE_KEYS };
  }

  const base = params.customRolePermissions
    ? sanitizePermissionsMap(params.customRolePermissions)
    : { ...(DEFAULT_ROLE_PERMISSIONS[params.baseRole] ?? allModulesMap(false)) };

  const enabledSet = new Set<AppModuleKey>(effectiveEnabled);
  const permissions = allModulesMap(false);
  for (const key of ALL_MODULE_KEYS) {
    permissions[key] = Boolean(base[key]) && enabledSet.has(key);
  }
  return { permissions, enabledModules: effectiveEnabled };
}
