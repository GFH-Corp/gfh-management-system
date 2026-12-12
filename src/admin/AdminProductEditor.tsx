import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AdminCatalogInventoryServiceError,
  fetchAdminCatalogDetail,
  fetchAdminCatalogOptions,
  saveAdminCatalogEntity,
} from '../services/adminCatalogService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  createFrozenCatalogSubmission,
  describeProductVisibilityState,
  validateProductForm,
  type AdminCatalogDetailResponse,
  type AdminCatalogOptionsResponse,
  type FrozenCatalogSubmission,
} from '../utils/adminCatalogModel.ts'
import {
  applyPersistedProductImageToDetail,
  buildPersistedProductImageUpdate,
  executePersistedImageSubmission,
  mergeProductDetailIntoDraft,
  type ProductEditorDraftState,
  type ProductImagePersistOutcome,
} from '../utils/productImagePersistence.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { ProductVariantsPanel } from './components/catalog/ProductVariantsPanel.tsx'
import { AdminConfirmDialog } from './components/shared/AdminConfirmDialog.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import { ProductImageUploadField } from './components/shared/ProductImageUploadField.tsx'

function AdminProductEditor() {
  const { productId } = useParams()
  const navigate = useNavigate()
  const { admin, refreshOperationsSummary, onAuthErrorRecheck } =
    useAdminOutletContext()

  const isCreateMode = !productId
  const [reservedProductId] = useState(() =>
    globalThis.crypto.randomUUID().toLowerCase()
  )
  const targetEntityId = (productId ?? reservedProductId).trim().toLowerCase()

  const [options, setOptions] = useState<AdminCatalogOptionsResponse | null>(null)
  const [detail, setDetail] = useState<AdminCatalogDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  // Form fields (new products default cleanly to inactive draft)
  const [nameDraft, setNameDraft] = useState('')
  const [categoryIdDraft, setCategoryIdDraft] = useState('')
  const [brandIdDraft, setBrandIdDraft] = useState('')
  const [descriptionDraft, setDescriptionDraft] = useState('')
  const [imagePathDraft, setImagePathDraft] = useState<string | null>(null)
  const [isActiveDraft, setIsActiveDraft] = useState(false)

  const [unlinkedUploads, setUnlinkedUploads] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [hasUnsavedPhoto, setHasUnsavedPhoto] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenCatalogSubmission<'product'> | null>(null)
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false)

  const activeAdminRef = useRef<string | null>(admin.id)
  const loadSeqRef = useRef(0)
  const onAuthErrorRecheckRef = useRef(onAuthErrorRecheck)
  const detailRef = useRef<AdminCatalogDetailResponse | null>(null)
  const draftRef = useRef<ProductEditorDraftState>({
    name: '',
    categoryId: '',
    brandId: '',
    description: '',
    imagePath: null,
    isActive: false,
  })

  useEffect(() => {
    onAuthErrorRecheckRef.current = onAuthErrorRecheck
  }, [onAuthErrorRecheck])

  useEffect(() => {
    detailRef.current = detail
  }, [detail])

  useEffect(() => {
    draftRef.current = {
      name: nameDraft,
      categoryId: categoryIdDraft,
      brandId: brandIdDraft,
      description: descriptionDraft,
      imagePath: imagePathDraft,
      isActive: isActiveDraft,
    }
  }, [
    brandIdDraft,
    categoryIdDraft,
    descriptionDraft,
    imagePathDraft,
    isActiveDraft,
    nameDraft,
  ])

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  // Warn before leaving or refreshing when an uploaded photo is not yet persisted in the database
  useEffect(() => {
    if (!hasUnsavedPhoto) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [hasUnsavedPhoto])

  const loadData = useCallback(
    async (opts?: { preserveDirtyFields?: boolean }) => {
      const preserveDirtyFields = Boolean(opts?.preserveDirtyFields)
      const reqAdmin = admin.id
      const reqSeq = ++loadSeqRef.current
      if (!preserveDirtyFields) {
        setLoading(true)
      }
      setLoadError('')

      try {
        const [optsRes, detailRes] = await Promise.all([
          fetchAdminCatalogOptions(),
          productId ? fetchAdminCatalogDetail(productId) : Promise.resolve(null),
        ])

        if (
          !isCurrentAdminRequest(
            activeAdminRef.current,
            reqAdmin,
            loadSeqRef.current,
            reqSeq
          )
        ) {
          return
        }

        const prevDetail = detailRef.current
        setOptions(optsRes)
        setDetail(detailRes)
        detailRef.current = detailRes

        if (detailRes) {
          const merged = mergeProductDetailIntoDraft({
            previousDetail: prevDetail,
            nextDetail: detailRes,
            currentDraft: draftRef.current,
            preserveDirtyFields,
          })
          setNameDraft(merged.name)
          setCategoryIdDraft(merged.categoryId)
          setBrandIdDraft(merged.brandId)
          setDescriptionDraft(merged.description)
          setImagePathDraft(merged.imagePath)
          setIsActiveDraft(merged.isActive)
        } else if (isCreateMode) {
          const firstActiveCat =
            optsRes.categories.find((c) => c.is_active) ?? optsRes.categories[0]
          const firstActiveBrand =
            optsRes.brands.find((b) => b.is_active) ?? optsRes.brands[0]
          setCategoryIdDraft((prev) => prev || firstActiveCat?.id || '')
          setBrandIdDraft((prev) => prev || firstActiveBrand?.id || '')
          if (!preserveDirtyFields) {
            setNameDraft('')
            setDescriptionDraft('')
            setImagePathDraft(null)
            setIsActiveDraft(false)
          }
        }

        setLoading(false)
      } catch (err) {
        if (
          !isCurrentAdminRequest(
            activeAdminRef.current,
            reqAdmin,
            loadSeqRef.current,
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
          void onAuthErrorRecheckRef.current(
            getAdminAuthErrorReason(err.classified.code)
          )
        }
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load product editor details.'
        )
      }
    },
    [admin.id, isCreateMode, productId]
  )

  // Reset form state cleanly on navigation to another product (or create mode) and load fresh data
  useEffect(() => {
    let active = true
    detailRef.current = null
    void Promise.resolve().then(() => {
      if (!active) return
      setSaveError('')
      setSaveSuccess('')
      setUncertainSub(null)
      setUnlinkedUploads([])
      setArchiveConfirmOpen(false)
      void loadData({ preserveDirtyFields: false })
    })
    return () => {
      active = false
    }
  }, [loadData])

  const handlePersistProductImage = useCallback(
    async (
      nextPath: string | null,
      retrySubmission?: FrozenCatalogSubmission<'product' | 'variant'> | null
    ): Promise<ProductImagePersistOutcome> => {
      const currentDetail = detailRef.current
      if (!currentDetail) {
        return {
          ok: false,
          message:
            'Product record is not loaded yet. Save or refresh the product before attaching a photo.',
          retryable: false,
          isConflict: false,
          isUncertain: false,
          requiresAuthRecheck: false,
          frozenRetrySubmission: null,
        }
      }

      let submission: FrozenCatalogSubmission<'product'>
      if (retrySubmission && retrySubmission.entity === 'product') {
        submission = retrySubmission as FrozenCatalogSubmission<'product'>
      } else {
        const built = buildPersistedProductImageUpdate({
          ownerId: admin.id,
          product: currentDetail.product,
          nextImagePath: nextPath,
        })
        if (!built.ok) {
          return {
            ok: false,
            message: built.message,
            retryable: false,
            isConflict: false,
            isUncertain: false,
            requiresAuthRecheck: false,
            frozenRetrySubmission: null,
          }
        }
        submission = built.submission
      }

      const reqAdmin = admin.id
      const outcome = await executePersistedImageSubmission({
        submission,
        saveEntity: saveAdminCatalogEntity,
        extractClassifiedError: (err) =>
          err instanceof AdminCatalogInventoryServiceError
            ? err.classified
            : null,
      })

      if (activeAdminRef.current !== reqAdmin) {
        return {
          ok: false,
          message: 'Administrator session changed while saving photo.',
          retryable: false,
          isConflict: false,
          isUncertain: false,
          requiresAuthRecheck: true,
          frozenRetrySubmission: null,
        }
      }

      if (outcome.ok) {
        setDetail((prev) => {
          if (!prev) return prev
          const updated = applyPersistedProductImageToDetail(
            prev,
            outcome.persistedPath,
            outcome.nextRowVersion
          )
          detailRef.current = updated
          return updated
        })
        setImagePathDraft(outcome.persistedPath)
        if (outcome.persistedPath) {
          setUnlinkedUploads((prev) =>
            prev.filter((p) => p !== outcome.persistedPath)
          )
        }
        setSaveError('')
        void refreshOperationsSummary()
        return outcome
      }

      if (outcome.requiresAuthRecheck) {
        void onAuthErrorRecheckRef.current(
          getAdminAuthErrorReason(outcome.authErrorCode ?? 'GFH_AUTH_REQUIRED')
        )
      }

      return outcome
    },
    [admin.id, refreshOperationsSummary]
  )

  async function executeSave(
    submission: FrozenCatalogSubmission<'product'>,
    successText: string,
    opts?: { preserveDirtyOnReload?: boolean }
  ) {
    if (saving || photoBusy) return
    const reqAdmin = admin.id
    setSaving(true)
    setSaveError('')
    setSaveSuccess('')

    try {
      const response = await saveAdminCatalogEntity(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setSaving(false)
      setUncertainSub(null)
      setArchiveConfirmOpen(false)
      if (submission.payload.p_data.image_path) {
        setUnlinkedUploads((prev) =>
          prev.filter((p) => p !== submission.payload.p_data.image_path)
        )
      }
      setSaveSuccess(
        response.replayed
          ? `${successText} (Confirmed from existing request receipt.)`
          : successText
      )

      await refreshOperationsSummary()

      if (isCreateMode) {
        navigate(`/admin/products/${submission.entityId}`, { replace: true })
        return
      }
      await loadData({
        preserveDirtyFields: Boolean(opts?.preserveDirtyOnReload),
      })
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setSaving(false)

      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainSub(null)
          setSaveError(c.userMessage)
          void onAuthErrorRecheckRef.current(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainSub(submission)
          setSaveError(c.userMessage)
          return
        }
        setUncertainSub(null)
        setSaveError(c.userMessage)
        if (c.shouldRefresh && !isCreateMode) {
          await loadData({ preserveDirtyFields: true })
        }
        return
      }

      setUncertainSub(submission)
      setSaveError(
        'Could not confirm whether product save succeeded. Refresh or retry the exact request.'
      )
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || photoBusy) return
    if (uncertainSub) {
      void executeSave(
        uncertainSub,
        isCreateMode ? 'Draft product created.' : 'Product changes saved.'
      )
      return
    }

    const validated = validateProductForm({
      name: nameDraft,
      categoryId: categoryIdDraft,
      brandId: detail ? detail.product.brand_id : brandIdDraft,
      description: descriptionDraft,
      imagePath: imagePathDraft,
      isActive: isActiveDraft,
    })

    if (!validated.ok) {
      setSaveError(validated.message)
      return
    }

    const frozen = createFrozenCatalogSubmission({
      ownerId: admin.id,
      entity: 'product',
      entityId: targetEntityId,
      expectedVersion: detail ? detail.product.row_version : 0,
      data: validated.data,
    })

    void executeSave(
      frozen,
      isCreateMode
        ? 'Draft product created. Add variants, wholesale selling units, and opening stock below before publishing.'
        : 'Product updated cleanly.'
    )
  }

  function handleQuickArchiveToggle() {
    if (!detail || saving || photoBusy) return
    const nextActive = !detail.product.is_active
    const frozen = createFrozenCatalogSubmission({
      ownerId: admin.id,
      entity: 'product',
      entityId: detail.product.id,
      expectedVersion: detail.product.row_version,
      data: {
        name: detail.product.name,
        category_id: detail.product.category_id,
        brand_id: detail.product.brand_id,
        description: detail.product.description,
        image_path: detail.product.image_path,
        is_active: nextActive,
      },
    })
    void executeSave(
      frozen,
      nextActive ? 'Product published (active).' : 'Product archived.',
      { preserveDirtyOnReload: true }
    )
  }

  if (loading && !detail && !isCreateMode) {
    return (
      <div className="admin-panel">
        <p style={{ margin: 0, color: 'var(--admin-text-secondary)' }}>
          Loading product details...
        </p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="admin-panel" role="alert">
        <h2>Unable to load product</h2>
        <p style={{ color: 'var(--admin-text-secondary)' }}>{loadError}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => void loadData({ preserveDirtyFields: false })}
          >
            Retry
          </button>
          <Link to="/admin/products" className="admin-btn admin-btn-secondary">
            Back to Products
          </Link>
        </div>
      </div>
    )
  }

  const totalUnits =
    detail?.variants.reduce((sum, v) => sum + v.selling_units.length, 0) ?? 0
  const onlineUnits =
    detail?.variants.reduce(
      (sum, v) =>
        sum + v.selling_units.filter((u) => u.effective_online).length,
      0
    ) ?? 0

  const visibility = detail
    ? describeProductVisibilityState({
        productActive: detail.product.is_active,
        categoryActive: detail.category.is_active,
        brandActive: detail.brand.is_active,
        effectiveActive: detail.effective_active,
        onlineUnitCount: onlineUnits,
        totalUnitCount: totalUnits,
      })
    : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">
            {isCreateMode ? 'New Draft Product' : detail?.product.name ?? 'Product'}
          </h1>
          <p className="admin-page-subtitle">
            {isCreateMode
              ? 'New products start as inactive drafts. Save details first, then configure variants, wholesale case pricing, and opening stock.'
              : `Product version v${detail?.product.row_version ?? 0} · Brand immutable after creation · Category editable`}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/admin/products" className="admin-btn admin-btn-secondary">
            ← Back to Products
          </Link>
          {detail && (
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={saving || photoBusy}
              onClick={() => {
                setSaveError('')
                setArchiveConfirmOpen(true)
              }}
            >
              {detail.product.is_active ? 'Archive Product' : 'Publish / Restore'}
            </button>
          )}
        </div>
      </div>

      {/* 4-Layer Visibility & Stock Explanation */}
      <div className="adm64-banner-info">
        <strong>Catalog &amp; Storefront Availability Rules:</strong>{' '}
        <strong>(1) Local active</strong> controls this product’s draft/active flag;{' '}
        <strong>(2) Effective active</strong> also requires parent Category &amp; Brand to be active;{' '}
        <strong>(3) Online availability</strong> requires at least one active, online-enabled wholesale case unit;{' '}
        <strong>(4) Physical stock availability</strong> comes exclusively from unexpired warehouse batch pieces (active status alone does not mean in stock).
      </div>

      {visibility && (
        <div
          className="admin-panel"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AdminStatusPill label={visibility.badgeLabel} tone={visibility.tone} />
            <span style={{ fontSize: 13, color: 'var(--admin-text-secondary)' }}>
              {visibility.summary}
            </span>
          </div>
          {detail && detail.variants.length > 0 && (
            <Link
              to={`/admin/inventory/${detail.variants[0].id}`}
              className="admin-btn admin-btn-secondary"
            >
              Inspect Warehouse Batches →
            </Link>
          )}
        </div>
      )}

      {saveSuccess && (
        <div className="adm64-banner-success" role="status">
          {saveSuccess}
        </div>
      )}

      {saveError && (
        <div className="adm64-banner-danger" role="alert">
          {saveError}
        </div>
      )}

      {unlinkedUploads.length > 0 && (
        <div className="adm64-banner-warning" role="status">
          Unlinked Storage upload(s) present (save product to attach or record for later controlled cleanup):{' '}
          <code>{unlinkedUploads.join(', ')}</code>
        </div>
      )}

      {/* Main Product Form */}
      <form
        className="admin-panel"
        onSubmit={handleFormSubmit}
        noValidate
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <div className="admin-panel-header">
          <div>
            <h2 className="admin-panel-title">Product Details</h2>
            <p className="admin-panel-subtitle">
              {isCreateMode
                ? `Reserved Product UUID: ${targetEntityId}`
                : `Product ID: ${targetEntityId}`}
            </p>
          </div>
        </div>

        <div className="adm64-form-grid">
          <label className="wf-field full">
            <span>Product name (max 180 characters)</span>
            <input
              type="text"
              className="adm64-input"
              value={nameDraft}
              maxLength={180}
              disabled={saving || Boolean(uncertainSub)}
              onChange={(e) => {
                setNameDraft(e.target.value)
                if (saveError) setSaveError('')
              }}
              placeholder="e.g., Sparkling Calamansi Juice"
            />
          </label>

          <label className="wf-field">
            <span>Category</span>
            <select
              className="adm64-select"
              value={categoryIdDraft}
              disabled={saving || Boolean(uncertainSub)}
              onChange={(e) => {
                setCategoryIdDraft(e.target.value)
                if (saveError) setSaveError('')
              }}
            >
              <option value="">Select category...</option>
              {(options?.categories ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {!c.is_active ? '(Archived)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="wf-field">
            <span>
              Brand {detail ? '(Immutable after creation)' : ''}
            </span>
            <select
              className="adm64-select"
              value={brandIdDraft}
              disabled={
                saving || Boolean(uncertainSub) || Boolean(detail)
              }
              onChange={(e) => {
                setBrandIdDraft(e.target.value)
                if (saveError) setSaveError('')
              }}
            >
              <option value="">Select brand...</option>
              {(options?.brands ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} {!b.is_active ? '(Archived)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="wf-field full">
            <span>Description (optional, max 3,000 characters)</span>
            <textarea
              className="adm64-textarea"
              value={descriptionDraft}
              maxLength={3000}
              disabled={saving || Boolean(uncertainSub)}
              onChange={(e) => {
                setDescriptionDraft(e.target.value)
                if (saveError) setSaveError('')
              }}
              placeholder="Wholesale product overview, packaging details, and storage notes..."
            />
          </label>
        </div>

        <ProductImageUploadField
          key={targetEntityId}
          label="Product Photo"
          scope="products"
          entityId={targetEntityId}
          value={imagePathDraft}
          persistedValue={detail?.product.image_path ?? null}
          allowRecovery={!isCreateMode && Boolean(detail)}
          previewTitle={
            [
              options?.brands.find((b) => b.id === brandIdDraft)?.name,
              nameDraft.trim(),
            ]
              .filter(Boolean)
              .join(' ') || 'Product Preview'
          }
          previewCategory={
            options?.categories.find((c) => c.id === categoryIdDraft)?.name
          }
          disabled={saving || Boolean(uncertainSub)}
          onChangePath={(nextPath) => {
            setImagePathDraft(nextPath)
            if (saveError) setSaveError('')
          }}
          onUploadedUnlinkedPath={(uploadedPath) =>
            setUnlinkedUploads((prev) =>
              prev.includes(uploadedPath) ? prev : [...prev, uploadedPath]
            )
          }
          onPersistPath={
            !isCreateMode && detail ? handlePersistProductImage : undefined
          }
          onRefreshRecord={
            !isCreateMode
              ? () => loadData({ preserveDirtyFields: true })
              : undefined
          }
          onBusyChange={setPhotoBusy}
          onUnsavedStateChange={setHasUnsavedPhoto}
        />

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={isActiveDraft}
            disabled={saving || Boolean(uncertainSub)}
            onChange={(e) => setIsActiveDraft(e.target.checked)}
          />
          <span>
            Active / Published (recommended only after configuring variants, wholesale units, and warehouse stock)
          </span>
        </label>

        {/* Visible inline save status & draft-photo reminder directly beside the Save button */}
        {isCreateMode && imagePathDraft && (
          <div className="adm64-banner-warning" role="status">
            <strong>Draft photo uploaded (not yet permanently saved):</strong>{' '}
            Click <strong>Create Draft Product</strong> below to persist this
            product and link its photo.
          </div>
        )}

        {saveError && (
          <div className="adm64-banner-danger" role="alert">
            {saveError}
          </div>
        )}

        {saveSuccess && (
          <div className="adm64-banner-success" role="status">
            {saveSuccess}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' }}>
          {!isCreateMode && (
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={saving || photoBusy}
              onClick={() => {
                setUncertainSub(null)
                void loadData({ preserveDirtyFields: false })
              }}
            >
              Refresh Latest State
            </button>
          )}
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={saving || photoBusy}
          >
            {saving
              ? 'Saving...'
              : photoBusy
                ? 'Saving Photo...'
                : uncertainSub
                  ? 'Retry Exact Save'
                  : isCreateMode
                    ? 'Create Draft Product'
                    : 'Save Product Changes'}
          </button>
        </div>
      </form>

      {detail && (
        <ProductVariantsPanel
          adminId={admin.id}
          detail={detail}
          onReloadDetail={async () => {
            await Promise.all([
              loadData({ preserveDirtyFields: true }),
              refreshOperationsSummary(),
            ])
          }}
          onAuthErrorRecheck={(reason) =>
            onAuthErrorRecheckRef.current(reason)
          }
        />
      )}

      <AdminConfirmDialog
        open={archiveConfirmOpen}
        title={detail?.product.is_active ? 'Archive Product' : 'Publish / Restore Product'}
        subtitle={detail ? detail.product.name : undefined}
        warningText={
          detail?.product.is_active
            ? 'Archiving hides this product and its variants from customers without cancelling existing orders or deleting inventory.'
            : 'Publishing activates this product locally. Make sure parent Category & Brand, wholesale selling units, and opening warehouse stock are configured.'
        }
        confirmLabel={detail?.product.is_active ? 'Confirm Archive' : 'Confirm Publish'}
        danger={Boolean(detail?.product.is_active)}
        submitting={saving || photoBusy}
        uncertainRetryAvailable={Boolean(uncertainSub)}
        errorMessage={saveError}
        onConfirm={handleQuickArchiveToggle}
        onRetrySameRequest={() => {
          if (uncertainSub) {
            void executeSave(
              uncertainSub,
              detail?.product.is_active ? 'Product archived.' : 'Product published.',
              { preserveDirtyOnReload: true }
            )
          }
        }}
        onRefresh={() => {
          setUncertainSub(null)
          void loadData({ preserveDirtyFields: true })
        }}
        onClose={() => {
          setArchiveConfirmOpen(false)
          setUncertainSub(null)
        }}
      />
    </div>
  )
}

export default AdminProductEditor
