import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { ProductImageFrame } from '../../../components/ProductImageFrame.tsx'
import {
  ProductImageServiceError,
  listExistingUploadedProductImages,
  prepareNormalizedProductImage,
  uploadNormalizedProductImage,
  type NormalizedProductImage,
} from '../../../services/productImageService.ts'
import type { FrozenCatalogSubmission } from '../../../utils/adminCatalogModel.ts'
import {
  DEFAULT_PRODUCT_IMAGE_TRIM,
  MAX_TRIM_PERCENT_PER_EDGE,
  validateProductImageFileMeta,
  validateProductImageTrim,
  type ProductImageScope,
  type ProductImageTrim,
} from '../../../utils/productImageModel.ts'
import type {
  ProductImagePersistOutcome,
  RecoverableProductImageObject,
} from '../../../utils/productImagePersistence.ts'

type PersistActionPhase =
  | 'idle'
  | 'processing'
  | 'uploading'
  | 'saving'
  | 'removing'
  | 'discovering'

type PendingUnsavedPersist = {
  targetPath: string | null
  action: 'attach' | 'remove'
  retrySubmission: FrozenCatalogSubmission<'product' | 'variant'> | null
  isConflict: boolean
  retryable: boolean
}

function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
  }
  return `${(bytes / 1024).toFixed(1)} KB`
}

function formatMimeShort(contentType: string): string {
  if (contentType === 'image/webp') return 'WebP'
  if (contentType === 'image/jpeg') return 'JPEG'
  if (contentType === 'image/png') return 'PNG'
  return contentType
}

