import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import {
  fetchAdminSupplierList,
  saveAdminSupplier,
} from '../services/adminPurchasingService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  createFrozenSupplierSubmission,
  validateSupplierForm,
  type AdminSupplierListResponse,
  type AdminSupplierRow,
  type FrozenSupplierSubmission,
  type SupplierStatusFilter,
} from '../utils/adminPurchasingModel.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdminConfirmDialog } from './components/shared/AdminConfirmDialog.tsx'
import { AdminDataTable, type AdminDataColumn } from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'

function AdminSuppliers() {
  const { admin, refreshOperationsSummary, onAuthErrorRecheck } =
    useAdminOutletContext()

  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<SupplierStatusFilter>('all')
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [result, setResult] = useState<AdminSupplierListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [bannerSuccess, setBannerSuccess] = useState('')

  // Add / Edit modal
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AdminSupplierRow | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [brandDraft, setBrandDraft] = useState<string[] | null>(null)
  const brands = result?.brand_options ?? []
  const linkedBrands = brandDraft ?? brands.filter(brand =>
    brand.is_active && brand.name.trim().toLowerCase() === nameDraft.trim().toLowerCase()
  ).map(brand => brand.id)
  const [contactDraft, setContactDraft] = useState('')
  const [emailDraft, setEmailDraft] = useState('')
  const [phoneDraft, setPhoneDraft] = useState('')
  const [addressDraft, setAddressDraft] = useState('')
  const [notesDraft, setNotesDraft] = useState('')
  const [isActiveDraft, setIsActiveDraft] = useState(true)

  // Archive / Restore modal
  const [toggleTarget, setToggleTarget] = useState<AdminSupplierRow | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenSupplierSubmission | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const seqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadSuppliers = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await fetchAdminSupplierList({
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
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error ? err.message : 'Unable to load suppliers.'
      )
    }
  }, [admin.id, appliedSearch, limit, offset, onAuthErrorRecheck, statusFilter])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadSuppliers()
    })
    return () => {
      active = false
    }
  }, [loadSuppliers])

  function openCreate() {
    setEditing(null)
    setNameDraft('')
    setBrandDraft(null)
    setContactDraft('')
    setEmailDraft('')
    setPhoneDraft('')
    setAddressDraft('')
    setNotesDraft('')
    setIsActiveDraft(true)
    setDialogError('')
    setUncertainSub(null)
    setFormOpen(true)
  }

  function openEdit(row: AdminSupplierRow) {
    setEditing(row)
    setNameDraft(row.name)
    setBrandDraft(row.brand_ids ?? [])
    setContactDraft(row.contact_person ?? '')
    setEmailDraft(row.email ?? '')
    setPhoneDraft(row.phone ?? '')
    setAddressDraft(row.address ?? '')
    setNotesDraft(row.notes ?? '')
    setIsActiveDraft(row.is_active)
    setDialogError('')
    setUncertainSub(null)
    setFormOpen(true)
  }

  async function executeSave(
    submission: FrozenSupplierSubmission,
    successText: string,
    closeModal: () => void
  ) {
    if (submitting) return
    const reqAdmin = admin.id
    setSubmitting(true)
    setDialogError('')
    setBannerSuccess('')

    try {
      const response = await saveAdminSupplier(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setSubmitting(false)
      setUncertainSub(null)
      closeModal()
      setBannerSuccess(
        response.replayed
          ? `${successText} (Confirmed from existing request receipt.)`
          : successText
      )
      await Promise.all([loadSuppliers(), refreshOperationsSummary()])
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setSubmitting(false)
      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainSub(null)
          setDialogError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainSub(submission)
          setDialogError(c.userMessage)
          return
        }
        setUncertainSub(null)
        setDialogError(c.userMessage)
        if (c.shouldRefresh) {
          await loadSuppliers()
        }
        return
      }

      setUncertainSub(submission)
      setDialogError(
        'Could not confirm whether supplier changes saved. Refresh or retry the exact request.'
      )
    }
  }

  function handleSaveSubmit() {
    const validated = validateSupplierForm({
      name: nameDraft,
      contactPerson: contactDraft,
      email: emailDraft,
      phone: phoneDraft,
      address: addressDraft,
      notes: notesDraft,
      isActive: isActiveDraft,
    })
    if (!validated.ok) {
      setDialogError(validated.message)
      return
    }

    const isNew = !editing
    const frozen = createFrozenSupplierSubmission({
      ownerId: admin.id,
      supplierId: editing ? editing.id : globalThis.crypto.randomUUID(),
      expectedVersion: editing ? editing.row_version : 0,
      data: {
        ...validated.data,
        ...(result?.brand_options && (!editing || editing.brand_ids) ? { brand_ids: linkedBrands } : {}),
      },
    })
    void executeSave(
      frozen,
      isNew ? 'Supplier created.' : 'Supplier updated.',
      () => {
        setFormOpen(false)
        setEditing(null)
      }
    )
  }

  function handleConfirmToggle() {
    if (!toggleTarget) return
    const nextActive = !toggleTarget.is_active
    const frozen = createFrozenSupplierSubmission({
      ownerId: admin.id,
      supplierId: toggleTarget.id,
      expectedVersion: toggleTarget.row_version,
      data: {
        name: toggleTarget.name,
        contact_person: toggleTarget.contact_person,
        email: toggleTarget.email,
        phone: toggleTarget.phone,
        address: toggleTarget.address,
        notes: toggleTarget.notes,
        is_active: nextActive,
      },
    })
    void executeSave(
      frozen,
      nextActive ? 'Supplier restored.' : 'Supplier archived.',
      () => setToggleTarget(null)
    )
  }

  const columns: AdminDataColumn<AdminSupplierRow>[] = [
    {
      key: 'name',
      header: 'Supplier',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.name}</strong>
          {row.brand_ids && <small>
            {brands.filter(b => b.is_active && row.brand_ids?.includes(b.id)).map(b => b.name).join(', ') || 'No active brands'}
          </small>}
          <small style={{ color: 'var(--admin-text-muted)' }}>
            Added {formatManilaDateTime(row.created_at)}
          </small>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact Details',
      render: (row) => (
        <div className="adm64-stock-stack">
          <span>{row.contact_person || 'No contact person'}</span>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            {[row.email, row.phone].filter(Boolean).join(' · ') || 'No email/phone'}
          </small>
          {row.address && (
            <small style={{ color: 'var(--admin-text-muted)' }}>
              {row.address}
            </small>
          )}
        </div>
      ),
    },
    {
      key: 'po_counts',
      header: 'Purchase Orders',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.purchase_count} total POs</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            {row.open_purchase_count} open
          </small>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <AdminStatusPill
          label={row.is_active ? 'Active' : 'Archived'}
          tone={row.is_active ? 'success' : 'neutral'}
        />
      ),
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
          {row.is_active && (
            <Link
              to={`/admin/purchasing/new?supplier=${row.id}`}
              className="admin-btn admin-btn-primary"
            >
              New Purchase
            </Link>
          )}
          {row.is_active && (
            <Link to={`/admin/suppliers/prices?supplier=${row.id}`} className="admin-btn admin-btn-secondary">
              Prices
            </Link>
          )}
          <Link
            to={`/admin/purchasing?supplier=${row.id}`}
            className="admin-btn admin-btn-secondary"
          >
            Purchases
          </Link>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => openEdit(row)}
          >
            Edit
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => {
              setToggleTarget(row)
              setDialogError('')
              setUncertainSub(null)
            }}
          >
            {row.is_active ? 'Archive' : 'Restore'}
          </button>
        </div>
      ),
    },
  ]

  const counts = result?.counts

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Suppliers Directory</h1>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/admin/suppliers/prices" className="admin-btn admin-btn-secondary">Supplier Price List</Link>
          <Link to="/admin/purchasing" className="admin-btn admin-btn-secondary">
            Go to Purchasing
          </Link>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={openCreate}
          >
            + Add Supplier
          </button>
        </div>
      </div>

      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Total Suppliers</span>
          <span className="adm64-stat-value">
            {counts ? counts.total : '—'}
          </span>
          <span className="adm64-stat-note">Never hard-deleted</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Active Suppliers</span>
          <span className="adm64-stat-value">
            {counts ? counts.active : '—'}
          </span>
          <span className="adm64-stat-note">Eligible for new purchase orders</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Archived Suppliers</span>
          <span className="adm64-stat-value">
            {counts ? counts.inactive : '—'}
          </span>
          <span className="adm64-stat-note">Open ordered POs may still receive</span>
        </div>
      </div>

      {bannerSuccess && (
        <div className="adm64-banner-info" role="status">
          {bannerSuccess}
        </div>
      )}

      <AdminFilterBar
        onSubmit={() => {
          setAppliedSearch(searchDraft.trim())
          setOffset(0)
        }}
        onReset={() => {
          setSearchDraft('')
          setAppliedSearch('')
          setStatusFilter('all')
          setLimit(25)
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search (supplier name, contact person, email, phone)</span>
          <input
            type="text"
            className="adm64-input"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search suppliers..."
          />
        </label>

        <label className="adm64-filter-field">
          <span>Status</span>
          <select
            className="adm64-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as SupplierStatusFilter)
              setOffset(0)
            }}
          >
            <option value="all">All suppliers</option>
            <option value="active">Active</option>
            <option value="inactive">Archived</option>
          </select>
        </label>
      </AdminFilterBar>

      <AdminDataTable
        columns={columns}
        rows={result?.suppliers ?? []}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={() => void loadSuppliers()}
        emptyTitle="No suppliers found"
        emptyMessage="Add a supplier or adjust your search and status filters."
        totalCount={result?.total_count ?? 0}
        limit={result?.limit ?? limit}
        offset={result?.offset ?? offset}
        onPageChange={(nextOffset) => setOffset(nextOffset)}
      />

      <AdminConfirmDialog
        open={formOpen}
        title={editing ? 'Edit Supplier' : 'Add Supplier'}
        subtitle={
          editing
            ? `Editing "${editing.name}".`
            : 'Create a wholesale supplier record. Only supplier name is required.'
        }
        confirmLabel={editing ? 'Save Supplier' : 'Create Supplier'}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainSub)}
        errorMessage={dialogError}
        onConfirm={handleSaveSubmit}
        onRetrySameRequest={() => {
          if (uncertainSub) {
            void executeSave(uncertainSub, 'Supplier saved.', () => {
              setFormOpen(false)
              setEditing(null)
            })
          }
        }}
        onRefresh={() => {
          setUncertainSub(null)
          void loadSuppliers()
        }}
        onClose={() => {
          setFormOpen(false)
          setUncertainSub(null)
        }}
      >
        <div className="adm64-form-grid">
          <label className="wf-field full">
            <span>Supplier name * (max 180 characters)</span>
            <input
              type="text"
              className="adm64-input"
              value={nameDraft}
              maxLength={180}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => {
                setNameDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="e.g., Metro Beverage Distributors Inc."
            />
          </label>

          <label className="wf-field">
            <span>Contact person (optional)</span>
            <input
              type="text"
              className="adm64-input"
              value={contactDraft}
              maxLength={150}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => {
                setContactDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="e.g., Elena Cruz"
            />
          </label>

          <label className="wf-field">
            <span>Email address (optional)</span>
            <input
              type="email"
              className="adm64-input"
              value={emailDraft}
              maxLength={254}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => {
                setEmailDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="orders@supplier.example"
            />
          </label>

          <label className="wf-field full">
            <span>Phone number (optional)</span>
            <input
              type="text"
              className="adm64-input"
              value={phoneDraft}
              maxLength={50}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => {
                setPhoneDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="+63 917 555 0100"
            />
          </label>

          <label className="wf-field full">
            <span>Business address (optional, max 1,000 characters)</span>
            <textarea
              className="adm64-textarea"
              style={{ minHeight: 68 }}
              value={addressDraft}
              maxLength={1000}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => {
                setAddressDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="Warehouse / billing address"
            />
          </label>

          <label className="wf-field full">
            <span>Notes (optional, max 2,000 characters)</span>
            <textarea
              className="adm64-textarea"
              style={{ minHeight: 68 }}
              value={notesDraft}
              maxLength={2000}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => {
                setNotesDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="Delivery schedules, receiving windows, or internal remarks"
            />
          </label>
        </div>

        {result?.brand_options && (!editing || editing.brand_ids) && (
          <fieldset style={{ border: 0, padding: 0, margin: '12px 0', minWidth: 0 }}>
            <legend style={{ fontWeight: 600 }}>Brands supplied</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 8 }}>
              {brands.filter(b => b.is_active || linkedBrands.includes(b.id)).map(brand => (
                <label className="wf-checkbox-row" key={brand.id}>
                  <input type="checkbox" checked={linkedBrands.includes(brand.id)}
                    disabled={submitting || Boolean(uncertainSub) || !brand.is_active}
                    onChange={e => setBrandDraft(e.target.checked
                      ? [...linkedBrands, brand.id]
                      : linkedBrands.filter(id => id !== brand.id))} />
                  {brand.name}{!brand.is_active && ' (archived)'}
                </label>
              ))}
            </div>
            {!brands.some(b => b.is_active && linkedBrands.includes(b.id)) &&
              <p role="status">Select a brand to make its products available for purchasing.</p>}
          </fieldset>
        )}

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={isActiveDraft}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => setIsActiveDraft(e.target.checked)}
          />
          <span>Active for new purchases</span>
        </label>
      </AdminConfirmDialog>

      <AdminConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.is_active ? 'Archive Supplier' : 'Restore Supplier'}
        subtitle={toggleTarget ? `Supplier: ${toggleTarget.name}` : undefined}
        warningText={
          toggleTarget?.is_active
            ? 'Archiving stops new purchases. You can still receive pending deliveries.'
            : 'Restoring makes this supplier available for new purchases.'
        }
        confirmLabel={
          toggleTarget?.is_active ? 'Confirm Archive' : 'Confirm Restore'
        }
        danger={Boolean(toggleTarget?.is_active)}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainSub)}
        errorMessage={dialogError}
        onConfirm={handleConfirmToggle}
        onRetrySameRequest={() => {
          if (uncertainSub) {
            void executeSave(
              uncertainSub,
              toggleTarget?.is_active ? 'Supplier archived.' : 'Supplier restored.',
              () => setToggleTarget(null)
            )
          }
        }}
        onRefresh={() => {
          setUncertainSub(null)
          void loadSuppliers()
        }}
        onClose={() => {
          setToggleTarget(null)
          setUncertainSub(null)
        }}
      />
    </div>
  )
}

export default AdminSuppliers
