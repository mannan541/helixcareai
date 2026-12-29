import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getChild, deleteChild, updateChild } from '../api/children';
import { listTherapists } from '../api/auth';
import { getChildBilling, type ChildBillingAccount } from '../api/billing';
import type { Child, User } from '../api/types';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  Card,
  Field,
  Spinner,
  ErrorMessage,
  EmptyState,
  PageTitle,
  btnPrimary,
  btnSecondary,
  btnDanger,
  inputCls,
  StatusBadge,
  ConfirmDialog,
} from '../components/ui';
import BackButton from '../components/BackButton';
import ActivityLogSection from '../components/ActivityLogSection';
import { formatDate, formatMoney, toDateInput } from '../utils/format';
import {
  AUTISM_LEVELS,
  CHILD_GENDERS,
  CHILD_STATUSES,
  COMMUNICATION_TYPES,
} from '../utils/childOptions';

function InvoiceStatus({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending: 'bg-amber-100 text-amber-800',
    paid: 'bg-green-100 text-green-800',
    overdue: 'bg-red-100 text-red-800',
    cancelled: 'bg-slate-200 text-slate-600',
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${colors[status] ?? 'bg-slate-100'}`}>
      {status}
    </span>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === '') return null;
  return (
    <div className="flex justify-between gap-4 border-b border-slate-100 py-1.5 text-sm last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-900">{value}</span>
    </div>
  );
}

function ScoreBar({ label, score }: { label: string; score?: number }) {
  if (score == null) return null;
  return (
    <div className="py-1">
      <div className="flex justify-between text-xs text-slate-600">
        <span>{label}</span>
        <span className="font-semibold">{score}/10</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-slate-100">
        <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(score * 10, 100)}%` }} />
      </div>
    </div>
  );
}

