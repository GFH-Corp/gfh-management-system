import { useState } from 'react'
import type { FormEvent } from 'react'
import type {
  AdminOrderAllocation,
  AdminOrderDetailItem,
} from '../../utils/adminModel.ts'
import { formatManilaDateLabel } from '../../utils/businessDates.ts'
import { MAX_CANCELLATION_REASON_LENGTH } from '../../utils/orderWorkflowModel.ts'
import { validateFulfillmentReason } from '../../utils/orderFulfillmentModel.ts'
import '../workflow/OrderWorkflowDialogs.css'

export function ReturnDeliveryDialog({
  open,
  orderNumber,
  items,
  allocations,
  hasExpiredTransitStock,
  submitting,
  uncertainRetryAvailable,
  errorMessage,
  onClearError,
  onConfirmReturn,
  onRetrySameRequest,
  onRefreshStatus,
  onClose,
}: {
  open: boolean
  orderNumber: string
  items: AdminOrderDetailItem[]
  allocations: AdminOrderAllocation[]
  hasExpiredTransitStock: boolean
  submitting: boolean
  uncertainRetryAvailable: boolean
  errorMessage: string
  onClearError: () => void
  onConfirmReturn: (reason: string) => void
  onRetrySameRequest: () => void
  onRefreshStatus: () => void
  onClose: () => void
}) {
  const [verifiedIntact, setVerifiedIntact] = useState(false)
  const [reasonInput, setReasonInput] = useState('')
  const [validationError, setValidationError] = useState('')

  if (!open) return null

  const dispatchedAllocs = allocations.filter(
    (a) => a.allocation_status === 'dispatched'
  )
  const rowsToShow = dispatchedAllocs.length > 0 ? dispatchedAllocs : allocations

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainRetryAvailable) {
      onRetrySameRequest()
      return
    }

    if (!verifiedIntact) {
      setValidationError(
        'Please inspect and confirm that ALL original quantities and batches physically returned intact.'
      )
      return
    }

    const check = validateFulfillmentReason(
      reasonInput,
      'return and cancellation reason'
    )
    if (!check.ok) {
      setValidationError(check.message)
      return
    }

    setValidationError('')
    onConfirmReturn(check.reason)
  }

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-return-title"
    >
      <div className="wf-dialog" style={{ maxWidth: 600 }}>
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-return-title">Receive Returned Goods &amp; Cancel</h2>
            <p>
              Order <strong className="admin-mono">{orderNumber}</strong>
            </p>
          </div>
        </div>

        <div className="wf-error" role="note">
          <strong>Intact Full-Return Inspection Required:</strong> Only execute
          this return after inspecting and confirming that <strong>every</strong>{' '}
          original dispatched batch and quantity physically returned intact. Do{' '}
          <strong>not</strong> use this action for damaged, missing, or
          partially returned goods—keep discrepancy cases flagged for
          reconciliation.
        </div>

        <div className="wf-summary-box" style={{ maxHeight: 170, overflowY: 'auto' }}>
          <strong style={{ fontSize: 12.5 }}>
            Original dispatched allocations to verify
          </strong>
          {rowsToShow.length === 0 ? (
            <span>No dispatched allocation details found.</span>
          ) : (
            rowsToShow.map((alloc, idx) => {
              const matched = items.find((i) => i.id === alloc.order_item_id)
              return (
                <div
                  key={`${alloc.order_item_id}-${alloc.batch_number}-${idx}`}
                  className="wf-summary-row"
                >
                  <span>
                    <strong className="admin-mono">{alloc.batch_number}</strong>
                    {matched ? ` · ${matched.product_name}` : ''}
                    {alloc.expiration_date
                      ? ` (Exp: ${formatManilaDateLabel(alloc.expiration_date)})`
                      : ''}
                  </span>
                  <strong>{alloc.quantity_pieces} pcs</strong>
                </div>
              )
            })
          )}
        </div>

        <div className="wf-notice">
          Returning goods cancels the order without recording a payment or
          completed sale.{' '}
          {hasExpiredTransitStock
            ? 'Note: Any expired batches in this return remain physically on hand in warehouse inventory but unavailable for sale.'
            : 'Expired returned batches remain physically on hand but unavailable for sale.'}
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={verifiedIntact}
              disabled={submitting || uncertainRetryAvailable}
              onChange={(e) => {
                setVerifiedIntact(e.target.checked)
                if (validationError) setValidationError('')
              }}
              style={{ marginTop: 2 }}
            />
            <span>
              I inspected the returned shipment and confirm all original
              quantities and batches physically returned completely intact.
            </span>
          </label>

          <label className="wf-field">
            <span>Return &amp; cancellation reason (required)</span>
            <textarea
              rows={3}
              maxLength={MAX_CANCELLATION_REASON_LENGTH}
              placeholder="Explain why goods returned and why the order is cancelled..."
              value={reasonInput}
              disabled={submitting || uncertainRetryAvailable}
              onChange={(e) => {
                setReasonInput(e.target.value)
                if (validationError) setValidationError('')
                if (errorMessage) onClearError()
              }}
            />
            <small>
              {reasonInput.trim().length}/{MAX_CANCELLATION_REASON_LENGTH}{' '}
              characters (single line without control characters)
            </small>
          </label>

          {(validationError || errorMessage) && (
            <div className="wf-error" role="alert">
              {validationError || errorMessage}
            </div>
          )}

          <div className="wf-dialog-actions">
            {uncertainRetryAvailable && (
              <button
                type="button"
                className="wf-btn"
                disabled={submitting}
                onClick={onRefreshStatus}
              >
                Refresh order status
              </button>
            )}
            <button
              type="button"
              className="wf-btn"
              disabled={submitting}
              onClick={onClose}
            >
              Keep for review
            </button>
            <button
              type="submit"
              className="wf-btn wf-btn-danger"
              disabled={
                submitting || (!uncertainRetryAvailable && !verifiedIntact)
              }
              aria-busy={submitting}
            >
              {submitting
                ? 'Processing return...'
                : uncertainRetryAvailable
                  ? 'Retry same request'
                  : 'Confirm Intact Return & Cancel Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default ReturnDeliveryDialog