function formatTimestampShort(iso: string | null): string {
  if (!iso) return 'Previously uploaded'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Date(ms).toLocaleString('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function ProductImageUploadField({
  label,
  scope,
  entityId,
  value,
  persistedValue,
  fallbackPath = null,
  fallbackUrl = null,
  previewTitle,
  previewSubtitle,
  previewCategory,
  allowRecovery = false,
  disabled = false,
  onChangePath,
  onUploadedUnlinkedPath,
  onPersistPath,
  onRefreshRecord,
  onBusyChange,
  onUnsavedStateChange,
}: {
  label: string
  scope: ProductImageScope
  entityId: string
  value: string | null
  /** Currently saved DB image_path (for existing products/variants). */
  persistedValue?: string | null
  /** Optional parent product image_path for variant fallback preview. */
  fallbackPath?: string | null
  /** Backwards-compatible fallback URL if caller does not pass fallbackPath. */
  fallbackUrl?: string | null
  /** Optional title displayed inside the customer product card preview. */
  previewTitle?: string
  /** Optional packaging subtitle displayed inside the customer product card preview. */
  previewSubtitle?: string
  /** Optional category label for placeholder fallback inside preview. */
  previewCategory?: string
  /** Enables read-only "Attach Existing Photo" recovery for existing products/variants. */
  allowRecovery?: boolean
  disabled?: boolean
  onChangePath: (nextPath: string | null) => void
  onUploadedUnlinkedPath?: (uploadedPath: string) => void
  /**
   * When provided (existing product or existing variant), confirming upload/attach/removal
   * immediately persists `image_path` via `admin_save_catalog` without requiring a separate Save click.
   */
  onPersistPath?: (
    nextPath: string | null,
    retrySubmission?: FrozenCatalogSubmission<'product' | 'variant'> | null
  ) => Promise<ProductImagePersistOutcome>
  /** Refreshes the latest server record after a concurrent modification conflict. */
  onRefreshRecord?: () => Promise<void> | void
  /** Notifies parent editor while upload/persistence is active so conflicting saves are disabled. */
  onBusyChange?: (busy: boolean) => void
  /** Notifies parent editor when an uploaded photo is not yet persisted in the database. */
  onUnsavedStateChange?: (hasUnsavedPhoto: boolean) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const originalUrlRef = useRef<string | null>(null)
  const normalizedUrlRef = useRef<string | null>(null)
  const processSeqRef = useRef(0)
  const inFlightRef = useRef(false)

  const hasImmediatePersist = Boolean(onPersistPath)
  const effectivePersistedPath = hasImmediatePersist
    ? (persistedValue ?? null)
    : null

  const [dragActive, setDragActive] = useState(false)
  const [stagedFile, setStagedFile] = useState<File | null>(null)
  const [originalPreviewUrl, setOriginalPreviewUrl] = useState<string | null>(
    null
  )
  const [normalizedResult, setNormalizedResult] =
    useState<NormalizedProductImage | null>(null)
  const [normalizedPreviewUrl, setNormalizedPreviewUrl] = useState<
    string | null
  >(null)
  const [trim, setTrim] = useState<ProductImageTrim>(DEFAULT_PRODUCT_IMAGE_TRIM)
  const [phase, setPhase] = useState<PersistActionPhase>('idle')
  const [uploadError, setUploadError] = useState('')
  const [uploadSuccess, setUploadSuccess] = useState('')
  const [uploadNotice, setUploadNotice] = useState('')

  // Failed DB save after upload/attach/remove (preserves exact path & retry submission)
  const [pendingUnsaved, setPendingUnsaved] =
    useState<PendingUnsavedPersist | null>(null)

  // Saved-photo removal confirmation state
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false)

  // Previously uploaded Storage object discovery ("Attach Existing Photo")
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [recoveryItems, setRecoveryItems] = useState<
    RecoverableProductImageObject[]
  >([])
  const [recoveryError, setRecoveryError] = useState('')
  const [selectedRecoveryPath, setSelectedRecoveryPath] = useState<
    string | null
  >(null)

  const isBusy =
    phase === 'uploading' ||
    phase === 'saving' ||
    phase === 'removing' ||
    phase === 'discovering'
  const isProcessingPreview = phase === 'processing'

  const revokeOriginalUrl = useCallback(() => {
    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current)
      originalUrlRef.current = null
    }
    setOriginalPreviewUrl(null)
  }, [])

  const revokeNormalizedUrl = useCallback(() => {
    if (normalizedUrlRef.current) {
      URL.revokeObjectURL(normalizedUrlRef.current)
      normalizedUrlRef.current = null
    }
    setNormalizedPreviewUrl(null)
  }, [])

  const clearStagedSession = useCallback(() => {
    processSeqRef.current += 1
    setStagedFile(null)
    setNormalizedResult(null)
    setTrim(DEFAULT_PRODUCT_IMAGE_TRIM)
    revokeOriginalUrl()
    revokeNormalizedUrl()
  }, [revokeNormalizedUrl, revokeOriginalUrl])

  // Reset local transient UI state cleanly whenever navigating to another entity
  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      clearStagedSession()
      setPhase('idle')
      setUploadError('')
      setUploadSuccess('')
      setUploadNotice('')
      setPendingUnsaved(null)
      setRemoveConfirmOpen(false)
      setRecoveryOpen(false)
      setRecoveryItems([])
      setRecoveryError('')
      setSelectedRecoveryPath(null)
    })
    return () => {
      active = false
    }
  }, [entityId, clearStagedSession])

  useEffect(() => {
    return () => {
      if (originalUrlRef.current) {
        URL.revokeObjectURL(originalUrlRef.current)
        originalUrlRef.current = null
      }
      if (normalizedUrlRef.current) {
        URL.revokeObjectURL(normalizedUrlRef.current)
        normalizedUrlRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    onBusyChange?.(isBusy)
    return () => {
      onBusyChange?.(false)
    }
  }, [isBusy, onBusyChange])

  const hasUnsavedPhoto =
    Boolean(pendingUnsaved) || (!hasImmediatePersist && Boolean(value))

  useEffect(() => {
    onUnsavedStateChange?.(hasUnsavedPhoto)
    return () => {
      onUnsavedStateChange?.(false)
    }
  }, [hasUnsavedPhoto, onUnsavedStateChange])

  const runNormalizationPreview = useCallback(
    async (file: File, nextTrim: ProductImageTrim) => {
      const seq = ++processSeqRef.current
      setPhase('processing')
      setUploadError('')

      const trimCheck = validateProductImageTrim(nextTrim)
      if (!trimCheck.ok) {
        if (processSeqRef.current === seq) {
          setPhase('idle')
          setUploadError(trimCheck.message)
        }
        return
      }

      try {
        const result = await prepareNormalizedProductImage(file, trimCheck.trim)
        if (processSeqRef.current !== seq) return

        const nextUrl = URL.createObjectURL(result.blob)
        if (normalizedUrlRef.current) {
          URL.revokeObjectURL(normalizedUrlRef.current)
        }
        normalizedUrlRef.current = nextUrl
        setNormalizedResult(result)
        setNormalizedPreviewUrl(nextUrl)
      } catch (err) {
        if (processSeqRef.current !== seq) return
        setNormalizedResult(null)
        revokeNormalizedUrl()
        if (err instanceof ProductImageServiceError) {
          setUploadError(err.message)
        } else {
          setUploadError(
            err instanceof Error
              ? err.message
              : 'Could not prepare normalized image preview.'
          )
        }
      } finally {
        if (processSeqRef.current === seq) {
          setPhase('idle')
        }
      }
    },
    [revokeNormalizedUrl]
  )

  async function handleSelectFile(file: File | undefined) {
    if (!file || disabled || isBusy || inFlightRef.current) return
    setUploadError('')
    setUploadSuccess('')
    setUploadNotice('')
    setRemoveConfirmOpen(false)
    setRecoveryOpen(false)

    const meta = validateProductImageFileMeta({
      name: file.name,
      type: file.type,
      size: file.size,
    })
    if (!meta.ok) {
      setUploadError(meta.message)
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    const nextOriginalUrl = URL.createObjectURL(file)
    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current)
    }
    originalUrlRef.current = nextOriginalUrl
    setOriginalPreviewUrl(nextOriginalUrl)
    setStagedFile(file)
    setTrim(DEFAULT_PRODUCT_IMAGE_TRIM)
    setNormalizedResult(null)
    revokeNormalizedUrl()

    if (inputRef.current) {
      inputRef.current.value = ''
    }

    await runNormalizationPreview(file, DEFAULT_PRODUCT_IMAGE_TRIM)
  }

  function handleTrimChange(edge: keyof ProductImageTrim, rawValue: number) {
    if (!stagedFile || isBusy) return
    const clamped = Math.max(
      0,
      Math.min(MAX_TRIM_PERCENT_PER_EDGE, Math.round(rawValue))
    )
    const nextTrim: ProductImageTrim = { ...trim, [edge]: clamped }
    setTrim(nextTrim)
    void runNormalizationPreview(stagedFile, nextTrim)
  }

  function handleResetTrim() {
    if (!stagedFile || isBusy) return
    setTrim(DEFAULT_PRODUCT_IMAGE_TRIM)
    void runNormalizationPreview(stagedFile, DEFAULT_PRODUCT_IMAGE_TRIM)
  }

  function handleCancelPreview() {
    if (isBusy) return
    setUploadError('')
    setPhase('idle')
    clearStagedSession()
  }

  async function runImmediatePersist(
    targetPath: string | null,
    action: 'attach' | 'remove',
    retrySubmission: FrozenCatalogSubmission<'product' | 'variant'> | null,
    successDetails?: string
  ) {
    if (!onPersistPath) return
    setPhase(action === 'remove' ? 'removing' : 'saving')
    const outcome = await onPersistPath(targetPath, retrySubmission)
    if (outcome.ok) {
      setPendingUnsaved(null)
      setRemoveConfirmOpen(false)
      setRecoveryOpen(false)
      setSelectedRecoveryPath(null)
      setUploadError('')
      setUploadNotice('')
      onChangePath(outcome.persistedPath)
      setUploadSuccess(
        action === 'remove'
          ? 'Photo reference removed and saved. (The underlying Storage file was not permanently deleted.)'
          : successDetails
            ? `Photo saved successfully (${successDetails}).`
            : outcome.replayed
              ? 'Photo saved successfully (confirmed from existing request receipt).'
              : 'Photo saved successfully.'
      )
      return
    }

    // Failed DB persistence: keep uploaded path preserved for retry without re-uploading!
    if (targetPath !== null) {
      onChangePath(targetPath)
    }
    setUploadSuccess('')
    setUploadNotice('')
    setUploadError(outcome.message)
    setPendingUnsaved({
      targetPath,
      action,
      retrySubmission: outcome.frozenRetrySubmission,
      isConflict: outcome.isConflict,
      retryable: outcome.retryable,
    })
  }

  async function handleConfirmUpload() {
    if (
      !normalizedResult ||
      disabled ||
      isBusy ||
      isProcessingPreview ||
      inFlightRef.current
    ) {
      return
    }
    inFlightRef.current = true
    setUploadError('')
    setUploadSuccess('')
    setUploadNotice('')
    setPhase('uploading')

    try {
      const uploaded = await uploadNormalizedProductImage(
        normalizedResult,
        scope,
        entityId
      )
      const sizeSummary = `${uploaded.width}×${uploaded.height}px ${formatMimeShort(uploaded.contentType)}, ${formatByteSize(uploaded.sizeBytes)}`
      clearStagedSession()

      if (onPersistPath) {
        onUploadedUnlinkedPath?.(uploaded.objectPath)
        await runImmediatePersist(
          uploaded.objectPath,
          'attach',
          null,
          sizeSummary
        )
      } else {
        // New draft product / new draft variant: cannot persist until entity row is created
        onChangePath(uploaded.objectPath)
        onUploadedUnlinkedPath?.(uploaded.objectPath)
        setUploadNotice(
          `Photo uploaded to draft (${sizeSummary}) — not yet permanently linked. Complete saving the new ${scope === 'products' ? 'product' : 'variant'} to persist it.`
        )
      }
    } catch (err) {
      if (err instanceof ProductImageServiceError) {
        setUploadError(err.message)
      } else {
        setUploadError(
          'Unable to upload image right now. Your previously saved photo remains intact—you may retry.'
        )
      }
    } finally {
      inFlightRef.current = false
      setPhase('idle')
    }
  }

  async function handleRetryPendingPersist() {
    if (
      !pendingUnsaved ||
      !onPersistPath ||
      disabled ||
      isBusy ||
      inFlightRef.current ||
      pendingUnsaved.isConflict ||
      !pendingUnsaved.retryable
    ) {
      return
    }
    inFlightRef.current = true
    setUploadError('')
    setUploadSuccess('')
    try {
      await runImmediatePersist(
        pendingUnsaved.targetPath,
        pendingUnsaved.action,
        pendingUnsaved.retrySubmission
      )
    } finally {
      inFlightRef.current = false
      setPhase('idle')
    }
  }

  async function handleRefreshAfterConflict() {
    if (!onRefreshRecord || isBusy || inFlightRef.current) return
    inFlightRef.current = true
    setUploadError('')
    setPhase('discovering')
    try {
      await onRefreshRecord()
      setPendingUnsaved((prev) =>
        prev
          ? {
              ...prev,
              isConflict: false,
              retryable: true,
              retrySubmission: null,
            }
          : null
      )
      setUploadNotice(
        'Latest record version loaded. Review the form, then click "Retry Saving Photo Reference" to save this uploaded photo against the refreshed version.'
      )
    } catch {
      setUploadError(
        'Unable to refresh the latest record right now. Try refreshing the page.'
      )
    } finally {
      inFlightRef.current = false
      setPhase('idle')
    }
  }

  function handleDismissPendingUnsaved() {
    if (isBusy) return
    setPendingUnsaved(null)
    setUploadError('')
    setUploadNotice(
      'Discarded unsaved photo reference from form preview. Previously saved photo reference remains active (uploaded Storage object was not deleted).'
    )
    onChangePath(effectivePersistedPath)
  }

  async function handleOpenRecovery() {
    if (!allowRecovery || !onPersistPath || disabled || isBusy || inFlightRef.current) {
      return
    }
    if (recoveryOpen) {
      setRecoveryOpen(false)
      return
    }
    inFlightRef.current = true
    setRecoveryError('')
    setUploadError('')
    setUploadSuccess('')
    setRemoveConfirmOpen(false)
    clearStagedSession()
    setRecoveryOpen(true)
    setPhase('discovering')

    try {
      const items = await listExistingUploadedProductImages(scope, entityId)
      setRecoveryItems(items)
      setSelectedRecoveryPath(null)
    } catch (err) {
      setRecoveryItems([])
      if (err instanceof ProductImageServiceError) {
        setRecoveryError(err.message)
      } else {
        setRecoveryError(
          'Unable to inspect existing uploaded photos for this record right now.'
        )
      }
    } finally {
      inFlightRef.current = false
      setPhase('idle')
    }
  }

  async function handleConfirmAttachExisting() {
    if (
      !selectedRecoveryPath ||
      !onPersistPath ||
      disabled ||
      isBusy ||
      inFlightRef.current
    ) {
      return
    }
    inFlightRef.current = true
    setUploadError('')
    setUploadSuccess('')
    setRecoveryError('')
    try {
      await runImmediatePersist(
        selectedRecoveryPath,
        'attach',
        null,
        'attached existing Storage photo without re-uploading'
      )
    } finally {
      inFlightRef.current = false
      setPhase('idle')
    }
  }

  async function handleConfirmRemoveSaved() {
    if (!onPersistPath || disabled || isBusy || inFlightRef.current) return
    inFlightRef.current = true
    setUploadError('')
    setUploadSuccess('')
    setUploadNotice('')
    try {
      await runImmediatePersist(null, 'remove', null)
    } finally {
      inFlightRef.current = false
      setPhase('idle')
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    void handleSelectFile(event.target.files?.[0])
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!disabled && !isBusy) setDragActive(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    void handleSelectFile(event.dataTransfer.files?.[0])
  }

  const hasTrimAdjustments =
    trim.top > 0 || trim.right > 0 || trim.bottom > 0 || trim.left > 0

  const cardPreviewTitle =
    previewTitle?.trim() ||
    (scope === 'variants' ? 'Variant Preview' : 'Wholesale Product Preview')
  const cardPreviewSubtitle =
    previewSubtitle?.trim() || 'case wholesale unit'

  const phaseBannerText =
    phase === 'processing'
      ? 'Processing image...'
      : phase === 'uploading'
        ? 'Uploading image to gfh-product-images...'
        : phase === 'saving'
          ? 'Saving image reference to database...'
          : phase === 'removing'
            ? 'Saving photo removal...'
            : phase === 'discovering'
              ? 'Checking existing uploaded photos...'
              : ''

  const selectedRecoveryItem = recoveryItems.find(
    (item) => item.objectPath === selectedRecoveryPath
  )

  const displayStatusBadge = pendingUnsaved
    ? { label: 'Uploaded — Not Yet Saved', tone: 'warning' as const }
    : !hasImmediatePersist && value
      ? { label: 'Uploaded to Draft — Save Record to Persist', tone: 'warning' as const }
      : hasImmediatePersist && effectivePersistedPath
        ? { label: 'Saved in Database', tone: 'success' as const }
        : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <span
          style={{
            fontSize: 12.5,
            fontWeight: 600,
            color: 'var(--admin-text-secondary)',
          }}
        >
          {label}
        </span>
        {displayStatusBadge && (
          <span
            className={`adm64-photo-status-pill ${displayStatusBadge.tone}`}
            role="status"
          >
            {displayStatusBadge.label}
          </span>
        )}
      </div>

      <div
        className={`adm64-upload-box ${dragActive ? 'drag-active' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <ProductImageFrame
          variant="admin-preview"
          variantImagePath={scope === 'variants' ? value : null}
          productImagePath={
            scope === 'products' ? value : fallbackPath ?? fallbackUrl
          }
          alt={label}
          placeholderText="No photo"
        />

        <div
          style={{
            flex: 1,
            minWidth: 200,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/webp,image/jpeg,image/png,.webp,.jpg,.jpeg,.png"
            disabled={disabled || isBusy}
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={disabled || isBusy}
              onClick={() => inputRef.current?.click()}
            >
              {phase === 'uploading'
                ? 'Uploading...'
                : phase === 'saving'
                  ? 'Saving Photo...'
                  : stagedFile
                    ? 'Choose Another Photo'
                    : value
                      ? 'Replace Photo'
                      : 'Upload Photo'}
            </button>

            {allowRecovery && hasImmediatePersist && (
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={disabled || isBusy}
                onClick={() => void handleOpenRecovery()}
              >
                {recoveryOpen ? 'Close Existing Photos' : 'Attach Existing Photo'}
              </button>
            )}

            {hasImmediatePersist && effectivePersistedPath && !pendingUnsaved && (
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={disabled || isBusy}
                onClick={() => {
                  setUploadError('')
                  setUploadSuccess('')
                  setRecoveryOpen(false)
                  setRemoveConfirmOpen((prev) => !prev)
                }}
              >
                Remove Photo
              </button>
            )}

            {!hasImmediatePersist && value && (
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={disabled || isBusy}
                onClick={() => {
                  setUploadError('')
                  setUploadSuccess('')
                  setUploadNotice(
                    'Draft image reference cleared. Previously uploaded Storage object was not deleted.'
                  )
                  onChangePath(null)
                }}
              >
                Remove Draft Photo
              </button>
            )}
          </div>

          <small style={{ color: 'var(--admin-text-muted)', fontSize: 11.5 }}>
            Drag &amp; drop or choose a JPEG, PNG, or WebP photo (max 5 MiB
            source; normalized locally to 800×800px white-canvas WebP/JPEG ≤ 2
            MiB).{' '}
            {hasImmediatePersist
              ? 'Confirming uploads and saves the photo reference immediately.'
              : 'For new drafts, uploaded photos are persisted when you create the record.'}
          </small>

          {value && (
            <code
              style={{
                fontSize: 11,
                color: 'var(--admin-text-secondary)',
                wordBreak: 'break-all',
              }}
            >
              {value}
            </code>
          )}
        </div>
      </div>

      {phaseBannerText && (
        <div className="adm64-banner-info" role="status" aria-live="polite">
          {phaseBannerText}
        </div>
      )}

      {/* Confirmation prompt before removing a saved photo reference */}
      {removeConfirmOpen && hasImmediatePersist && effectivePersistedPath && (
        <div className="adm64-banner-warning" role="alertdialog" aria-label="Confirm photo removal">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <strong>Remove saved photo reference?</strong> This immediately
              saves an empty photo reference to the database without permanently
              deleting the underlying file from <code>gfh-product-images</code>.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="admin-btn admin-btn-danger"
                disabled={disabled || isBusy}
                onClick={() => void handleConfirmRemoveSaved()}
              >
                {phase === 'removing'
                  ? 'Removing Photo...'
                  : 'Confirm Remove Photo'}
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={isBusy}
                onClick={() => setRemoveConfirmOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Failed DB persistence recovery bar (retry without re-uploading duplicate file) */}
      {pendingUnsaved && hasImmediatePersist && (
        <div className="adm64-banner-warning" role="alert">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <strong>
                {pendingUnsaved.action === 'remove'
                  ? 'Photo removal not yet saved.'
                  : 'Photo uploaded to Storage, but not yet saved to the database.'}
              </strong>{' '}
              {pendingUnsaved.targetPath && (
                <>
                  Uploaded path preserved: <code>{pendingUnsaved.targetPath}</code>.{' '}
                </>
              )}
              {effectivePersistedPath
                ? 'Your previously saved database photo remains intact.'
                : 'No database photo reference is currently saved.'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {pendingUnsaved.isConflict ? (
                onRefreshRecord && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    disabled={disabled || isBusy}
                    onClick={() => void handleRefreshAfterConflict()}
                  >
                    Refresh Latest Record
                  </button>
                )
              ) : (
                pendingUnsaved.retryable && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    disabled={disabled || isBusy}
                    onClick={() => void handleRetryPendingPersist()}
                  >
                    {phase === 'saving' || phase === 'removing'
                      ? 'Saving Photo Reference...'
                      : 'Retry Saving Photo Reference'}
                  </button>
                )
              )}
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                disabled={isBusy}
                onClick={handleDismissPendingUnsaved}
              >
                Cancel Unsaved Photo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Read-only Storage recovery panel ("Attach Existing Photo") */}
      {recoveryOpen && allowRecovery && hasImmediatePersist && (
        <div
          className="adm64-image-staging-panel"
          role="region"
          aria-label="Attach existing uploaded photo from storage"
        >
          <div className="adm64-image-staging-header">
            <div>
              <strong>Attach Existing Uploaded Photo</strong>
              <small>
                Showing validated image files already stored under{' '}
                <code>{`${scope}/${entityId}/`}</code>. Select one to preview
                and confirm attachment without uploading another copy.
              </small>
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={isBusy}
              onClick={() => setRecoveryOpen(false)}
            >
              Close
            </button>
          </div>

          {recoveryError && (
            <div className="adm64-banner-danger" role="alert">
              {recoveryError}
            </div>
          )}

          {phase === 'discovering' ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--admin-text-secondary)' }}>
              Checking <code>{`${scope}/${entityId}/`}</code> in{' '}
              <code>gfh-product-images</code>...
            </p>
          ) : recoveryItems.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--admin-text-secondary)' }}>
              No valid previously uploaded photos were found in{' '}
              <code>{`${scope}/${entityId}/`}</code>.
            </p>
          ) : (
            <>
              <div className="adm64-recovery-list">
                {recoveryItems.map((item) => {
                  const isCurrent = item.objectPath === effectivePersistedPath
                  const isSelected = item.objectPath === selectedRecoveryPath
                  return (
                    <button
                      key={item.objectPath}
                      type="button"
                      className={`adm64-recovery-item ${isSelected ? 'selected' : ''}`}
                      disabled={isBusy}
                      onClick={() => setSelectedRecoveryPath(item.objectPath)}
                    >
                      <ProductImageFrame
                        variant="admin-thumb"
                        productImagePath={item.objectPath}
                        alt={item.fileName}
                      />
                      <div className="adm64-recovery-item-meta">
                        <strong>
                          {item.fileName}
                          {isCurrent ? ' (Currently saved)' : ''}
                        </strong>
                        <small>
                          {item.sizeBytes !== null
                            ? formatByteSize(item.sizeBytes)
                            : 'Size unknown'}{' '}
                          · {formatTimestampShort(item.updatedAt)}
                        </small>
                      </div>
                    </button>
                  )
                })}
              </div>

              {selectedRecoveryItem && (
                <div className="adm64-recovery-confirm-preview">
                  <div className="adm64-preview-tile">
                    <span className="adm64-preview-tile-label">
                      Selected Photo — Customer Product Card Preview
                    </span>
                    <div className="adm64-storefront-card-preview">
                      <ProductImageFrame
                        variant="catalog"
                        productImagePath={selectedRecoveryItem.objectPath}
                        alt={cardPreviewTitle}
                        categoryName={previewCategory}
                        loading="eager"
                      />
                      <div className="adm64-storefront-card-preview-body">
                        <div className="adm64-storefront-card-preview-title">
                          {cardPreviewTitle}
                        </div>
                        <div className="adm64-storefront-card-preview-sub">
                          {cardPreviewSubtitle}
                        </div>
                        <div className="adm64-storefront-card-preview-stock">
                          ● In Stock
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="adm64-image-staging-actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      disabled={isBusy}
                      onClick={() => setSelectedRecoveryPath(null)}
                    >
                      Cancel Selection
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-primary"
                      disabled={
                        disabled ||
                        isBusy ||
                        selectedRecoveryItem.objectPath === effectivePersistedPath
                      }
                      onClick={() => void handleConfirmAttachExisting()}
                    >
                      {phase === 'saving'
                        ? 'Attaching & Saving Photo...'
                        : selectedRecoveryItem.objectPath === effectivePersistedPath
                          ? 'Already Saved on Record'
                          : 'Confirm & Attach Selected Photo'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Pre-upload normalization preview & optional border trim panel */}
      {stagedFile && (
        <div
          className="adm64-image-staging-panel"
          role="region"
          aria-label="Normalized product image preview and optional border trim"
        >
          <div className="adm64-image-staging-header">
            <div>
              <strong>Preview &amp; Optional Border Adjustment</strong>
              <small>
                Review the normalized 800×800 white-canvas output and customer
                storefront card preview before{' '}
                {hasImmediatePersist
                  ? 'uploading and saving.'
                  : 'uploading to your draft.'}
              </small>
            </div>
            {normalizedResult && (
              <span className="adm64-image-staging-meta">
                {normalizedResult.width}×{normalizedResult.height}px ·{' '}
                {formatMimeShort(normalizedResult.contentType)} ·{' '}
                {formatByteSize(normalizedResult.sizeBytes)}
              </span>
            )}
          </div>

          <div className="adm64-image-preview-grid">
            <div className="adm64-preview-tile">
              <span className="adm64-preview-tile-label">
                1. Original Source
                {normalizedResult
                  ? ` (${normalizedResult.sourceWidth}×${normalizedResult.sourceHeight}px, ${formatByteSize(stagedFile.size)})`
                  : ` (${formatByteSize(stagedFile.size)})`}
              </span>
              <div className="adm64-preview-stage">
                {originalPreviewUrl ? (
                  <img
                    src={originalPreviewUrl}
                    alt="Original selected product photo"
                  />
                ) : (
                  <span>Loading source...</span>
                )}
              </div>
            </div>

            <div className="adm64-preview-tile">
              <span className="adm64-preview-tile-label">
                2. Normalized 800×800 White Canvas
              </span>
              <div className="adm64-preview-stage">
                {isProcessingPreview ? (
                  <span>Processing image...</span>
                ) : normalizedPreviewUrl ? (
                  <img
                    src={normalizedPreviewUrl}
                    alt="Normalized 800 by 800 white canvas preview"
                  />
                ) : (
                  <span>Preview unavailable</span>
                )}
              </div>
            </div>

            <div className="adm64-preview-tile">
              <span className="adm64-preview-tile-label">
                3. Customer Product Card Preview
              </span>
              <div className="adm64-storefront-card-preview">
                <ProductImageFrame
                  variant="catalog"
                  directSrc={normalizedPreviewUrl}
                  alt={cardPreviewTitle}
                  categoryName={previewCategory}
                  loading="eager"
                />
                <div className="adm64-storefront-card-preview-body">
                  <div className="adm64-storefront-card-preview-title">
                    {cardPreviewTitle}
                  </div>
                  <div className="adm64-storefront-card-preview-sub">
                    {cardPreviewSubtitle}
                  </div>
                  <div className="adm64-storefront-card-preview-stock">
                    ● In Stock
                  </div>
                  <div className="adm64-storefront-card-preview-price">
                    ₱0.00 <span>per case</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="adm64-trim-section">
            <div className="adm64-trim-header">
              <span>Optional Edge Trim (0% = no cropping)</span>
              <small>
                Use only to remove unwanted outer black bars or excess empty
                margins. Genuine dark packaging inside the product is never
                auto-removed.
              </small>
            </div>

            <div className="adm64-trim-grid">
              {(
                [
                  ['top', 'Top'],
                  ['bottom', 'Bottom'],
                  ['left', 'Left'],
                  ['right', 'Right'],
                ] as const
              ).map(([edge, edgeLabel]) => (
                <label key={edge} className="adm64-trim-control">
                  <span>
                    {edgeLabel}: <strong>{trim[edge]}%</strong>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={MAX_TRIM_PERCENT_PER_EDGE}
                    step={1}
                    value={trim[edge]}
                    disabled={isBusy}
                    onChange={(e) =>
                      handleTrimChange(edge, Number(e.target.value))
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="adm64-image-staging-actions">
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={isBusy || !hasTrimAdjustments}
              onClick={handleResetTrim}
            >
              Reset Adjustments
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={isBusy}
              onClick={handleCancelPreview}
            >
              Cancel
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={
                disabled ||
                isBusy ||
                isProcessingPreview ||
                !normalizedResult
              }
              onClick={() => void handleConfirmUpload()}
            >
              {phase === 'uploading'
                ? 'Uploading Image...'
                : phase === 'saving'
                  ? 'Saving Image Reference...'
                  : hasImmediatePersist
                    ? 'Confirm, Upload & Save Photo'
                    : 'Confirm & Upload to Draft'}
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <div className="adm64-banner-danger" role="alert">
          {uploadError}
        </div>
      )}

      {uploadSuccess && (
        <div className="adm64-banner-success" role="status">
          {uploadSuccess}
        </div>
      )}

      {uploadNotice && (
        <div className="adm64-banner-info" role="status">
          {uploadNotice}
        </div>
      )}
    </div>
  )
}
