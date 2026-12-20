import { useEffect, useRef, useState } from 'react'
import { AdminCatalogInventoryServiceError } from '../../../services/adminCatalogService.ts'
import { changeAdminStock } from '../../../services/adminInventoryService.ts'
import {
  getAdminAuthErrorReason,
  type AdminAuthErrorReason,
} from '../../../utils/adminAuth.ts'
import type { AdminCatalogSellingUnit } from '../../../utils/adminCatalogModel.ts'
import {
  INVENTORY_LIMITS,
  convertWholesaleToPieces,
  createFrozenStockSubmission,
  validateOpenBatchForm,
  type FrozenStockSubmission,
} from '../../../utils/adminInventoryModel.ts'
import { addCalendarDays, parseIsoDate } from '../../../utils/businessDates.ts'
import { AdminConfirmDialog } from '../shared/AdminConfirmDialog.tsx'
import './openBatch.css'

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
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const units = sellingUnits.filter((u) => u.is_active)
  const [unitId, setUnitId] = useState(
    () => units.find((u) => u.unit_name === 'case')?.id ?? units[0]?.id ?? ''
  )
  const unit = units.find((u) => u.id === unitId)
  const conversion = unit ? convertWholesaleToPieces(quantity, unit.pieces_per_unit) : null
  const pieces = conversion?.ok ? conversion.pieces : unitId ? 0 : Number(quantity)
  const validQuantity =
    Number.isInteger(pieces) && pieces > 0 && pieces <= INVENTORY_LIMITS.quantityMax
  const minDate = parseIsoDate(manilaToday) ? addCalendarDays(manilaToday, 1) : undefined

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenStockSubmission | null>(null)

  const locked = submitting || Boolean(uncertainSub)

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
      const count = response.quantity_delta.toLocaleString('en-US')
      await onSuccess(response.replayed
        ? `Opening stock already saved (${count} pcs).`
        : `Opening stock saved (${count} pcs).`)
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
      setErrorMessage('Save status unknown. Retry the same request to check.')
    }
  }

  function handleConfirm() {
    if (locked) return
    if (!batchNumber.trim()) {
      setErrorMessage('Enter a batch number.')
      return
    }
    if (unitId && !unit) {
      setErrorMessage('The unit changed. Reopen the form to check it.')
      return
    }
    if (!expirationDate || expirationDate <= manilaToday) {
      setErrorMessage('Choose a future expiration date.')
      return
    }
    if (!validQuantity) {
      setErrorMessage(Number.isInteger(Number(quantity)) && Number(quantity) > 0
        ? 'This quantity is too large.'
        : 'Enter a whole number greater than zero.')
      return
    }
    const validated = validateOpenBatchForm({
      variantId,
      batchNumber,
      expirationDate,
      quantityPiecesRaw: pieces,
      reason: note.trim() || 'Opening stock',
      manilaToday,
      existingBatchNumbers,
    })

    if (!validated.ok) {
      setErrorMessage(validated.message)
      return
    }

    if (!confirmed) {
      setErrorMessage('Please confirm the stock details.')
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

  return (
    <AdminConfirmDialog
      open={open}
      title="Opening stock"
      subtitle={variantLabel}
      confirmLabel="Save stock"
      confirmDisabled={!confirmed}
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
      <div
        className="opening-stock-fields"
        onChange={() => {
          setConfirmed(false)
          setErrorMessage('')
        }}
      >
        <label className="wf-field">
          Batch number
          <input
            type="text"
            className="adm64-input"
            value={batchNumber}
            maxLength={INVENTORY_LIMITS.batchNumberMax}
            disabled={locked}
            onChange={(e) => setBatchNumber(e.target.value)}
            placeholder="e.g. B-001"
          />
        </label>
        <label className="wf-field">
          Expiration date
          <input
            type="date"
            className="adm64-input"
            min={minDate}
            value={expirationDate}
            disabled={locked}
            onChange={(e) => setExpirationDate(e.target.value)}
          />
        </label>
        <label className={units.length ? 'wf-field' : 'wf-field opening-stock-wide'}>
          {units.length ? 'Quantity' : 'Quantity (pieces)'}
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            className="adm64-input"
            value={quantity}
            placeholder="0"
            disabled={locked}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </label>
        {units.length > 0 && (
          <label className="wf-field">
            Unit
            <select
              className="adm64-select"
              value={unit?.id ?? ''}
              disabled={locked}
              onChange={(e) => setUnitId(e.target.value)}
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.unit_name.charAt(0).toUpperCase() + u.unit_name.slice(1)} ({u.pieces_per_unit} pcs)
                </option>
              ))}
              <option value="">Pieces</option>
            </select>
          </label>
        )}
        <div className="opening-stock-wide opening-stock-total">
          <span>Stock to add</span>
          <output aria-live="polite">
            {validQuantity ? pieces.toLocaleString('en-US') + (pieces === 1 ? ' piece' : ' pieces') : '—'}
          </output>
        </div>
        <details className="opening-stock-wide opening-stock-note">
          <summary>{note.trim() ? 'Edit note' : 'Add note'}</summary>
          <input
            type="text"
            aria-label="Note"
            className="adm64-input"
            value={note}
            maxLength={INVENTORY_LIMITS.reasonMax}
            placeholder="Opening stock"
            disabled={locked}
            onChange={(e) => setNote(e.target.value)}
          />
        </details>
      </div>
      <label className="opening-stock-confirm">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={locked}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I checked the batch and quantity
      </label>
    </AdminConfirmDialog>
  )
}
