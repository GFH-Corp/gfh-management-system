import { useEffect, useRef, useState } from 'react'
import { AdminCatalogInventoryServiceError } from '../../../services/adminCatalogService.ts'
import { changeAdminStock } from '../../../services/adminInventoryService.ts'
import {
  getAdminAuthErrorReason,
  type AdminAuthErrorReason,
} from '../../../utils/adminAuth.ts'
import type { AdminCatalogSellingUnit } from '../../../utils/adminCatalogModel.ts'
import {
  convertWholesaleToPieces,
  createFrozenStockSubmission,
  validateOpenBatchForm,
  type FrozenStockSubmission,
} from '../../../utils/adminInventoryModel.ts'
import { AdminConfirmDialog } from '../shared/AdminConfirmDialog.tsx'

export function OpenBatchDialog({
  open,
  adminId,
  variantId,
  variantLabel,
  manilaToday,
  existingBatchNumbers,
  sellingUnits,
  onSuccess,
  onAuthErrorRecheck,
  onClose,
}: {
  open: boolean
  adminId: string
  variantId: string
  variantLabel: string
  manilaToday: string
  existingBatchNumbers: readonly string[]
  sellingUnits: readonly AdminCatalogSellingUnit[]
  onSuccess: (message: string) => Promise<void>
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
  onClose: () => void
}) {
  const activeAdminRef = useRef(adminId)
  useEffect(() => {
    activeAdminRef.current = adminId
  }, [adminId])

  const [batchNumber, setBatchNumber] = useState('')
  const [expirationDate, setExpirationDate] = useState('')
  const [quantityPieces, setQuantityPieces] = useState('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)

  // Wholesale helper state
  const [helperUnitId, setHelperUnitId] = useState(
    sellingUnits[0]?.id ?? ''
  )
  const [helperUnitsCount, setHelperUnitsCount] = useState('')
  const [helperError, setHelperError] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenStockSubmission | null>(null)

  const selectedHelperUnit =
    sellingUnits.find((u) => u.id === helperUnitId) ?? sellingUnits[0] ?? null

  function handleApplyHelper() {
    if (!selectedHelperUnit) return
    const converted = convertWholesaleToPieces(
      helperUnitsCount,
      selectedHelperUnit.pieces_per_unit
    )
    if (!converted.ok) {
      setHelperError(converted.message)
      return
    }
    setHelperError('')
    setQuantityPieces(String(converted.pieces))
    if (errorMessage) setErrorMessage('')
  }

  async function executeOpenBatch(submission: FrozenStockSubmission) {
    if (submitting) return
    const reqAdmin = adminId
    setSubmitting(true)
    setErrorMessage('')

    try {
      const response = await changeAdminStock(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setSubmitting(false)
      setUncertainSub(null)
      onClose()
      await onSuccess(
        response.replayed
          ? `Opening batch recorded (+${response.quantity_delta} pcs, confirmed from existing request receipt).`
          : `Opening batch recorded (+${response.quantity_delta} pcs).`
      )
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setSubmitting(false)
      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainSub(null)
          setErrorMessage(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainSub(submission)
          setErrorMessage(c.userMessage)
          return
        }
        setUncertainSub(null)
        setErrorMessage(c.userMessage)
        return
      }

      setUncertainSub(submission)
      setErrorMessage(
        'Could not confirm whether opening stock saved. Refresh batches before retrying.'
      )
    }
  }

  function handleConfirm() {
    const validated = validateOpenBatchForm({
      variantId,
      batchNumber,
      expirationDate,
      quantityPiecesRaw: quantityPieces,
      reason,
      manilaToday,
      existingBatchNumbers,
    })

    if (!validated.ok) {
      setErrorMessage(validated.message)
      return
    }

    if (!confirmed) {
      setErrorMessage(
        'Check the confirmation box before recording opening warehouse stock.'
      )
      return
    }

    const frozen = createFrozenStockSubmission({
      ownerId: adminId,
      action: 'open_batch',
      batchId: globalThis.crypto.randomUUID(),
      expectedVersion: 0,
      data: validated.data,
    })

    void executeOpenBatch(frozen)
  }

  const parsedPieces = Number(quantityPieces)
  const validPreviewPieces =
    Number.isInteger(parsedPieces) && parsedPieces > 0
      ? `${parsedPieces.toLocaleString('en-US')} pcs`
      : '—'

  return (
    <AdminConfirmDialog
      open={open}
      title="Record Opening Batch Stock"
      subtitle={`Variant: ${variantLabel} · Controlled initialization only`}
      details={[
        { label: 'Current batch stock', value: 'New batch (0 pcs prior)' },
        {
          label: 'Proposed opening quantity',
          value: validPreviewPieces,
          highlight: true,
        },
        {
          label: 'Manila today cutoff (strictly >)',
          value: manilaToday || 'Asia/Manila',
        },
      ]}
      warningText="Opening stock initializes physical warehouse inventory only. It does not replace supplier purchasing workflows and does not create sales, payment records, or invented purchasing cost."
      confirmLabel="Confirm Opening Batch"
      submitting={submitting}
      uncertainRetryAvailable={Boolean(uncertainSub)}
      errorMessage={errorMessage}
      onConfirm={handleConfirm}
      onRetrySameRequest={() => {
        if (uncertainSub) void executeOpenBatch(uncertainSub)
      }}
      onClose={() => {
        setUncertainSub(null)
        onClose()
      }}
    >
      <div className="adm64-form-grid">
        <label className="wf-field">
          <span>Batch number (unique per variant, max 120 chars)</span>
          <input
            type="text"
            className="adm64-input"
            value={batchNumber}
            maxLength={120}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => {
              setBatchNumber(e.target.value)
              if (errorMessage) setErrorMessage('')
            }}
            placeholder="e.g., B-2026-001"
          />
        </label>

        <label className="wf-field">
          <span>Expiration date (future Manila date, YYYY-MM-DD)</span>
          <input
            type="date"
            className="adm64-input"
            value={expirationDate}
            disabled={submitting || Boolean(uncertainSub)}
            onChange={(e) => {
              setExpirationDate(e.target.value)
              if (errorMessage) setErrorMessage('')
            }}
          />
        </label>
      </div>

      {sellingUnits.length > 0 && (
        <div
          style={{
            border: '1px solid var(--admin-border)',
            borderRadius: 10,
            padding: 10,
            background: 'var(--admin-card-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--admin-text-secondary)',
            }}
          >
            Wholesale Quantity Conversion Helper (optional — submits validated pieces)
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <select
              className="adm64-select"
              style={{ flex: '1 1 160px' }}
              value={selectedHelperUnit?.id ?? ''}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => setHelperUnitId(e.target.value)}
            >
              {sellingUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.unit_name} ({u.pieces_per_unit} pcs)
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              step={1}
              className="adm64-input"
              style={{ width: 110 }}
              placeholder="Units"
              value={helperUnitsCount}
              disabled={submitting || Boolean(uncertainSub)}
              onChange={(e) => setHelperUnitsCount(e.target.value)}
            />
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={submitting || Boolean(uncertainSub)}
              onClick={handleApplyHelper}
            >
              Convert to Pieces
            </button>
          </div>
          {helperError && (
            <small style={{ color: 'var(--admin-danger)' }}>{helperError}</small>
          )}
        </div>
      )}

      <label className="wf-field">
        <span>Opening quantity (internal physical pieces)</span>
        <input
          type="number"
          min={1}
          step={1}
          className="adm64-input"
          value={quantityPieces}
          disabled={submitting || Boolean(uncertainSub)}
          onChange={(e) => {
            setQuantityPieces(e.target.value)
            if (errorMessage) setErrorMessage('')
          }}
          placeholder="e.g., 60"
        />
      </label>

      <label className="wf-field">
        <span>Reason (single line, max 500 chars)</span>
        <input
          type="text"
          className="adm64-input"
          value={reason}
          maxLength={500}
          disabled={submitting || Boolean(uncertainSub)}
          onChange={(e) => {
            setReason(e.target.value)
            if (errorMessage) setErrorMessage('')
          }}
          placeholder="e.g., Initial warehouse count for wholesale opening stock"
        />
      </label>

      <label className="wf-checkbox-row">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={submitting || Boolean(uncertainSub)}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          I verified the physical batch count, unique batch number, and future expiration date.
        </span>
      </label>
    </AdminConfirmDialog>
  )
}
