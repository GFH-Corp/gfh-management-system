import { useEffect, useRef, useState } from 'react'
import {
  AdminCatalogInventoryServiceError,
  saveAdminCatalogEntity,
} from '../../../services/adminCatalogService.ts'
import {
  createFrozenCatalogSubmission,
  validateBrandForm,
  type AdminCatalogBrand,
  type FrozenCatalogSubmission,
} from '../../../utils/adminCatalogModel.ts'
import {
  getAdminAuthErrorReason,
  type AdminAuthErrorReason,
} from '../../../utils/adminAuth.ts'
import { formatManilaDateTime } from '../../../utils/businessDates.ts'
import { AdminConfirmDialog } from '../shared/AdminConfirmDialog.tsx'
import { AdminDataTable, type AdminDataColumn } from '../shared/AdminDataTable.tsx'
import { AdminStatusPill } from '../shared/AdminStatusPill.tsx'

export function BrandsManager({
  adminId,
  brands,
  loading,
  error,
  onRetryLoad,
  onReloadOptions,
  onAuthErrorRecheck,
}: {
  adminId: string
  brands: readonly AdminCatalogBrand[]
  loading: boolean
  error: string
  onRetryLoad: () => void
  onReloadOptions: () => Promise<void>
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}) {
  const activeAdminRef = useRef(adminId)
  useEffect(() => {
    activeAdminRef.current = adminId
  }, [adminId])

  const [showInactive, setShowInactive] = useState(true)
  const [bannerSuccess, setBannerSuccess] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AdminCatalogBrand | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [isActiveDraft, setIsActiveDraft] = useState(true)

  const [toggleTarget, setToggleTarget] = useState<AdminCatalogBrand | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenCatalogSubmission<'brand'> | null>(null)

  const visibleRows = showInactive ? brands : brands.filter((b) => b.is_active)

  function openCreate() {
    setEditing(null)
    setNameDraft('')
    setIsActiveDraft(true)
    setDialogError('')
    setUncertainSub(null)
    setFormOpen(true)
  }

  function openEdit(row: AdminCatalogBrand) {
    setEditing(row)
    setNameDraft(row.name)
    setIsActiveDraft(row.is_active)
    setDialogError('')
    setUncertainSub(null)
    setFormOpen(true)
  }

  async function executeSave(
    submission: FrozenCatalogSubmission<'brand'>,
    successMessage: string,
    closeModal: () => void
  ) {
    if (submitting) return
    const reqAdmin = adminId
    setSubmitting(true)
    setDialogError('')
    setBannerSuccess('')

    try {
      const result = await saveAdminCatalogEntity(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setSubmitting(false)
      setUncertainSub(null)
      closeModal()
      setBannerSuccess(
        result.replayed
          ? `${successMessage} (Confirmed from existing request receipt.)`
          : successMessage
      )
      await onReloadOptions()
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
          await onReloadOptions()
        }
        return
      }

      setUncertainSub(submission)
      setDialogError(
        'Could not confirm whether brand changes saved. Refresh or retry the exact request.'
      )
    }
  }

  function handleSaveSubmit() {
    const validated = validateBrandForm({
      name: nameDraft,
      isActive: isActiveDraft,
    })
    if (!validated.ok) {
      setDialogError(validated.message)
      return
    }

    const isNew = !editing
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'brand',
      entityId: editing ? editing.id : globalThis.crypto.randomUUID(),
      expectedVersion: editing ? editing.row_version : 0,
      data: validated.data,
    })

    void executeSave(
      frozen,
      isNew ? 'Brand created.' : 'Brand updated.',
      () => {
        setFormOpen(false)
        setEditing(null)
      }
    )
  }

  function handleConfirmToggle() {
    if (!toggleTarget) return
    const nextActive = !toggleTarget.is_active
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'brand',
      entityId: toggleTarget.id,
      expectedVersion: toggleTarget.row_version,
      data: {
        name: toggleTarget.name,
        is_active: nextActive,
      },
    })

    void executeSave(
      frozen,
      nextActive ? 'Brand restored.' : 'Brand archived.',
      () => setToggleTarget(null)
    )
  }

  const columns: AdminDataColumn<AdminCatalogBrand>[] = [
    {
      key: 'name',
      header: 'Brand',
      render: (row) => (
        <div className="adm64-row-title">
          <div>
            <strong>{row.name}</strong>
            <small>Version v{row.row_version}</small>
          </div>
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
      key: 'created_at',
      header: 'Created (Manila)',
      render: (row) => formatManilaDateTime(row.created_at),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div style={{ display: 'inline-flex', gap: 8 }}>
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div
        className="adm64-filter-bar"
        style={{ justifyContent: 'space-between', alignItems: 'center' }}
      >
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          Show archived brands
        </label>

        <button
          type="button"
          className="admin-btn admin-btn-primary"
          onClick={openCreate}
        >
          + Add Brand
        </button>
      </div>

      {bannerSuccess && (
        <div className="adm64-banner-info" role="status">
          {bannerSuccess}
        </div>
      )}

      <AdminDataTable
        columns={columns}
        rows={visibleRows}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={onRetryLoad}
        emptyTitle="No brands found"
        emptyMessage="Create a brand or enable archived brand visibility."
        totalCount={visibleRows.length}
      />

      <AdminConfirmDialog
        open={formOpen}
        title={editing ? 'Edit Brand' : 'Add Brand'}
        subtitle={
          editing
            ? `Editing "${editing.name}" (v${editing.row_version}).`
            : 'Create a wholesale product brand.'
        }
        confirmLabel={editing ? 'Save Brand' : 'Create Brand'}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainSub)}
        errorMessage={dialogError}
        onConfirm={handleSaveSubmit}
        onRetrySameRequest={() => {
          if (uncertainSub) {
            void executeSave(uncertainSub, 'Brand saved.', () => {
              setFormOpen(false)
              setEditing(null)
            })
          }
        }}
        onRefresh={() => {
          setUncertainSub(null)
          void onReloadOptions()
        }}
        onClose={() => {
          setFormOpen(false)
          setUncertainSub(null)
        }}
      >
        <label className="wf-field">
          <span>Brand name (max 120 characters)</span>
          <input
            type="text"
            className="adm64-input"
            value={nameDraft}
            maxLength={120}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => {
              setNameDraft(e.target.value)
              if (dialogError) setDialogError('')
            }}
            placeholder="e.g., GFH Harvest"
          />
        </label>

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={isActiveDraft}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => setIsActiveDraft(e.target.checked)}
          />
          <span>Active (eligible for storefront visibility)</span>
        </label>
      </AdminConfirmDialog>

      <AdminConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.is_active ? 'Archive Brand' : 'Restore Brand'}
        subtitle={toggleTarget ? `Brand: ${toggleTarget.name}` : undefined}
        warningText={
          toggleTarget?.is_active
            ? 'Archiving this brand hides its products from the online storefront without cancelling existing orders or deleting inventory.'
            : 'Restoring this brand allows active products under it to appear online again.'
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
              toggleTarget?.is_active ? 'Brand archived.' : 'Brand restored.',
              () => setToggleTarget(null)
            )
          }
        }}
        onRefresh={() => {
          setUncertainSub(null)
          void onReloadOptions()
        }}
        onClose={() => {
          setToggleTarget(null)
          setUncertainSub(null)
        }}
      />
    </div>
  )
}
