import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AdminCatalogInventoryServiceError,
  saveAdminCatalogEntity,
} from '../../../services/adminCatalogService.ts'
import ProductImageFrame from '../../../components/ProductImageFrame.tsx'
import {
  getAdminAuthErrorReason,
  type AdminAuthErrorReason,
} from '../../../utils/adminAuth.ts'
import { formatPhpCurrency } from '../../../utils/adminModel.ts'
import {
  createFrozenCatalogSubmission,
  validateSellingUnitForm,
  validateVariantForm,
  type AdminCatalogDetailResponse,
  type AdminCatalogSellingUnit,
  type AdminCatalogVariant,
  type FrozenCatalogSubmission,
} from '../../../utils/adminCatalogModel.ts'
import {
  buildPersistedVariantImageUpdate,
  executePersistedImageSubmission,
  type ProductImagePersistOutcome,
} from '../../../utils/productImagePersistence.ts'
import { AdminConfirmDialog } from '../shared/AdminConfirmDialog.tsx'
import { AdminStatusPill } from '../shared/AdminStatusPill.tsx'
import { ProductImageUploadField } from '../shared/ProductImageUploadField.tsx'

export function ProductVariantsPanel({
  adminId,
  detail,
  onReloadDetail,
  onAuthErrorRecheck,
}: {
  adminId: string
  detail: AdminCatalogDetailResponse
  onReloadDetail: () => Promise<void>
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}) {
  const activeAdminRef = useRef(adminId)
  useEffect(() => {
    activeAdminRef.current = adminId
  }, [adminId])

  const [showArchived, setShowArchived] = useState(false)
  const hasArchived = detail.variants.some(v => !v.is_active || v.selling_units.some(u => !u.is_active))
  const visibleVariants = showArchived ? detail.variants : detail.variants.filter(v => v.is_active)

  const [bannerSuccess, setBannerSuccess] = useState('')
  const [unlinkedVariantUploads, setUnlinkedVariantUploads] = useState<string[]>([])

  // Variant dialog state
  const [variantDialogOpen, setVariantDialogOpen] = useState(false)
  const [editingVariant, setEditingVariant] = useState<AdminCatalogVariant | null>(
    null
  )
  const [reservedVariantId, setReservedVariantId] = useState('')
  const [skuDraft, setSkuDraft] = useState('')
  const [variantNameDraft, setVariantNameDraft] = useState('')
  const [sizeLabelDraft, setSizeLabelDraft] = useState('')
  const [variantImagePathDraft, setVariantImagePathDraft] = useState<string | null>(
    null
  )
  const [variantActiveDraft, setVariantActiveDraft] = useState(true)

  // Archive/Restore variant dialog
  const [toggleVariantTarget, setToggleVariantTarget] =
    useState<AdminCatalogVariant | null>(null)

  // Selling unit dialog state
  const [unitDialogOpen, setUnitDialogOpen] = useState(false)
  const [unitParentVariant, setUnitParentVariant] =
    useState<AdminCatalogVariant | null>(null)
  const [editingUnit, setEditingUnit] = useState<AdminCatalogSellingUnit | null>(
    null
  )
  const [piecesDraft, setPiecesDraft] = useState('')
  const [priceDraft, setPriceDraft] = useState('')
  const [unitActiveDraft, setUnitActiveDraft] = useState(true)
  const [unitOnlineDraft, setUnitOnlineDraft] = useState(true)

  // Archive/Restore selling unit dialog
  const [toggleUnitTarget, setToggleUnitTarget] =
    useState<AdminCatalogSellingUnit | null>(null)

  // Shared dialog mutation state
  const [submitting, setSubmitting] = useState(false)
  const [variantPhotoBusy, setVariantPhotoBusy] = useState(false)
  const [hasUnsavedVariantPhoto, setHasUnsavedVariantPhoto] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [uncertainVariantSub, setUncertainVariantSub] =
    useState<FrozenCatalogSubmission<'variant'> | null>(null)
  const [uncertainUnitSub, setUncertainUnitSub] =
    useState<FrozenCatalogSubmission<'selling_unit'> | null>(null)

  const editingVariantRef = useRef<AdminCatalogVariant | null>(null)
  useEffect(() => {
    editingVariantRef.current = editingVariant
  }, [editingVariant])

  // Keep open modal's editingVariant version/persisted fields synced after conflict refresh without clobbering drafts
  useEffect(() => {
    if (!variantDialogOpen || !editingVariantRef.current) return
    const latest = detail.variants.find(
      (v) => v.id === editingVariantRef.current?.id
    )
    if (
      latest &&
      (latest.row_version !== editingVariantRef.current.row_version ||
        latest.image_path !== editingVariantRef.current.image_path)
    ) {
      editingVariantRef.current = latest
      setEditingVariant(latest)
    }
  }, [detail.variants, variantDialogOpen])

  // Warn before refreshing/leaving while a variant modal holds an unsaved uploaded photo
  useEffect(() => {
    if (!variantDialogOpen || !hasUnsavedVariantPhoto) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [hasUnsavedVariantPhoto, variantDialogOpen])

  const handlePersistVariantImage = useCallback(
    async (
      nextPath: string | null,
      retrySubmission?: FrozenCatalogSubmission<'product' | 'variant'> | null
    ): Promise<ProductImagePersistOutcome> => {
      const currentVariant = editingVariantRef.current
      if (!currentVariant) {
        return {
          ok: false,
          message:
            'Variant record must be created before saving a photo directly.',
          retryable: false,
          isConflict: false,
          isUncertain: false,
          requiresAuthRecheck: false,
          frozenRetrySubmission: null,
        }
      }

      let submission: FrozenCatalogSubmission<'variant'>
      if (retrySubmission && retrySubmission.entity === 'variant') {
        submission = retrySubmission as FrozenCatalogSubmission<'variant'>
      } else {
        const built = buildPersistedVariantImageUpdate({
          ownerId: adminId,
          variant: currentVariant,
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

      const reqAdmin = adminId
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
          message: 'Administrator session changed while saving variant photo.',
          retryable: false,
          isConflict: false,
          isUncertain: false,
          requiresAuthRecheck: true,
          frozenRetrySubmission: null,
        }
      }

      if (outcome.ok) {
        const updatedVariant: AdminCatalogVariant = {
          ...currentVariant,
          image_path: outcome.persistedPath,
          row_version: outcome.nextRowVersion,
        }
        editingVariantRef.current = updatedVariant
        setEditingVariant(updatedVariant)
        setVariantImagePathDraft(outcome.persistedPath)
        if (outcome.persistedPath) {
          setUnlinkedVariantUploads((prev) =>
            prev.filter((p) => p !== outcome.persistedPath)
          )
        }
        setDialogError('')
        // Refresh parent detail cleanly (preserves dirty product drafts in AdminProductEditor)
        await onReloadDetail()
        return outcome
      }

      if (outcome.requiresAuthRecheck) {
        void onAuthErrorRecheck(
          getAdminAuthErrorReason(outcome.authErrorCode ?? 'GFH_AUTH_REQUIRED')
        )
      }

      return outcome
    },
    [adminId, onAuthErrorRecheck, onReloadDetail]
  )

  function openCreateVariant() {
    setEditingVariant(null)
    setReservedVariantId(globalThis.crypto.randomUUID().toLowerCase())
    setSkuDraft('')
    setVariantNameDraft('')
    setSizeLabelDraft('')
    setVariantImagePathDraft(null)
    setVariantActiveDraft(true)
    setDialogError('')
    setUncertainVariantSub(null)
    setVariantDialogOpen(true)
  }

  function openEditVariant(variant: AdminCatalogVariant) {
    setEditingVariant(variant)
    setReservedVariantId(variant.id)
    setSkuDraft(variant.sku)
    setVariantNameDraft(variant.variant_name)
    setSizeLabelDraft(variant.size_label ?? '')
    setVariantImagePathDraft(variant.image_path)
    setVariantActiveDraft(variant.is_active)
    setDialogError('')
    setUncertainVariantSub(null)
    setVariantDialogOpen(true)
  }

  function openCreateUnit(variant: AdminCatalogVariant) {
    setUnitParentVariant(variant)
    setEditingUnit(null)
    setPiecesDraft('')
    setPriceDraft('')
    setUnitActiveDraft(true)
    setUnitOnlineDraft(true)
    setDialogError('')
    setUncertainUnitSub(null)
    setUnitDialogOpen(true)
  }

  function openEditUnit(variant: AdminCatalogVariant, unit: AdminCatalogSellingUnit) {
    setUnitParentVariant(variant)
    setEditingUnit(unit)
    setPiecesDraft(String(unit.pieces_per_unit))
    setPriceDraft(unit.price.toFixed(2))
    setUnitActiveDraft(unit.is_active)
    setUnitOnlineDraft(unit.is_online_enabled)
    setDialogError('')
    setUncertainUnitSub(null)
    setUnitDialogOpen(true)
  }

  async function executeVariantSave(
    submission: FrozenCatalogSubmission<'variant'>,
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
      setUncertainVariantSub(null)
      if (submission.payload.p_data.image_path) {
        setUnlinkedVariantUploads((prev) =>
          prev.filter((p) => p !== submission.payload.p_data.image_path)
        )
      }
      closeModal()
      setBannerSuccess(
        result.replayed
          ? `${successMessage} (Confirmed from existing request receipt.)`
          : successMessage
      )
      await onReloadDetail()
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setSubmitting(false)
      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainVariantSub(null)
          setDialogError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainVariantSub(submission)
          setDialogError(c.userMessage)
          return
        }
        setUncertainVariantSub(null)
        setDialogError(c.userMessage)
        if (c.shouldRefresh) await onReloadDetail()
        return
      }
      setUncertainVariantSub(submission)
      setDialogError(
        'Could not confirm variant save. Refresh or retry the exact request.'
      )
    }
  }

  async function executeUnitSave(
    submission: FrozenCatalogSubmission<'selling_unit'>,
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
      setUncertainUnitSub(null)
      closeModal()
      setBannerSuccess(
        result.replayed
          ? `${successMessage} (Confirmed from existing request receipt.)`
          : successMessage
      )
      await onReloadDetail()
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setSubmitting(false)
      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainUnitSub(null)
          setDialogError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainUnitSub(submission)
          setDialogError(c.userMessage)
          return
        }
        setUncertainUnitSub(null)
        setDialogError(c.userMessage)
        if (c.shouldRefresh) await onReloadDetail()
        return
      }
      setUncertainUnitSub(submission)
      setDialogError(
        'Could not confirm selling unit save. Refresh or retry the exact request.'
      )
    }
  }

  function handleSaveVariantSubmit() {
    if (submitting || variantPhotoBusy) return
    const validated = validateVariantForm({
      productId: detail.product.id,
      sku: editingVariant?.identity_locked ? editingVariant.sku : skuDraft,
      variantName: editingVariant?.identity_locked
        ? editingVariant.variant_name
        : variantNameDraft,
      sizeLabel: editingVariant?.identity_locked
        ? (editingVariant.size_label ?? '')
        : sizeLabelDraft,
      imagePath: variantImagePathDraft,
      isActive: variantActiveDraft,
    })
    if (!validated.ok) {
      setDialogError(validated.message)
      return
    }

    const isNew = !editingVariant
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'variant',
      entityId: editingVariant ? editingVariant.id : reservedVariantId,
      expectedVersion: editingVariant ? editingVariant.row_version : 0,
      data: validated.data,
    })

    void executeVariantSave(
      frozen,
      isNew ? 'Product variant added.' : 'Product variant updated.',
      () => {
        setVariantDialogOpen(false)
        setEditingVariant(null)
      }
    )
  }

  function handleConfirmVariantToggle() {
    if (!toggleVariantTarget) return
    const nextActive = !toggleVariantTarget.is_active
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'variant',
      entityId: toggleVariantTarget.id,
      expectedVersion: toggleVariantTarget.row_version,
      data: {
        product_id: toggleVariantTarget.product_id,
        sku: toggleVariantTarget.sku,
        variant_name: toggleVariantTarget.variant_name,
        size_label: toggleVariantTarget.size_label,
        image_path: toggleVariantTarget.image_path,
        is_active: nextActive,
      },
    })

    void executeVariantSave(
      frozen,
      nextActive ? 'Variant restored.' : 'Variant archived.',
      () => setToggleVariantTarget(null)
    )
  }

  function handleSaveUnitSubmit() {
    if (!unitParentVariant) return
    const validated = validateSellingUnitForm({
      variantId: unitParentVariant.id,
      unitName: 'case',
      piecesPerUnitRaw: editingUnit ? editingUnit.pieces_per_unit : piecesDraft,
      priceRaw: priceDraft,
      isActive: unitActiveDraft,
      isOnlineEnabled: unitOnlineDraft,
    })
    if (!validated.ok) {
      setDialogError(validated.message)
      return
    }

    const isNew = !editingUnit
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'selling_unit',
      entityId: editingUnit ? editingUnit.id : globalThis.crypto.randomUUID(),
      expectedVersion: editingUnit ? editingUnit.row_version : 0,
      data: validated.data,
    })

    void executeUnitSave(
      frozen,
      isNew ? 'Wholesale selling unit added.' : 'Wholesale selling unit updated.',
      () => {
        setUnitDialogOpen(false)
        setEditingUnit(null)
        setUnitParentVariant(null)
      }
    )
  }

  function handleConfirmUnitToggle() {
    if (!toggleUnitTarget) return
    const nextActive = !toggleUnitTarget.is_active
    const frozen = createFrozenCatalogSubmission({
      ownerId: adminId,
      entity: 'selling_unit',
      entityId: toggleUnitTarget.id,
      expectedVersion: toggleUnitTarget.row_version,
      data: {
        variant_id: toggleUnitTarget.variant_id,
        unit_name: toggleUnitTarget.unit_name,
        pieces_per_unit: toggleUnitTarget.pieces_per_unit,
        price: toggleUnitTarget.price,
        is_active: nextActive,
        is_online_enabled: toggleUnitTarget.is_online_enabled,
      },
    })

    void executeUnitSave(
      frozen,
      nextActive ? 'Selling unit restored.' : 'Selling unit archived.',
      () => setToggleUnitTarget(null)
    )
  }

  return (
    <section
      className="admin-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <div
        className="admin-panel-header"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <div>
          <h2 className="admin-panel-title">
            Variants &amp; Case Configurations ({visibleVariants.length})
          </h2>
          {hasArchived && (
            <label className="admin-panel-subtitle" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={showArchived}
                onChange={e => setShowArchived(e.target.checked)} />
              Show archived variants and cases
            </label>
          )}
        </div>

        <button
          type="button"
          className="admin-btn admin-btn-primary"
          onClick={openCreateVariant}
        >
          + Add Variant
        </button>
      </div>

      {bannerSuccess && (
        <div className="adm64-banner-info" role="status">
          {bannerSuccess}
        </div>
      )}

      {unlinkedVariantUploads.length > 0 && (
        <div className="adm64-banner-warning" role="status">
          Unlinked uploaded image path(s) in <code>gfh-product-images</code> (not deleted by browser for safety; record for later cleanup):{' '}
          <code>{unlinkedVariantUploads.join(', ')}</code>
        </div>
      )}

      {visibleVariants.length === 0 ? (
        <div className="adm64-empty">
          <h3>No active variants</h3>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {visibleVariants.map((variant) => {
            const visibleUnits = showArchived
              ? variant.selling_units
              : variant.selling_units.filter(u => u.is_active)
            return (
              <div
                key={variant.id}
                style={{
                  border: '1px solid var(--admin-border)',
                  borderRadius: 14,
                  padding: 16,
                  background: 'var(--admin-card-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <div className="adm64-row-title">
                    <ProductImageFrame
                      variant="admin-thumb"
                      variantImagePath={variant.image_path}
                      productImagePath={detail.product.image_path}
                      alt={variant.variant_name}
                    />
                    <div>
                      <strong>
                        {variant.variant_name}{' '}
                        {variant.size_label ? `(${variant.size_label})` : ''}
                      </strong>
                      <small>
                        SKU: <code>{variant.sku}</code>
                      </small>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <AdminStatusPill
                      label={variant.is_active ? 'Local Active' : 'Archived'}
                      tone={variant.is_active ? 'success' : 'neutral'}
                    />
                    <AdminStatusPill
                      label={
                        variant.effective_active
                          ? 'Effective Active'
                          : 'Hidden Online'
                      }
                      tone={variant.effective_active ? 'info' : 'warning'}
                    />
                    {variant.identity_locked && (
                      <AdminStatusPill
                        label="Identity Locked (History Exists)"
                        tone="warning"
                      />
                    )}

                    <Link
                      to={`/admin/inventory/${variant.id}`}
                      className="admin-btn admin-btn-secondary"
                    >
                      Manage Stock Batches
                    </Link>
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      onClick={() => openEditVariant(variant)}
                    >
                      Edit Variant
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      onClick={() => {
                        setToggleVariantTarget(variant)
                        setDialogError('')
                        setUncertainVariantSub(null)
                      }}
                    >
                      {variant.is_active ? 'Archive' : 'Restore'}
                    </button>
                  </div>
                </div>

                {/* Selling Units Sub-table */}
                <div className="adm64-table-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                      borderBottom: '1px solid var(--admin-border)',
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>
                      Case Configurations ({visibleUnits.length})
                    </strong>
                    <button
                      type="button"
                      className="admin-btn admin-btn-primary"
                      onClick={() => openCreateUnit(variant)}
                    >
                      + Add Case
                    </button>
                  </div>

                  {visibleUnits.length === 0 ? (
                    <div className="adm64-empty" style={{ padding: 16 }}>
                      <p>No active cases</p>
                    </div>
                  ) : (
                    <div className="adm64-table-scroll">
                      <table className="adm64-table">
                        <thead>
                          <tr>
                            <th>Packaging</th>
                            <th>Pieces / Case</th>
                            <th>Wholesale Price</th>
                            <th>Local Status</th>
                            <th>Online Storefront</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleUnits.map((unit) => (
                            <tr key={unit.id}>
                              <td style={{ textTransform: 'capitalize', fontWeight: 600 }}>
                                {unit.unit_name}
                              </td>
                              <td>{unit.pieces_per_unit} pcs</td>
                              <td style={{ fontWeight: 700 }}>
                                {formatPhpCurrency(unit.price)}
                              </td>
                              <td>
                                <AdminStatusPill
                                  label={unit.is_active ? 'Active' : 'Archived'}
                                  tone={unit.is_active ? 'success' : 'neutral'}
                                />
                              </td>
                              <td>
                                <AdminStatusPill
                                  label={
                                    unit.effective_online
                                      ? 'Online Enabled'
                                      : unit.is_online_enabled
                                        ? 'Enabled (Blocked by parent)'
                                        : 'Offline'
                                  }
                                  tone={
                                    unit.effective_online
                                      ? 'info'
                                      : unit.is_online_enabled
                                        ? 'warning'
                                        : 'neutral'
                                  }
                                />
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', gap: 6 }}>
                                  <button
                                    type="button"
                                    className="admin-btn admin-btn-secondary"
                                    onClick={() => openEditUnit(variant, unit)}
                                  >
                                    Edit Price / Status
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-btn admin-btn-secondary"
                                    onClick={() => {
                                      setToggleUnitTarget(unit)
                                      setDialogError('')
                                      setUncertainUnitSub(null)
                                    }}
                                  >
                                    {unit.is_active ? 'Archive' : 'Restore'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add / Edit Variant Modal */}
      <AdminConfirmDialog
        open={variantDialogOpen}
        title={editingVariant ? 'Edit Variant' : 'Add Variant'}
        subtitle={
          editingVariant
            ? `Parent product "${detail.product.name}" cannot be changed.`
            : `Adding variant under "${detail.product.name}".`
        }
        warningText={
          editingVariant?.identity_locked
            ? 'SKU, Variant Name, and Size Label are locked because stock, order, sale, or purchase history exists for this variant. You may still update the variant photo and active status.'
            : undefined
        }
        confirmLabel={editingVariant ? 'Save Variant' : 'Create Variant'}
        confirmDisabled={variantPhotoBusy}
        submitting={submitting || variantPhotoBusy}
        uncertainRetryAvailable={Boolean(uncertainVariantSub)}
        errorMessage={dialogError}
        onConfirm={handleSaveVariantSubmit}
        onRetrySameRequest={() => {
          if (uncertainVariantSub) {
            void executeVariantSave(uncertainVariantSub, 'Variant saved.', () => {
              setVariantDialogOpen(false)
              setEditingVariant(null)
            })
          }
        }}
        onRefresh={() => {
          setUncertainVariantSub(null)
          void onReloadDetail()
        }}
        onClose={() => {
          if (variantPhotoBusy) return
          setVariantDialogOpen(false)
          setUncertainVariantSub(null)
        }}
      >
        <div className="adm64-form-grid">
          <label className="wf-field">
            <span>SKU (max 100 chars)</span>
            <input
              type="text"
              className="adm64-input"
              value={skuDraft}
              maxLength={100}
              disabled={
                submitting ||
                Boolean(uncertainVariantSub) ||
                Boolean(editingVariant?.identity_locked)
              }
              onChange={(e) => {
                setSkuDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="e.g., GFH-CITRUS-350"
            />
          </label>

          <label className="wf-field">
            <span>Variant name (max 150 chars)</span>
            <input
              type="text"
              className="adm64-input"
              value={variantNameDraft}
              maxLength={150}
              disabled={
                submitting ||
                Boolean(uncertainVariantSub) ||
                Boolean(editingVariant?.identity_locked)
              }
              onChange={(e) => {
                setVariantNameDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="e.g., Original Calamansi"
            />
          </label>

          <label className="wf-field full">
            <span>Size label (optional, max 100 chars)</span>
            <input
              type="text"
              className="adm64-input"
              value={sizeLabelDraft}
              maxLength={100}
              disabled={
                submitting ||
                Boolean(uncertainVariantSub) ||
                Boolean(editingVariant?.identity_locked)
              }
              onChange={(e) => {
                setSizeLabelDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="e.g., 350 mL"
            />
          </label>
        </div>

        <ProductImageUploadField
          key={editingVariant ? editingVariant.id : reservedVariantId}
          label="Variant Photo (optional — falls back to parent product image)"
          scope="variants"
          entityId={editingVariant ? editingVariant.id : reservedVariantId}
          value={variantImagePathDraft}
          persistedValue={editingVariant?.image_path ?? null}
          allowRecovery={Boolean(editingVariant)}
          fallbackPath={detail.product.image_path}
          previewTitle={
            [detail.brand.name, detail.product.name, variantNameDraft.trim()]
              .filter(Boolean)
              .join(' ') || detail.product.name
          }
          previewSubtitle={
            sizeLabelDraft.trim()
              ? `${sizeLabelDraft.trim()} · Case`
              : undefined
          }
          previewCategory={detail.category.name}
          disabled={submitting || Boolean(uncertainVariantSub)}
          onChangePath={(next) => setVariantImagePathDraft(next)}
          onUploadedUnlinkedPath={(uploadedPath) =>
            setUnlinkedVariantUploads((prev) =>
              prev.includes(uploadedPath) ? prev : [...prev, uploadedPath]
            )
          }
          onPersistPath={editingVariant ? handlePersistVariantImage : undefined}
          onRefreshRecord={editingVariant ? onReloadDetail : undefined}
          onBusyChange={setVariantPhotoBusy}
          onUnsavedStateChange={setHasUnsavedVariantPhoto}
        />

        {!editingVariant && variantImagePathDraft && (
          <div className="adm64-banner-warning" role="status">
            <strong>Draft variant photo uploaded (not yet permanently saved):</strong>{' '}
            Click <strong>Create Variant</strong> below to persist this variant
            and link its photo.
          </div>
        )}

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={variantActiveDraft}
            disabled={submitting || Boolean(uncertainVariantSub)}
            onChange={(e) => setVariantActiveDraft(e.target.checked)}
          />
          <span>Variant is locally active</span>
        </label>
      </AdminConfirmDialog>

      {/* Archive / Restore Variant Modal */}
      <AdminConfirmDialog
        open={Boolean(toggleVariantTarget)}
        title={
          toggleVariantTarget?.is_active ? 'Archive Variant' : 'Restore Variant'
        }
        subtitle={
          toggleVariantTarget
            ? `${toggleVariantTarget.variant_name} (${toggleVariantTarget.sku})`
            : undefined
        }
        warningText={
          toggleVariantTarget?.is_active
            ? 'Archiving this variant hides it and its selling units from the storefront without cancelling existing orders or deleting physical batch inventory.'
            : 'Restoring this variant allows active online selling units to appear on the storefront when the product, category, and brand are active.'
        }
        confirmLabel={
          toggleVariantTarget?.is_active ? 'Confirm Archive' : 'Confirm Restore'
        }
        danger={Boolean(toggleVariantTarget?.is_active)}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainVariantSub)}
        errorMessage={dialogError}
        onConfirm={handleConfirmVariantToggle}
        onRetrySameRequest={() => {
          if (uncertainVariantSub) {
            void executeVariantSave(
              uncertainVariantSub,
              toggleVariantTarget?.is_active
                ? 'Variant archived.'
                : 'Variant restored.',
              () => setToggleVariantTarget(null)
            )
          }
        }}
        onRefresh={() => {
          setUncertainVariantSub(null)
          void onReloadDetail()
        }}
        onClose={() => {
          setToggleVariantTarget(null)
          setUncertainVariantSub(null)
        }}
      />

      {/* Add / Edit Case Configuration Modal */}
      <AdminConfirmDialog
        open={unitDialogOpen}
        title={
          editingUnit ? 'Edit Case Configuration' : 'Add Case Configuration'
        }
        subtitle={
          unitParentVariant
            ? `${unitParentVariant.variant_name} (${unitParentVariant.sku})`
            : undefined
        }
        warningText={
          editingUnit
            ? 'For a new case size, archive the active case and add a configuration. Existing orders retain their original size and price.'
            : 'Enter the price of one case and the number of pieces it contains. Only one case can be active per variant.'
        }
        confirmLabel={editingUnit ? 'Save Selling Unit' : 'Create Selling Unit'}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainUnitSub)}
        errorMessage={dialogError}
        onConfirm={handleSaveUnitSubmit}
        onRetrySameRequest={() => {
          if (uncertainUnitSub) {
            void executeUnitSave(uncertainUnitSub, 'Selling unit saved.', () => {
              setUnitDialogOpen(false)
              setEditingUnit(null)
              setUnitParentVariant(null)
            })
          }
        }}
        onRefresh={() => {
          setUncertainUnitSub(null)
          void onReloadDetail()
        }}
        onClose={() => {
          setUnitDialogOpen(false)
          setEditingUnit(null)
          setUnitParentVariant(null)
          setUncertainUnitSub(null)
        }}
      >
        <div className="adm64-form-grid">
          <label className="wf-field">
            <span>Pieces per case (min 2)</span>
            <input
              type="number"
              min={2}
              step={1}
              className="adm64-input"
              value={piecesDraft}
              disabled={
                submitting ||
                Boolean(uncertainUnitSub) ||
                Boolean(editingUnit)
              }
              onChange={(e) => {
                setPiecesDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
            />
          </label>

          <label className="wf-field full">
            <span>Price per case (PHP)</span>
            <input
              type="text"
              inputMode="decimal"
              className="adm64-input"
              value={priceDraft}
              disabled={submitting || Boolean(uncertainUnitSub)}
              onChange={(e) => {
                setPriceDraft(e.target.value)
                if (dialogError) setDialogError('')
              }}
              placeholder="e.g., 150.00"
            />
          </label>
        </div>

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={unitActiveDraft}
            disabled={submitting || Boolean(uncertainUnitSub)}
            onChange={(e) => setUnitActiveDraft(e.target.checked)}
          />
          <span>Selling unit is active</span>
        </label>

        <label className="wf-checkbox-row">
          <input
            type="checkbox"
            checked={unitOnlineDraft}
            disabled={submitting || Boolean(uncertainUnitSub)}
            onChange={(e) => setUnitOnlineDraft(e.target.checked)}
          />
          <span>Online-enabled for customer storefront ordering</span>
        </label>
      </AdminConfirmDialog>

      {/* Archive / Restore Selling Unit Modal */}
      <AdminConfirmDialog
        open={Boolean(toggleUnitTarget)}
        title={
          toggleUnitTarget?.is_active
            ? 'Archive Selling Unit'
            : 'Restore Selling Unit'
        }
        subtitle={
          toggleUnitTarget
            ? `${toggleUnitTarget.unit_name} (${toggleUnitTarget.pieces_per_unit} pcs · ${formatPhpCurrency(toggleUnitTarget.price)})`
            : undefined
        }
        warningText={
          toggleUnitTarget?.is_active
            ? 'Archiving removes this packaging option from new storefront orders while leaving historical orders intact.'
            : 'Restoring re-activates this selling unit cleanly.'
        }
        confirmLabel={
          toggleUnitTarget?.is_active ? 'Confirm Archive' : 'Confirm Restore'
        }
        danger={Boolean(toggleUnitTarget?.is_active)}
        submitting={submitting}
        uncertainRetryAvailable={Boolean(uncertainUnitSub)}
        errorMessage={dialogError}
        onConfirm={handleConfirmUnitToggle}
        onRetrySameRequest={() => {
          if (uncertainUnitSub) {
            void executeUnitSave(
              uncertainUnitSub,
              toggleUnitTarget?.is_active
                ? 'Selling unit archived.'
                : 'Selling unit restored.',
              () => setToggleUnitTarget(null)
            )
          }
        }}
        onRefresh={() => {
          setUncertainUnitSub(null)
          void onReloadDetail()
        }}
        onClose={() => {
          setToggleUnitTarget(null)
          setUncertainUnitSub(null)
        }}
      />
    </section>
  )
}
