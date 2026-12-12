import { useEffect, useRef, useState } from 'react'
import {
  AdminCatalogInventoryServiceError,
  saveAdminCatalogEntity,
} from '../../../services/adminCatalogService.ts'
import {
  createFrozenCatalogSubmission,
  validateCategoryForm,
  type AdminCatalogCategory,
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

export function CategoriesManager({
  adminId,
  categories,
  loading,
  error,
  onRetryLoad,
  onReloadOptions,
  onAuthErrorRecheck,
}: {
  adminId: string
  categories: readonly AdminCatalogCategory[]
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
  const [editing, setEditing] = useState<AdminCatalogCategory | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [sortOrderDraft, setSortOrderDraft] = useState('10')
  const [isActiveDraft, setIsActiveDraft] = useState(true)

  const [toggleTarget, setToggleTarget] = useState<AdminCatalogCategory | null>(
    null
  )
  const [submitting, setSubmitting] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenCatalogSubmission<'category'> | null>(null)

  const visibleRows = showInactive
    ? categories
    : categories.filter((c) => c.is_active)

  function openCreate() {
    setEditing(null)
    setNameDraft('')
    setSortOrderDraft('10')
    setIsActiveDraft(true)
    setDialogError('')
    setUncertainSub(null)
    setFormOpen(true)
  }

  function openEdit(row: AdminCatalogCategory) {
    setEditing(row)
    setNameDraft(row.name)
    setSortOrderDraft(String(row.sort_order))
    setIsActiveDraft(row.is_active)
    setDialogError('')
    setUncertainSub(null)
    setFormOpen(true)
  }

  function openToggleArchive(row: AdminCatalogCategory) {
    setToggleTarget(row)
    setDialogError('')
    setUncertainSub(null)
  }

  async function executeSave(
    submission: FrozenCatalogSubmission<'category'>,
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
        'Could not confirm whether category changes saved. Refresh or retry the exact request.'
      )
    }
  }

  function handleSaveSubmit() {
    const validated = validateCategoryForm({
      name: nameDraft,
      sortOrderRaw: sortOrderDraft,
      isActive: isActiveDraft,
    })
    if (!validated.ok) {
      setDialogError(validated.message)
      return
    }

    const isNew = !editing
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'category',
      entityId: editing ? editing.id : globalThis.crypto.randomUUID(),
      expectedVersion: editing ? editing.row_version : 0,
      data: validated.data,
    })

    void executeSave(
      frozen,
      isNew ? 'Category created.' : 'Category updated.',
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
      entity: 'category',
      entityId: toggleTarget.id,
      expectedVersion: toggleTarget.row_version,
      data: {
        name: toggleTarget.name,
        sort_order: toggleTarget.sort_order,
        is_active: nextActive,
      },
    })

    void executeSave(
      frozen,
      nextActive ? 'Category restored.' : 'Category archived.',
      () => setToggleTarget(null)
    )
  }

  const columns: AdminDataColumn<AdminCatalogCategory>[] = [
    {
      key: 'name',
      header: 'Category',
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
      key: 'sort_order',
      header: 'Sort Order',
      render: (row) => <strong>{row.sort_order}</strong>,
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
            onClick={() => openToggleArchive(row)}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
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
            Show archived categories
          </label>
          <span className="adm64-banner-info" style={{ padding: '6px 10px' }}>
            "All Products" stays a storefront filter and is never added as a database category.
          </span>
        </div>

        <button
          type="button"
          className="admin-btn admin-btn-primary"
          onClick={openCreate}
        >
          + Add Category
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
        emptyTitle="No categories found"
        emptyMessage="Create a catalog category or enable archived category visibility."
        totalCount={visibleRows.length}
      />

      <AdminConfirmDialog
        open={formOpen}
        title={editing ? 'Edit Category' : 'Add Category'}
        subtitle={
          editing
            ? `Editing "${editing.name}" (v${editing.row_version}).`
            : 'Create a catalog category for wholesale products.'
        }
        confirmLabel={editing ? 'Save Category' : 'Create Category'}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainSub)}
        errorMessage={dialogError}
        onConfirm={handleSaveSubmit}
        onRetrySameRequest={() => {
          if (uncertainSub) {
            void executeSave(uncertainSub, 'Category saved.', () => {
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
          <span>Category name (max 120 characters)</span>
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
            placeholder="e.g., Beverages"
          />
        </label>

        <label className="wf-field">
          <span>Display sort order (0 – 1,000,000)</span>
          <input
            type="number"
            min={0}
            max={1000000}
            className="adm64-input"
            value={sortOrderDraft}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => {
              setSortOrderDraft(e.target.value)
              if (dialogError) setDialogError('')
            }}
          />
        </label>

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={isActiveDraft}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => setIsActiveDraft(e.target.checked)}
          />
          <span>Active (visible to storefront when active products exist)</span>
        </label>
      </AdminConfirmDialog>

      <AdminConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.is_active ? 'Archive Category' : 'Restore Category'}
        subtitle={toggleTarget ? `Category: ${toggleTarget.name}` : undefined}
        warningText={
          toggleTarget?.is_active
            ? 'Archiving this category hides all products inside it from the online storefront. Existing orders are not cancelled and warehouse stock batches are preserved.'
            : 'Restoring this category makes locally active child products eligible for the storefront again (subject to brand and online selling units).'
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
              toggleTarget?.is_active ? 'Category archived.' : 'Category restored.',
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
