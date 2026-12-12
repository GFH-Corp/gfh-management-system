import { useCallback, useEffect, useRef, useState } from 'react'
import { AdminConfirmDialog } from './components/shared/AdminConfirmDialog.tsx'
import { AdminDataTable, type AdminDataColumn } from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import {
  PosStaffServiceError,
  executeAdminStaffAction,
  fetchAdminStaffList,
  inviteAdminStaff,
} from '../services/posStaffService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import {
  POS_STAFF_LIMITS,
  createFrozenStaffActionSubmission,
  createFrozenStaffInviteSubmission,
  formatStaffStatus,
  validateStaffActionForm,
  validateStaffInviteForm,
  type AdminStaffListResponse,
  type AdminStaffRow,
  type FrozenStaffActionSubmission,
  type FrozenStaffInviteSubmission,
  type StaffLifecycleAction,
  type StaffListStatusFilter,
} from '../utils/posStaffModel.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'

const ACTION_COPY: Record<
  StaffLifecycleAction,
  { title: string; confirmLabel: string; tone: 'primary' | 'danger'; hint: string }
> = {
  activate: {
    title: 'Activate Staff Access',
    confirmLabel: 'Confirm Activation',
    tone: 'primary',
    hint: 'Grants Staff POS Cashier & own-receipt access. Employee must sign in fresh after activation.',
  },
  suspend: {
    title: 'Suspend Staff Access',
    confirmLabel: 'Confirm Suspension',
    tone: 'danger',
    hint: 'Immediately blocks POS and receipt operations for this employee until reactivated.',
  },
  reactivate: {
    title: 'Reactivate Staff Access',
    confirmLabel: 'Confirm Reactivation',
    tone: 'primary',
    hint: 'Restores active POS access from a fresh sign-in session (older sessions remain invalidated).',
  },
  cancel_invite: {
    title: 'Cancel Staff Enrollment',
    confirmLabel: 'Cancel Invitation',
    tone: 'danger',
    hint: 'Marks this pending enrollment cancelled. Historical audit trail is preserved.',
  },
  reopen_invite: {
    title: 'Reopen Staff Enrollment',
    confirmLabel: 'Reopen Invitation',
    tone: 'primary',
    hint: 'Returns this cancelled enrollment to invited state so onboarding can proceed.',
  },
  rename: {
    title: 'Rename Employee',
    confirmLabel: 'Save Display Name',
    tone: 'primary',
    hint: 'Updates current staff directory display name without modifying past historical receipts.',
  },
}