export default function ChildDetailPage() {
  const { childId } = useParams<{ childId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [child, setChild] = useState<Child | null>(null);
  const [therapists, setTherapists] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [billing, setBilling] = useState<ChildBillingAccount | null>(null);
  const [billingError, setBillingError] = useState('');
  const [billingFrom, setBillingFrom] = useState('');
  const [billingTo, setBillingTo] = useState('');

  // Inline edit state for Profile card
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileForm, setProfileForm] = useState({
    firstName: '',
    lastName: '',
    childCode: '',
    gender: '',
    dateOfBirth: '',
    primaryLanguage: '',
    communicationType: '',
    referredBy: '',
    status: '',
  });

  // Inline edit state for Diagnosis card
  const [editingDiagnosis, setEditingDiagnosis] = useState(false);
  const [diagnosisSaving, setDiagnosisSaving] = useState(false);
  const [diagnosisError, setDiagnosisError] = useState('');
  const [diagnosisForm, setDiagnosisForm] = useState({
    diagnosis: '',
    diagnosisType: '',
    autismLevel: '',
    diagnosisDate: '',
    medicalConditions: '',
    medications: '',
    allergies: '',
  });

  const load = async () => {
    if (!childId) return;
    setLoading(true);
    setError('');
    try {
      const c = await getChild(childId);
      setChild(c);
      listTherapists().then(setTherapists).catch(() => {});
      getChildBilling(childId)
        .then(setBilling)
        .catch((err) => setBillingError(errorMessage(err)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  if (loading) return <Spinner />;
  if (error) return <ErrorMessage error={error} onRetry={load} />;
  if (!child || !childId) return null;

  const hasChildrenPermission =
    user?.role === 'super_admin' || !user?.permissions || user.permissions.children !== false;
  const canEdit =
    (user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'therapist') &&
    hasChildrenPermission;
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';

  const startEditProfile = () => {
    if (!canEdit) return;
    setProfileError('');
    setProfileForm({
      firstName: child.firstName ?? '',
      lastName: child.lastName ?? '',
      childCode: child.childCode ?? '',
      gender: child.gender ?? '',
      dateOfBirth: toDateInput(child.dateOfBirth),
      primaryLanguage: child.primaryLanguage ?? '',
      communicationType: child.communicationType ?? '',
      referredBy: child.referredBy ?? '',
      status: child.status ?? '',
    });
    setEditingProfile(true);
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setProfileError('');
    setProfileSaving(true);
    try {
      const updated = await updateChild(childId, {
        firstName: profileForm.firstName.trim(),
        lastName: profileForm.lastName.trim(),
        childCode: profileForm.childCode.trim(),
        gender: profileForm.gender,
        dateOfBirth: profileForm.dateOfBirth,
        primaryLanguage: profileForm.primaryLanguage.trim(),
        communicationType: profileForm.communicationType,
        referredBy: profileForm.referredBy.trim(),
        status: profileForm.status,
      });
      setChild((prev) => (prev ? { ...prev, ...updated } : updated));
      setEditingProfile(false);
    } catch (err) {
      setProfileError(errorMessage(err));
    } finally {
      setProfileSaving(false);
    }
  };

  const startEditDiagnosis = () => {
    if (!canEdit) return;
    setDiagnosisError('');
    setDiagnosisForm({
      diagnosis: child.diagnosis ?? '',
      diagnosisType: child.diagnosisType ?? '',
      autismLevel: child.autismLevel ?? '',
      diagnosisDate: toDateInput(child.diagnosisDate),
      medicalConditions: child.medicalConditions ?? '',
      medications: child.medications ?? '',
      allergies: child.allergies ?? '',
    });
    setEditingDiagnosis(true);
  };

  const saveDiagnosis = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setDiagnosisError('');
    setDiagnosisSaving(true);
    try {
      const updated = await updateChild(childId, {
        diagnosis: diagnosisForm.diagnosis.trim(),
        diagnosisType: diagnosisForm.diagnosisType.trim(),
        autismLevel: diagnosisForm.autismLevel,
        diagnosisDate: diagnosisForm.diagnosisDate,
        medicalConditions: diagnosisForm.medicalConditions.trim(),
        medications: diagnosisForm.medications.trim(),
        allergies: diagnosisForm.allergies.trim(),
      });
      setChild((prev) => (prev ? { ...prev, ...updated } : updated));
      setEditingDiagnosis(false);
    } catch (err) {
      setDiagnosisError(errorMessage(err));
    } finally {
      setDiagnosisSaving(false);
    }
  };
  const assignedIds = child.assignedTherapistIds ?? (child.assignedTherapistId ? [child.assignedTherapistId] : []);
  const assignedTherapists = therapists.filter((t) => assignedIds.includes(t.id));

  const actions = [
    { to: `/children/${childId}/timeline`, label: 'Timeline', icon: '🕐', desc: 'Full history — sessions, appointments, comments & more' },
    { to: `/children/${childId}/sessions`, label: 'Sessions', icon: '📝', desc: 'View & log therapy sessions' },
    { to: `/children/${childId}/analytics`, label: 'Performance', icon: '📈', desc: 'Charts of session metrics' },
    { to: `/children/${childId}/report`, label: 'Export report', icon: '📄', desc: 'Attendance, performance & progress' },
    { to: `/children/${childId}/chat`, label: 'AI Assistant', icon: '💬', desc: 'Ask about this child' },
    { to: `/children/${childId}/schedule`, label: 'Appointments', icon: '📅', desc: 'Scheduled appointments' },
    { to: `/children/${childId}/resources`, label: 'Resources', icon: '📚', desc: 'Assigned worksheets, stories & materials' },
  ];

  return (
    <div className="space-y-4">
      <PageTitle
        back={<BackButton fallback="/children" />}
        actions={
          <>
            {canEdit && (
              <button className={btnSecondary} onClick={() => navigate(`/children/${childId}/edit`)}>
                Edit
              </button>
            )}
            {isAdmin && (
              <button className={btnDanger} onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            )}
          </>
        }
      >
        {child.firstName} {child.lastName}
      </PageTitle>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {actions.map((a) => (
          <Link key={a.to} to={a.to}>
            <Card className="h-full transition hover:border-primary hover:shadow">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{a.icon}</span>
                <div>
                  <p className="font-semibold text-slate-900">{a.label}</p>
                  <p className="text-xs text-slate-500">{a.desc}</p>
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-bold">Profile</h2>
            {canEdit && !editingProfile && (
              <button
                type="button"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                onClick={startEditProfile}
              >
                Edit
              </button>
            )}
          </div>
          {editingProfile && canEdit ? (
            <form onSubmit={saveProfile} className="space-y-3">
              {profileError && <ErrorMessage error={profileError} />}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="First name" required>
                  <input
                    className={inputCls}
                    value={profileForm.firstName}
                    onChange={(e) => setProfileForm((f) => ({ ...f, firstName: e.target.value }))}
                    required
                  />
                </Field>
                <Field label="Last name" required>
                  <input
                    className={inputCls}
                    value={profileForm.lastName}
                    onChange={(e) => setProfileForm((f) => ({ ...f, lastName: e.target.value }))}
                    required
                  />
                </Field>
                <Field label="Child code">
                  <input
                    className={inputCls}
                    value={profileForm.childCode}
                    onChange={(e) => setProfileForm((f) => ({ ...f, childCode: e.target.value }))}
                  />
                </Field>
                <Field label="Gender">
                  <select
                    className={inputCls}
                    value={profileForm.gender}
                    onChange={(e) => setProfileForm((f) => ({ ...f, gender: e.target.value }))}
                  >
                    <option value="">—</option>
                    {CHILD_GENDERS.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Date of birth">
                  <input
                    type="date"
                    className={inputCls}
                    value={profileForm.dateOfBirth}
                    onChange={(e) => setProfileForm((f) => ({ ...f, dateOfBirth: e.target.value }))}
                  />
                </Field>
                <Field label="Primary language">
                  <input
                    className={inputCls}
                    value={profileForm.primaryLanguage}
                    onChange={(e) => setProfileForm((f) => ({ ...f, primaryLanguage: e.target.value }))}
                  />
                </Field>
                <Field label="Communication type">
                  <select
                    className={inputCls}
                    value={profileForm.communicationType}
                    onChange={(e) => setProfileForm((f) => ({ ...f, communicationType: e.target.value }))}
                  >
                    <option value="">—</option>
                    {COMMUNICATION_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Referred by">
                  <input
                    className={inputCls}
                    value={profileForm.referredBy}
                    onChange={(e) => setProfileForm((f) => ({ ...f, referredBy: e.target.value }))}
                  />
                </Field>
                <Field label="Status">
                  <select
                    className={inputCls}
                    value={profileForm.status}
                    onChange={(e) => setProfileForm((f) => ({ ...f, status: e.target.value }))}
                  >
                    <option value="">—</option>
                    {CHILD_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={profileSaving}
                  onClick={() => {
                    setEditingProfile(false);
                    setProfileError('');
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className={btnPrimary} disabled={profileSaving}>
                  {profileSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <InfoRow label="Child code" value={child.childCode} />
              <InfoRow label="Gender" value={child.gender} />
              <InfoRow label="Date of birth" value={child.dateOfBirth ? formatDate(child.dateOfBirth) : null} />
              <InfoRow label="Primary language" value={child.primaryLanguage} />
              <InfoRow label="Communication type" value={child.communicationType} />
              <InfoRow label="Referred by" value={child.referredBy} />
              {child.status && (
                <div className="flex justify-between gap-4 py-1.5 text-sm">
                  <span className="text-slate-500">Status</span>
                  <StatusBadge status={child.status} />
                </div>
              )}
            </>
          )}
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-bold">Diagnosis</h2>
            {canEdit && !editingDiagnosis && (
              <button
                type="button"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                onClick={startEditDiagnosis}
              >
                Edit
              </button>
            )}
          </div>
          {editingDiagnosis && canEdit ? (
            <form onSubmit={saveDiagnosis} className="space-y-3">
              {diagnosisError && <ErrorMessage error={diagnosisError} />}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Diagnosis">
                  <input
                    className={inputCls}
                    value={diagnosisForm.diagnosis}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, diagnosis: e.target.value }))}
                  />
                </Field>
                <Field label="Diagnosis type">
                  <input
                    className={inputCls}
                    value={diagnosisForm.diagnosisType}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, diagnosisType: e.target.value }))}
                  />
                </Field>
                <Field label="Autism level">
                  <select
                    className={inputCls}
                    value={diagnosisForm.autismLevel}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, autismLevel: e.target.value }))}
                  >
                    <option value="">—</option>
                    {AUTISM_LEVELS.map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Diagnosis date">
                  <input
                    type="date"
                    className={inputCls}
                    value={diagnosisForm.diagnosisDate}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, diagnosisDate: e.target.value }))}
                  />
                </Field>
                <Field label="Medical conditions">
                  <input
                    className={inputCls}
                    value={diagnosisForm.medicalConditions}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, medicalConditions: e.target.value }))}
                  />
                </Field>
                <Field label="Medications">
                  <input
                    className={inputCls}
                    value={diagnosisForm.medications}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, medications: e.target.value }))}
                  />
                </Field>
                <Field label="Allergies">
                  <input
                    className={inputCls}
                    value={diagnosisForm.allergies}
                    onChange={(e) => setDiagnosisForm((f) => ({ ...f, allergies: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={diagnosisSaving}
                  onClick={() => {
                    setEditingDiagnosis(false);
                    setDiagnosisError('');
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className={btnPrimary} disabled={diagnosisSaving}>
                  {diagnosisSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <InfoRow label="Diagnosis" value={child.diagnosis} />
              <InfoRow label="Diagnosis type" value={child.diagnosisType} />
              <InfoRow label="Autism level" value={child.autismLevel} />
              <InfoRow label="Diagnosis date" value={child.diagnosisDate ? formatDate(child.diagnosisDate) : null} />
              <InfoRow label="Medical conditions" value={child.medicalConditions} />
              <InfoRow label="Medications" value={child.medications} />
              <InfoRow label="Allergies" value={child.allergies} />
              {!child.diagnosis &&
                !child.diagnosisType &&
                !child.autismLevel &&
                !child.diagnosisDate &&
                !child.medicalConditions &&
                !child.medications &&
                !child.allergies && (
                  <p className="text-sm text-slate-500">No diagnosis details recorded yet</p>
                )}
            </>
          )}
        </Card>

        <Card>
          <h2 className="mb-2 font-bold">Therapy</h2>
          <InfoRow label="Therapy status" value={child.therapyStatus} />
          <InfoRow
            label="Therapy start"
            value={child.therapyStartDate ? formatDate(child.therapyStartDate) : null}
          />
          <InfoRow label="Sessions / week" value={child.sessionsPerWeek} />
          <InfoRow
            label="Assigned therapists"
            value={
              assignedTherapists.length > 0
                ? assignedTherapists.map((t) => t.fullName).join(', ')
                : assignedIds.length > 0
                  ? `${assignedIds.length} assigned`
                  : null
            }
          />
        </Card>

        <Card>
          <h2 className="mb-2 font-bold">Skill scores</h2>
          <ScoreBar label="Communication" score={child.communicationScore} />
          <ScoreBar label="Social" score={child.socialScore} />
          <ScoreBar label="Behavioral" score={child.behavioralScore} />
          <ScoreBar label="Cognitive" score={child.cognitiveScore} />
          <ScoreBar label="Motor skills" score={child.motorSkillScore} />
          {child.communicationScore == null &&
            child.socialScore == null &&
            child.behavioralScore == null &&
            child.cognitiveScore == null &&
            child.motorSkillScore == null && <p className="text-sm text-slate-500">No scores recorded yet</p>}
        </Card>
      </div>

      {(child.notes || child.behavioralNotes) && (
        <Card>
          <h2 className="mb-2 font-bold">Notes</h2>
          {child.notes && <p className="whitespace-pre-wrap text-sm text-slate-700">{child.notes}</p>}
          {child.behavioralNotes && (
            <>
              <h3 className="mt-3 text-sm font-semibold text-slate-900">Behavioral notes</h3>
              <p className="whitespace-pre-wrap text-sm text-slate-700">{child.behavioralNotes}</p>
            </>
          )}
        </Card>
      )}

      <Card>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-bold">Billing</h2>
          {isAdmin && (
            <Link to={`/admin/billing`} className="text-sm font-semibold text-primary">
              Full billing →
            </Link>
          )}
        </div>
        {billingError ? (
          <p className="text-sm text-slate-500">Billing details are unavailable right now.</p>
        ) : !billing ? (
          <Spinner className="py-4" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-4">
              <div>
                <p className="text-xs text-slate-500">Outstanding</p>
                <p className="text-lg font-bold text-red-600">{formatMoney(billing.outstandingCents, billing.currency)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Paid</p>
                <p className="text-lg font-bold text-green-700">{formatMoney(billing.paidCents, billing.currency)}</p>
              </div>
            </div>

            {billing.activePackages.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-900">Packages</h3>
                <div className="space-y-1">
                  {billing.activePackages.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>{p.packageName}</span>
                      <span className="text-slate-600">
                        {p.sessionsRemaining} / {p.sessionsTotal} sessions left
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {billing.activeSubscriptions.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-900">Subscriptions</h3>
                <div className="space-y-1">
                  {billing.activeSubscriptions.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>{s.planName}</span>
                      <span className="text-slate-600">
                        {s.nextBillingDate ? `Next billing ${formatDate(s.nextBillingDate)}` : formatMoney(s.amountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Invoices</h3>
                {billing.invoices.length > 0 && (
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="From">
                      <input type="date" className={`${inputCls} py-1`} value={billingFrom} onChange={(e) => setBillingFrom(e.target.value)} />
                    </Field>
                    <Field label="To">
                      <input type="date" className={`${inputCls} py-1`} value={billingTo} onChange={(e) => setBillingTo(e.target.value)} />
                    </Field>
                    {(billingFrom || billingTo) && (
                      <button
                        type="button"
                        className="text-xs font-semibold text-primary"
                        onClick={() => {
                          setBillingFrom('');
                          setBillingTo('');
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>
              {(() => {
                const filteredInvoices = billing.invoices.filter((inv) => {
                  const created = inv.createdAt.slice(0, 10);
                  return (!billingFrom || created >= billingFrom) && (!billingTo || created <= billingTo);
                });
                const showInvoices = billingFrom || billingTo ? filteredInvoices : filteredInvoices.slice(0, 5);
                return showInvoices.length === 0 ? (
                  <EmptyState>
                    <p className="text-sm text-slate-500">
                      {billing.invoices.length === 0 ? 'No invoices yet' : 'No invoices in this date range'}
                    </p>
                  </EmptyState>
                ) : (
                  <div className="space-y-1">
                    {showInvoices.map((inv) => (
                      <Link
                        key={inv.id}
                        to={isAdmin ? `/admin/billing/invoices/${inv.id}` : `/billing/invoices/${inv.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm hover:bg-slate-50"
                      >
                        <span className="truncate">{inv.invoiceNumber} — {inv.title}</span>
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <span className="font-semibold">{formatMoney(inv.amountCents)}</span>
                          <InvoiceStatus status={inv.status} />
                        </span>
                      </Link>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </Card>

      <ActivityLogSection
        entityType="child"
        entityId={childId}
        title="Profile Activity Log"
        refreshKey={child.updatedAt}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete child"
        message={`Are you sure you want to delete ${child.firstName} ${child.lastName}? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteChild(childId);
            navigate('/children');
          } catch (err) {
            setConfirmDelete(false);
            setError(errorMessage(err));
          }
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
