import { newBatchNumber } from '../../../utils/quickPurchase.ts'
import { addCalendarDays } from '../../../utils/businessDates.ts'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AdminCatalogInventoryServiceError } from '../../../services/adminCatalogService.ts'
import { receiveAdminPurchase } from '../../../services/adminPurchasingService.ts'
import {
  getAdminAuthErrorReason,
  type AdminAuthErrorReason,
} from '../../../utils/adminAuth.ts'
import { formatPhpCurrency } from '../../../utils/adminModel.ts'
import {
  PURCHASING_LIMITS,
  computeReceiptPreviewTotals,
  createFrozenReceivePurchaseSubmission,
  validateReceivePurchaseForm,
  type AdminPurchaseDetailItem,
  type AdminPurchaseDetailResponse,
  type FrozenReceivePurchaseSubmission,
} from '../../../utils/adminPurchasingModel.ts'
import '../../../components/workflow/OrderWorkflowDialogs.css'

type LotRowDraft = {
  key: string
  purchaseOrderItemId: string
  batchNumber: string
  expirationDate: string
  quantityRaw: string
}

export function ReceivePurchaseDialog({
  open,
  adminId,
  detail,
  onSuccess,
  onRefreshParent,
  onAuthErrorRecheck,
  onClose,
}: {
  open: boolean
  adminId: string
  detail: AdminPurchaseDetailResponse
  onSuccess: (receiptNumber: string, updatedDetail: AdminPurchaseDetailResponse, replayed: boolean) => Promise<void>
  onRefreshParent: () => Promise<void>
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
  onClose: () => void
}) {
  const activeAdminRef = useRef(adminId)
  useEffect(() => {
    activeAdminRef.current = adminId
  }, [adminId])

  const outstandingItems = detail.items.filter((item) => item.remaining_quantity > 0)

  const [supplierDeliveryRef, setSupplierDeliveryRef] = useState('')
  const [notes, setNotes] = useState('')
  const [lots, setLots] = useState<LotRowDraft[]>(() =>
    outstandingItems.map((item, idx) => ({
      key: `lot-${idx}-${item.id}`,
      purchaseOrderItemId: item.id,
      batchNumber: newBatchNumber(),
      expirationDate: '',
      quantityRaw: String(item.remaining_quantity),
    }))
  )
  const [split, setSplit] = useState<{ key: string; quantity: string } | null>(null)
  const [confirmedInspection, setConfirmedInspection] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenReceivePurchaseSubmission | null>(null)

  if (!open) return null

  const itemMap = new Map<string, AdminPurchaseDetailItem>(
    outstandingItems.map((item) => [item.id, item])
  )
  const remainingMap = new Map<string, number>(
    outstandingItems.map((item) => [item.id, item.remaining_quantity])
  )

  const hasArchivedWarnings =
    !detail.supplier_current_active ||
    detail.items.some((item) => item.remaining_quantity > 0 && !item.current_active)

  const locked = submitting || Boolean(uncertainSub)
  const atLimit = lots.length >= PURCHASING_LIMITS.maxLinesPerReceipt
  const skipped = outstandingItems.filter(item => !lots.some(l => l.purchaseOrderItemId === item.id))

  function updateLots(next: LotRowDraft[]) {
    if (locked) return
    setLots(next)
    setConfirmedInspection(false)
    setSplit(null)
    setErrorMessage('')
  }

  function newRow(item: AdminPurchaseDetailItem, quantity: number): LotRowDraft {
    return {
      key: crypto.randomUUID(),
      purchaseOrderItemId: item.id,
      batchNumber: newBatchNumber(),
      expirationDate: '',
      quantityRaw: String(quantity),
    }
  }

  function splitBatch(index: number, count: number) {
    const lot = lots[index]
    const item = itemMap.get(lot.purchaseOrderItemId)
    const qty = Number(lot.quantityRaw)
    if (locked || atLimit || !item || !Number.isInteger(qty) || qty > item.remaining_quantity ||
        !Number.isInteger(count) || count < 1 || count >= qty) return
    const next = [...lots]
    next.splice(index, 1,
      { ...lot, quantityRaw: String(qty - count) },
      newRow(item, count)
    )
    updateLots(next)
  }

  function handleUpdateLot(key: string, patch: Partial<Pick<LotRowDraft, 'quantityRaw' | 'expirationDate' | 'batchNumber'>>) {
    updateLots(lots.map(l => l.key === key ? { ...l, ...patch } : l))
  }

  async function executeReceive(submission: FrozenReceivePurchaseSubmission) {
    if (submitting) return
    const reqAdmin = adminId
    setSubmitting(true)
    setErrorMessage('')

    try {
      const response = await receiveAdminPurchase(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setSubmitting(false)
      setUncertainSub(null)
      onClose()
      await onSuccess(
        response.receipt_number,
        response.purchase,
        response.replayed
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
        'We could not verify whether goods receiving completed. Refresh order details before retrying.'
      )
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainSub) {
      void executeReceive(uncertainSub)
      return
    }

    if (split) return
    const validated = validateReceivePurchaseForm({
      supplierDeliveryReference: supplierDeliveryRef,
      notes,
      manilaToday: detail.today,
      remainingByItemId: remainingMap,
      lines: lots.map((l) => ({
        purchaseOrderItemId: l.purchaseOrderItemId,
        batchNumber: l.batchNumber,
        expirationDate: l.expirationDate,
        quantityRaw: l.quantityRaw,
      })),
    })

    if (!validated.ok) {
      setErrorMessage(validated.message.replace(/^Lot (\d+):/, 'Batch $1:'))
      return
    }

    if (!confirmedInspection) {
      setErrorMessage(
        'Confirm you inspected the goods before adding them to stock.'
      )
      return
    }

    const frozen = createFrozenReceivePurchaseSubmission({
      ownerId: adminId,
      purchaseId: detail.order.id,
      expectedVersion: detail.order.row_version,
      data: validated.data,
    })

    void executeReceive(frozen)
  }

  const preview = computeReceiptPreviewTotals(
    lots.map((l) => {
      const item = itemMap.get(l.purchaseOrderItemId)
      return {
        quantityRaw: l.quantityRaw,
        piecesPerUnit: item?.pieces_per_unit ?? 0,
        unitCost: item?.unit_cost ?? 0,
      }
    })
  )

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adm65-receive-title"
    >
      <div className="wf-dialog" style={{ maxWidth: 820, overflowWrap: 'anywhere' }}>
        <div className="wf-dialog-header">
          <div>
            <h2 id="adm65-receive-title">
              Receive Products — {detail.order.purchase_order_number}
            </h2>
            <p>
              <strong>{detail.supplier.name}</strong> · Expiration must be after {detail.today}.
            </p>
          </div>
        </div>

        {hasArchivedWarnings && (
          <div className="wf-warning-box">
            <strong>Archived Catalog/Supplier Notice:</strong> Either this supplier or one or more ordered catalog items were archived after ordering. You may still receive the outstanding agreed deliveries into inventory batches.
          </div>
        )}

        <div className="wf-warning-box">
          Enter only accepted quantities. Skipped products stay on the order.
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <details>
            <summary>Delivery reference and notes (optional)</summary>
            <div className="adm64-form-grid">
            <label className="wf-field">
              <span>Delivery reference</span>
              <input
                type="text"
                className="adm64-input"
                value={supplierDeliveryRef}
                maxLength={PURCHASING_LIMITS.supplierReferenceMax}
                disabled={locked}
                onChange={(e) => setSupplierDeliveryRef(e.target.value)}
                placeholder="e.g., DR-2026-0891"
              />
            </label>

            <label className="wf-field">
              <span>Notes</span>
              <input
                type="text"
                className="adm64-input"
                value={notes}
                maxLength={PURCHASING_LIMITS.purchaseNotesMax}
                disabled={locked}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Partial morning truck delivery"
              />
            </label>
            </div>
          </details>

          <strong style={{ fontSize: 14 }}>Products received</strong>
          <div
            style={{
              maxHeight: 300,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              paddingRight: 4,
            }}
          >
            {skipped.map(item => (
              <div className="wf-summary-row" key={item.id}>
                <span>{item.product_name} · {item.sku} · Skipped</span>
                <button type="button" className="wf-btn" disabled={locked || atLimit}
                  onClick={() => updateLots([...lots, newRow(item, item.remaining_quantity)])}>Include</button>
              </div>
            ))}
            {lots.map((lot, idx) => {
              const matchedItem = itemMap.get(lot.purchaseOrderItemId)
              const qty = Number(lot.quantityRaw)
              const validQty = Number.isInteger(qty) && qty > 0
              const canSplit = matchedItem && validQty && qty >= 2 && qty <= matchedItem.remaining_quantity
              const splitting = split?.key === lot.key
              const move = Number(split?.quantity)
              const sameProduct = lots.some(other => other.key !== lot.key && other.purchaseOrderItemId === lot.purchaseOrderItemId)
              const lotPieces =
                matchedItem && validQty
                  ? qty * matchedItem.pieces_per_unit
                  : 0
              const lotCost =
                matchedItem && validQty
                  ? (qty * Math.round(matchedItem.unit_cost * 100)) / 100
                  : 0

              return (
                <div
                  key={lot.key}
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ flex: '1 1 230px', minWidth: 0 }}>
                      <strong style={{ fontSize: 14 }}>
                        {matchedItem ? [matchedItem.brand_name, matchedItem.product_name, matchedItem.variant_name, matchedItem.size_label].filter(Boolean).join(' ') : 'Product no longer outstanding'}
                      </strong>
                      <div style={{ fontSize: 12, color: 'var(--admin-text-secondary)', marginTop: 4 }}>
                        Batch {idx + 1}
                        {matchedItem && <> · {matchedItem.sku} · {matchedItem.pieces_per_unit} pcs/{matchedItem.unit_name} · {matchedItem.remaining_quantity} remaining</>}
                      </div>
                    </div>
                    {canSplit && !splitting && (
                      <button type="button" className="wf-btn" disabled={locked || atLimit}
                        onClick={() => {
                          setErrorMessage('')
                          setSplit({ key: lot.key, quantity: '1' })
                        }}>Split Batch</button>
                    )}
                    {(lots.length > 1 || !matchedItem) && (
                      <button type="button" className="wf-btn" disabled={locked}
                        onClick={() => updateLots(lots.filter(l => l.key !== lot.key))}>
                        {sameProduct ? 'Remove Batch' : 'Skip'}
                      </button>
                    )}
                  </div>
                  {splitting && split && matchedItem && (
                    <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
                      <label className="wf-field" style={{ flex: '1 1 180px', minWidth: 0 }}>
                        Move to new batch ({matchedItem.unit_name})
                        <input className="adm64-input" type="number" min={1} max={qty - 1} step={1}
                          disabled={locked} value={split.quantity}
                          onChange={e => setSplit({ key: lot.key, quantity: e.target.value })} />
                      </label>
                      <button type="button" className="wf-btn wf-btn-primary"
                        disabled={locked || atLimit || !canSplit || !Number.isInteger(move) || move < 1 || move >= qty}
                        onClick={() => splitBatch(idx, move)}>Apply Split</button>
                      <button type="button" className="wf-btn" disabled={locked}
                        onClick={() => { setSplit(null); setErrorMessage('') }}>Cancel Split</button>
                    </div>
                  )}
                  <div className="adm64-form-grid">
                    <label className="wf-field">
                      <span>Batch number *</span>
                      <input
                        type="text"
                        className="adm64-input"
                        value={lot.batchNumber}
                        maxLength={120}
                        disabled={locked}
                        onChange={(e) =>
                          handleUpdateLot(lot.key, { batchNumber: e.target.value })
                        }
                        placeholder="e.g., SUP-LOT-001"
                      />
                    </label>

                    <label className="wf-field">
                      <span>Expiration date *</span>
                      <input
                        type="date"
                        className="adm64-input"
                        min={addCalendarDays(detail.today, 1)}
                        value={lot.expirationDate}
                        disabled={locked}
                        onChange={(e) =>
                          handleUpdateLot(lot.key, {
                            expirationDate: e.target.value,
                          })
                        }
                      />
                    </label>

                    <label className="wf-field">
                      <span>
                        Quantity to receive ({matchedItem?.unit_name ?? 'unit'}) *
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        className="adm64-input"
                        value={lot.quantityRaw}
                        disabled={locked}
                        onChange={(e) =>
                          handleUpdateLot(lot.key, { quantityRaw: e.target.value })
                        }
                      />
                    </label>

                    <div
                      className="wf-field"
                      style={{ justifyContent: 'flex-end' }}
                    >
                      <span>Pieces and cost</span>
                      <strong style={{ fontSize: 13 }}>
                        {lotPieces.toLocaleString('en-US')} pcs ·{' '}
                        {formatPhpCurrency(lotCost)}
                      </strong>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="wf-summary-box">
            <div className="wf-summary-row">
              <span>Pieces to add</span>
              <strong>{preview.totalPieces.toLocaleString('en-US')} pcs</strong>
            </div>
            <div className="wf-summary-row wf-summary-total">
              <span>Cost of goods received</span>
              <strong>{formatPhpCurrency(preview.totalCost)}</strong>
            </div>
          </div>

          <label className="wf-checkbox-row">
            <input
              type="checkbox"
              checked={confirmedInspection}
              disabled={locked}
              onChange={(e) => setConfirmedInspection(e.target.checked)}
            />
            <span>
              I counted and inspected these goods, excluding missing, damaged, expired or rejected items.
            </span>
          </label>

          {errorMessage && (
            <div className="wf-error" role="alert">
              {errorMessage}
            </div>
          )}

          <div className="wf-actions">
            <button
              type="button"
              className="wf-btn wf-btn-secondary"
              disabled={locked}
              onClick={() => {
                setSplit(null)
                void onRefreshParent()
              }}
            >
              Refresh PO
            </button>
            <button
              type="button"
              className="wf-btn wf-btn-secondary"
              disabled={submitting}
              onClick={() => {
                setUncertainSub(null)
                onClose()
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="wf-btn wf-btn-primary"
              disabled={submitting || Boolean(split)}
            >
              {submitting
                ? 'Receiving Goods...'
                : uncertainSub
                  ? 'Retry Exact Receipt'
                  : 'Confirm Receipt'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