function AdminStaff() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()

  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StaffListStatusFilter>('all')
  const limit = 25
  const [offset, setOffset] = useState(0)

  const [result, setResult] = useState<AdminStaffListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [bannerSuccess, setBannerSuccess] = useState('')

  // Create enrollment dialog
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteDisplayName, setInviteDisplayName] = useState('')
  const [inviteSubmitting, setInviteSubmitting] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [uncertainInvite, setUncertainInvite] =
    useState<FrozenStaffInviteSubmission | null>(null)

  // Lifecycle action dialog
  const [actionTarget, setActionTarget] = useState<{
    row: AdminStaffRow
    action: StaffLifecycleAction
  } | null>(null)
  const [actionDisplayName, setActionDisplayName] = useState('')
  const [actionReason, setActionReason] = useState('')
  const [actionSubmitting, setActionSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [uncertainAction, setUncertainAction] =
    useState<FrozenStaffActionSubmission | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const seqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadStaff = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await fetchAdminStaffList({
        search: appliedSearch,
        status: statusFilter,
        limit,
        offset,
      })
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setResult(data)
      setLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setLoading(false)
      if (
        err instanceof PosStaffServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error ? err.message : 'Unable to load staff directory.'
      )
    }
  }, [admin.id, appliedSearch, limit, offset, onAuthErrorRecheck, statusFilter])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadStaff()
    })
    return () => {
      active = false
    }
  }, [loadStaff])

  function openInviteModal() {
    setInviteEmail('')
    setInviteDisplayName('')
    setInviteError('')
    setUncertainInvite(null)
    setInviteOpen(true)
  }

  async function executeInvite(submission: FrozenStaffInviteSubmission) {
    if (inviteSubmitting) return
    const reqAdmin = admin.id
    setInviteSubmitting(true)
    setInviteError('')
    setBannerSuccess('')

    try {
      const res = await inviteAdminStaff(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setInviteSubmitting(false)
      setUncertainInvite(null)
      setInviteOpen(false)
      setBannerSuccess(
        res.replayed
          ? `Enrollment for ${res.staff.email} confirmed from existing request receipt.`
          : `Enrollment created for ${res.staff.display_name} (${res.staff.email}). Employee must now register and verify this email at /staff/register before activation.`
      )
      await loadStaff()
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setInviteSubmitting(false)
      if (err instanceof PosStaffServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainInvite(null)
          setInviteError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainInvite(submission)
          setInviteError(c.userMessage)
          return
        }
        setUncertainInvite(null)
        setInviteError(c.userMessage)
        if (c.shouldRefresh) await loadStaff()
        return
      }
      setUncertainInvite(submission)
      setInviteError(
        'Could not confirm whether the enrollment saved. Refresh or retry the exact request.'
      )
    }
  }

  function handleInviteConfirm() {
    if (uncertainInvite) {
      void executeInvite(uncertainInvite)
      return
    }
    const validated = validateStaffInviteForm({
      email: inviteEmail,
      displayName: inviteDisplayName,
    })
    if (!validated.ok) {
      setInviteError(validated.message)
      return
    }
    const submission = createFrozenStaffInviteSubmission({
      ownerId: admin.id,
      data: validated.data,
    })
    void executeInvite(submission)
  }

  function openActionModal(row: AdminStaffRow, action: StaffLifecycleAction) {
    setActionTarget({ row, action })
    setActionDisplayName(row.display_name)
    setActionReason('')
    setActionError('')
    setUncertainAction(null)
  }

  async function executeLifecycleAction(submission: FrozenStaffActionSubmission) {
    if (actionSubmitting) return
    const reqAdmin = admin.id
    setActionSubmitting(true)
    setActionError('')
    setBannerSuccess('')

    try {
      const res = await executeAdminStaffAction(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setActionSubmitting(false)
      setUncertainAction(null)
      setActionTarget(null)
      setBannerSuccess(
        res.replayed
          ? `Staff action confirmed for ${res.staff.display_name} (from existing request receipt).`
          : `Updated ${res.staff.display_name} (${res.staff.status}, v${res.staff.row_version}).`
      )
      await loadStaff()
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setActionSubmitting(false)
      if (err instanceof PosStaffServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainAction(null)
          setActionError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainAction(submission)
          setActionError(c.userMessage)
          return
        }
        setUncertainAction(null)
        setActionError(c.userMessage)
        if (c.shouldRefresh) {
          await loadStaff()
        }
        return
      }
      setUncertainAction(submission)
      setActionError(
        'Could not confirm staff update. Refresh or retry the exact request.'
      )
    }
  }

  function handleActionConfirm() {
    if (!actionTarget) return
    if (uncertainAction) {
      void executeLifecycleAction(uncertainAction)
      return
    }
    const validated = validateStaffActionForm({
      row: actionTarget.row,
      action: actionTarget.action,
      displayName: actionDisplayName,
      reason: actionReason,
    })
    if (!validated.ok) {
      setActionError(validated.message)
      return
    }
    const submission = createFrozenStaffActionSubmission({
      ownerId: admin.id,
      row: actionTarget.row,
      action: actionTarget.action,
      data: validated.data,
    })
    void executeLifecycleAction(submission)
  }

  const columns: AdminDataColumn<AdminStaffRow>[] = [
    {
      key: 'identity',
      header: 'Employee',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.display_name}</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            {row.email}
          </small>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            v{row.row_version} · Updated {formatManilaDateTime(row.updated_at)}
          </small>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status & Audit Note',
      render: (row) => {
        const pill = formatStaffStatus(row.status)
        return (
          <div className="adm64-stock-stack">
            <AdminStatusPill label={pill.label} tone={pill.tone} />
            {row.status_reason && (
              <small style={{ color: 'var(--admin-text-secondary)' }}>
                {row.status_reason}
              </small>
            )}
          </div>
        )
      },
    },
    {
      key: 'readiness',
      header: 'Enrollment & Eligibility',
      render: (row) => (
        <div className="adm64-stock-stack">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <AdminStatusPill
              label={
                row.enrollment_ready
                  ? 'Enrollment Verified'
                  : row.status === 'invited'
                    ? 'Awaiting Registration'
                    : 'Enrollment Locked'
              }
              tone={row.enrollment_ready ? 'success' : 'warning'}
            />
            <AdminStatusPill
              label={row.login_eligible ? 'Login Eligible' : 'Sign-In Blocked'}
              tone={row.login_eligible ? 'info' : 'neutral'}
            />
          </div>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            {row.activated_at
              ? `Activated ${formatManilaDateTime(row.activated_at)}`
              : 'Not activated yet'}
          </small>
        </div>
      ),
    },
    {
      key: 'sales',
      header: 'Walk-in Sales',
      align: 'right',
      render: (row) => <strong>{row.sales_count.toLocaleString('en-US')}</strong>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            gap: 6,
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => openActionModal(row, 'rename')}
          >
            Rename
          </button>

          {row.status === 'invited' && (
            <>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                disabled={!row.enrollment_ready}
                title={
                  row.enrollment_ready
                    ? 'Activate staff access'
                    : 'Employee must verify email registration before activation'
                }
                onClick={() => openActionModal(row, 'activate')}
              >
                Activate
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-danger"
                onClick={() => openActionModal(row, 'cancel_invite')}
              >
                Cancel Invite
              </button>
            </>
          )}

          {row.status === 'active' && (
            <button
              type="button"
              className="admin-btn admin-btn-danger"
              onClick={() => openActionModal(row, 'suspend')}
            >
              Suspend
            </button>
          )}

          {row.status === 'suspended' && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => openActionModal(row, 'reactivate')}
            >
              Reactivate
            </button>
          )}

          {row.status === 'cancelled' && (
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => openActionModal(row, 'reopen_invite')}
            >
              Reopen Invite
            </button>
          )}
        </div>
      ),
    },
  ]

  const counts = result?.counts

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Staff Management</h1>
          <p className="admin-page-subtitle">
            Manage dedicated employee enrollments, verify registration
            readiness, and control cashier POS permissions.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => void loadStaff()}
          >
            Refresh Staff
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={openInviteModal}
          >
            + Create Enrollment
          </button>
        </div>
      </div>

      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Total Staff</span>
          <span className="adm64-stat-value">
            {counts ? counts.total : '—'}
          </span>
          <span className="adm64-stat-note">Never deleted; audit preserved</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Invited</span>
          <span className="adm64-stat-value">
            {counts ? counts.invited : '—'}
          </span>
          <span className="adm64-stat-note">Awaiting verification / activation</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Active</span>
          <span className="adm64-stat-value">
            {counts ? counts.active : '—'}
          </span>
          <span className="adm64-stat-note">Authorized for Staff POS</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Suspended</span>
          <span className="adm64-stat-value">
            {counts ? counts.suspended : '—'}
          </span>
          <span className="adm64-stat-note">Blocked from POS &amp; receipts</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Cancelled</span>
          <span className="adm64-stat-value">
            {counts ? counts.cancelled : '—'}
          </span>
          <span className="adm64-stat-note">Withdrawn invitations</span>
        </div>
      </div>

      <div className="admin-alert admin-alert-info" role="note">
        <strong>Secure Onboarding Workflow:</strong> Creating an enrollment does{' '}
        <strong>not</strong> automatically send an email or elevate an existing
        customer/admin account. Instruct the employee to sign up at{' '}
        <code>/staff/register</code> using the exact enrolled email and verify
        their OTP code, then click <strong>Refresh Staff</strong> and{' '}
        <strong>Activate</strong> here.
      </div>

      {bannerSuccess && (
        <div className="admin-alert admin-alert-success" role="status">
          {bannerSuccess}
        </div>
      )}

      <AdminFilterBar
        onSubmit={() => {
          setOffset(0)
          setAppliedSearch(searchDraft.trim())
        }}
        onReset={() => {
          setSearchDraft('')
          setAppliedSearch('')
          setStatusFilter('all')
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search (name or email)</span>
          <input
            id="staff-search"
            type="text"
            className="adm64-input"
            placeholder="Search employee name or email..."
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
          />
        </label>

        <label className="adm64-filter-field">
          <span>Status</span>
          <select
            id="staff-status-filter"
            className="adm64-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StaffListStatusFilter)
              setOffset(0)
            }}
          >
            <option value="all">All staff records</option>
            <option value="invited">Invited</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </AdminFilterBar>

      <AdminDataTable
        columns={columns}
        rows={result?.staff ?? []}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={() => void loadStaff()}
        emptyTitle="No staff records matched"
        emptyMessage="Create a new employee enrollment or adjust your search/status filters."
        totalCount={result?.total_count ?? 0}
        limit={result?.limit ?? limit}
        offset={result?.offset ?? offset}
        onPageChange={(next) => setOffset(next)}
      />

      {/* Create Enrollment Dialog */}
      <AdminConfirmDialog
        open={inviteOpen}
        title="Create Staff Enrollment"
        confirmLabel="Create Enrollment"
        submitting={inviteSubmitting}
        uncertainRetryAvailable={Boolean(uncertainInvite)}
        errorMessage={inviteError}
        onConfirm={handleInviteConfirm}
        onRetrySameRequest={() => {
          if (uncertainInvite) void executeInvite(uncertainInvite)
        }}
        onRefresh={() => {
          setUncertainInvite(null)
          void loadStaff()
        }}
        onClose={() => {
          if (!inviteSubmitting) {
            setInviteOpen(false)
            setUncertainInvite(null)
          }
        }}
      >
        <div className="wf-form-grid">
          <label className="wf-field full">
            <span>Dedicated Employee Email *</span>
            <input
              id="invite-email"
              type="email"
              className="adm64-input"
              maxLength={POS_STAFF_LIMITS.emailMax}
              placeholder="cashier.juan@example.com"
              value={inviteEmail}
              disabled={Boolean(uncertainInvite)}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <small style={{ color: 'var(--admin-text-secondary)' }}>
              Must be a new email not already registered on a customer or
              administrator account.
            </small>
          </label>
          <label className="wf-field full">
            <span>Employee Display Name *</span>
            <input
              id="invite-display-name"
              type="text"
              className="adm64-input"
              maxLength={POS_STAFF_LIMITS.displayNameMax}
              placeholder="e.g., Juan Dela Cruz"
              value={inviteDisplayName}
              disabled={Boolean(uncertainInvite)}
              onChange={(e) => setInviteDisplayName(e.target.value)}
            />
          </label>
        </div>
      </AdminConfirmDialog>

      {/* Lifecycle Action Dialog */}
      <AdminConfirmDialog
        open={Boolean(actionTarget)}
        title={
          actionTarget ? ACTION_COPY[actionTarget.action].title : 'Staff Action'
        }
        confirmLabel={
          actionTarget
            ? ACTION_COPY[actionTarget.action].confirmLabel
            : 'Confirm'
        }
        danger={
          actionTarget ? ACTION_COPY[actionTarget.action].tone === 'danger' : false
        }
        submitting={actionSubmitting}
        uncertainRetryAvailable={Boolean(uncertainAction)}
        errorMessage={actionError}
        onConfirm={handleActionConfirm}
        onRetrySameRequest={() => {
          if (uncertainAction) void executeLifecycleAction(uncertainAction)
        }}
        onRefresh={() => {
          setUncertainAction(null)
          void loadStaff()
        }}
        onClose={() => {
          if (!actionSubmitting) {
            setActionTarget(null)
            setUncertainAction(null)
          }
        }}
      >
        {actionTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13 }}>
              Employee: <strong>{actionTarget.row.display_name}</strong> (
              {actionTarget.row.email})
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                color: 'var(--admin-text-secondary)',
              }}
            >
              {ACTION_COPY[actionTarget.action].hint}
            </p>

            {actionTarget.action === 'rename' ? (
              <label className="wf-field full">
                <span>New Display Name *</span>
                <input
                  id="staff-rename-input"
                  type="text"
                  className="adm64-input"
                  maxLength={POS_STAFF_LIMITS.displayNameMax}
                  value={actionDisplayName}
                  disabled={Boolean(uncertainAction)}
                  onChange={(e) => setActionDisplayName(e.target.value)}
                />
              </label>
            ) : (
              <label className="wf-field full">
                <span>Audit Reason *</span>
                <textarea
                  id="staff-action-reason"
                  className="adm64-textarea"
                  rows={3}
                  maxLength={POS_STAFF_LIMITS.reasonMax}
                  placeholder="Enter reason for audit log..."
                  value={actionReason}
                  disabled={Boolean(uncertainAction)}
                  onChange={(e) => setActionReason(e.target.value)}
                />
              </label>
            )}
          </div>
        )}
      </AdminConfirmDialog>
    </div>
  )
}

export default AdminStaff
