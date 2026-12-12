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
  formatExpiryStatus,
  formatSignedQuantityDelta,
  validateBatchStockAdjustment,
  type AdminInventoryBatchRow,
  type FrozenStockSubmission,
} from '../../../utils/adminInventoryModel.ts'
import { formatManilaDateLabel } from '../../../utils/businessDates.ts'
import { AdminConfirmDialog } from '../shared/AdminConfirmDialog.tsx'

export function AdjustStockDialog({
  open,
  action,
  adminId,
  batch,
  sellingUnits,
  onSuccess,
  onRefreshParent,
  onAuthErrorRecheck,
  onClose,
}: {
  open: boolean
  action: 'adjustment' | 'damaged' | 'expired'
  adminId: string
  batch: AdminInventoryBatchRow | null
  sellingUnits: readonly AdminCatalogSellingUnit[]
  onSuccess: (message: string) => Promise<void>
  onRefreshParent: () => Promise<void>
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
  onClose: () => void
}) {
  const activeAdminRef = useRef(adminId)
  useEffect(() => {
    activeAdminRef.current = adminId
  }, [adminId])

  const isPurchaseLinked =
    batch !== null &&
    Boolean(batch.purchase_order_item_id || batch.purchase_receipt_id)

  const canIncrease =
    batch !== null &&
    !isPurchaseLinked &&
    batch.expiry_status !== 'expired' &&
    batch.expiry_status !== 'unknown'

  const [direction, setDirection] = useState<'add' | 'deduct'>(
    action === 'adjustment' && canIncrease ? 'add' : 'deduct'
  )
  const [piecesCountRaw, setPiecesCountRaw] = useState('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)

  const [helperUnitId, setHelperUnitId] = useState(
    sellingUnits[0]?.id ?? ''
  )
  const [helperUnitsCount, setHelperUnitsCount] = useState('')
  const [helperError, setHelperError] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenStockSubmission | null>(null)

  if (!open || !batch) return null

  const selectedHelperUnit =
    sellingUnits.find((u) => u.id === helperUnitId) ?? sellingUnits[0] ?? null

  const effectiveDirection =
    action === 'damaged' || action === 'expired' || !canIncrease
      ? 'deduct'
      : direction

  const rawMagnitude = Number(piecesCountRaw.trim())
  const computedDelta =
    piecesCountRaw.trim() !== '' &&
    Number.isInteger(rawMagnitude) &&
    rawMagnitude > 0
      ? effectiveDirection === 'add'
        ? rawMagnitude
        : -rawMagnitude
      : NaN

  const expectedRemaining = Number.isInteger(computedDelta)
    ? batch.quantity_on_hand + computedDelta
    : batch.quantity_on_hand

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
    setPiecesCountRaw(String(converted.pieces))
    if (errorMessage) setErrorMessage('')
  }

  async function executeChange(submission: FrozenStockSubmission) {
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
          ? `Stock change recorded (${formatSignedQuantityDelta(response.quantity_delta)} pcs, confirmed from existing request receipt).`
          : `Stock change recorded (${formatSignedQuantityDelta(response.quantity_delta)} pcs).`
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
        if (c.shouldRefresh) {
          await onRefreshParent()
        }
        return
      }

      setUncertainSub(submission)
      setErrorMessage(
        'Could not confirm whether stock change completed. Refresh batches before retrying.'
      )
    }
  }

  function handleConfirm() {
    if (!batch) return
    if (batch.review_required) {
      setErrorMessage(
        'This batch is flagged for reconciliation review and cannot be adjusted normally.'
      )
      return
    }

    const validated = validateBatchStockAdjustment({
      action,
      batch,
      quantityDeltaRaw: computedDelta,
      reason,
    })
    if (!validated.ok) {
      setErrorMessage(validated.message)
      return
    }

    if (!confirmed) {
      setErrorMessage(
        'Check the confirmation box before applying this inventory movement.'
      )
      return
    }

    const frozen = createFrozenStockSubmission({
      ownerId: adminId,
      action,
      batchId: batch.id,
      expectedVersion: batch.row_version,
      data: validated.data,
    })
    void executeChange(frozen)
  }

  const expiryDisplay = formatExpiryStatus(batch.expiry_status)

  const title =
    action === 'adjustment'
      ? 'Adjust Batch Stock'
      : action === 'damaged'
        ? 'Record Damaged Stock Deduction'
        : 'Dispose Expired Warehouse Stock'

  const warningText =
    batch.review_required
      ? 'Inventory reconciliation is required on this batch before any adjustment can be submitted.'
      : action === 'expired'
        ? 'Physical disposal permanently deducts expired unreserved pieces from this warehouse batch. It does not remove reserved goods or create sales/financial loss entries.'
        : action === 'damaged'
          ? 'Damaged-stock deductions only reduce unreserved warehouse pieces and record a physical audit movement.'
          : isPurchaseLinked && action === 'adjustment'
            ? 'Positive manual adjustments are blocked on purchase-linked batches to preserve costed inventory. Negative corrections, damaged deductions, and eligible expired disposal remain supported.'
            : !canIncrease
              ? 'This batch is expired or has unknown expiry, so stock increases are blocked. Only deductions from unreserved pieces are permitted.'
              : 'Adjustments preserve reserved pieces and in-transit goods, and never permit negative warehouse balances.'

  return (
    <AdminConfirmDialog
      open={open}
      title={title}
      subtitle={`Batch ${batch.batch_number} (v${batch.row_version}) · Exp: ${batch.expiration_date ? formatManilaDateLabel(batch.expiration_date) : 'Unknown'}`}
      details={[
        {
          label: 'Current on-hand quantity',
          value: `${batch.quantity_on_hand.toLocaleString('en-US')} pcs`,
        },
        {
          label: 'Reserved quantity (protected)',
          value: `${batch.quantity_reserved.toLocaleString('en-US')} pcs`,
        },
        {
          label: 'Unreserved available to deduct',
          value: `${batch.unreserved_pieces.toLocaleString('en-US')} pcs`,
        },
        {
          label: 'Expiry status',
          value: expiryDisplay.label,
        },
        {
          label: 'Proposed quantity change',
          value: Number.isInteger(computedDelta)
            ? `${formatSignedQuantityDelta(computedDelta)} pcs`
            : '—',
        },
        {
          label: 'Expected remaining physical quantity',
          value: Number.isInteger(computedDelta)
            ? `${expectedRemaining.toLocaleString('en-US')} pcs`
            : `${batch.quantity_on_hand.toLocaleString('en-US')} pcs`,
          highlight: true,
        },
      ]}
      warningText={warningText}
      confirmLabel={
        action === 'expired'
          ? 'Confirm Expired Disposal'
          : action === 'damaged'
            ? 'Confirm Damaged Deduction'
            : 'Confirm Stock Adjustment'
      }
      danger={action !== 'adjustment' || effectiveDirection === 'deduct'}
      confirmDisabled={batch.review_required}
      submitting={submitting}
      uncertainRetryAvailable={Boolean(uncertainSub)}
      errorMessage={errorMessage}
      onConfirm={handleConfirm}
      onRetrySameRequest={() => {
        if (uncertainSub) void executeChange(uncertainSub)
      }}
      onRefresh={() => {
        setUncertainSub(null)
        void onRefreshParent()
      }}
      onClose={() => {
        setUncertainSub(null)
        onClose()
      }}
    >
      {action === 'adjustment' && (
        <div className="wf-field">
          <span>Adjustment direction</span>
          <div style={{ display: 'flex', gap: 10 }}>
            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input
                type="radio"
                name="adj-direction"
                checked={effectiveDirection === 'add'}
                disabled={!canIncrease || submitting || Boolean(uncertainSub)}
                onChange={() => setDirection('add')}
              />
              Add stock (+)
            </label>
            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input
                type="radio"
                name="adj-direction"
                checked={effectiveDirection === 'deduct'}
                disabled={submitting || Boolean(uncertainSub)}
                onChange={() => setDirection('deduct')}
              />
              Deduct stock (-)
            </label>
          </div>
        </div>
      )}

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
            Wholesale Quantity Conversion Helper (optional — submits pieces)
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
        <span>
          {effectiveDirection === 'add'
            ? 'Pieces to add (+)'
            : 'Pieces to deduct (-)'}
        </span>
        <input
          type="number"
          min={1}
          step={1}
          className="adm64-input"
          value={piecesCountRaw}
          disabled={batch.review_required || submitting || Boolean(uncertainSub)}
          onChange={(e) => {
            setPiecesCountRaw(e.target.value)
            if (errorMessage) setErrorMessage('')
          }}
          placeholder="e.g., 6"
        />
      </label>

      <label className="wf-field">
        <span>Reason (single line, max 500 chars)</span>
        <input
          type="text"
          className="adm64-input"
          value={reason}
          maxLength={500}
          disabled={batch.review_required || submitting || Boolean(uncertainSub)}
          onChange={(e) => {
            setReason(e.target.value)
            if (errorMessage) setErrorMessage('')
          }}
          placeholder="e.g., Cycle count correction / Damaged case disposal"
        />
      </label>

      <label className="wf-checkbox-row">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={batch.review_required || submitting || Boolean(uncertainSub)}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          I inspected the physical warehouse count and confirm this stock movement.
        </span>
      </label>
    </AdminConfirmDialog>
  )
}
