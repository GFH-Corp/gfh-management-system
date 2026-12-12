import { useState } from 'react'
import type { FormEvent } from 'react'
import type {
  AdminOrderAllocation,
  AdminOrderDetailItem,
} from '../../utils/adminModel.ts'
import { formatPhpCurrency } from '../../utils/adminModel.ts'
import '../workflow/OrderWorkflowDialogs.css'

export function DispatchDeliveryDialog({
  open,
  orderNumber,
  customerName,
  deliveryAddressText,
  codTotal,
  items,
  allocations,
  submitting,
  uncertainRetryAvailable,
  errorMessage,
  onConfirmDispatch,
  onRetrySameRequest,
  onRefreshStatus,
  onClose,
}: {
  open: boolean
  orderNumber: string
  customerName: string
  deliveryAddressText: string
  codTotal: number | null
  items: AdminOrderDetailItem[]
  allocations: AdminOrderAllocation[]
  submitting: boolean
  uncertainRetryAvailable: boolean
  errorMessage: string
  onConfirmDispatch: () => void
  onRetrySameRequest: () => void
  onRefreshStatus: () => void
  onClose: () => void
}) {
  const [checkedHandover, setCheckedHandover] = useState(false)
  const [validationError, setValidationError] = useState('')

  if (!open) return null

  const activeReserved = allocations.filter(
    (a) => a.allocation_status === 'reserved'
  )
  const totalPiecesLeaving =
    activeReserved.length > 0
      ? activeReserved.reduce((sum, a) => sum + a.quantity_pieces, 0)
      : items.reduce((sum, i) => sum + i.total_pieces, 0)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainRetryAvailable) {
      onRetrySameRequest()
      return
    }
    if (!checkedHandover) {
      setValidationError(
        'Please confirm all reserved wholesale goods were checked, packed, and handed over for delivery.'
      )
      return
    }
    setValidationError('')
    onConfirmDispatch()
  }

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-dispatch-title"
    >
      <div className="wf-dialog" style={{ maxWidth: 600 }}>
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-dispatch-title">Dispatch Delivery Order</h2>
            <p>
              Order <strong className="admin-mono">{orderNumber}</strong>
            </p>
          </div>
        </div>

        <div className="wf-summary-box">
          <div className="wf-summary-row">
            <span>Customer</span>
            <strong>{customerName}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Delivery address</span>
            <strong>{deliveryAddressText}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Total pieces leaving warehouse</span>
            <strong>{totalPiecesLeaving.toLocaleString('en-PH')} pcs</strong>
          </div>
          <div className="wf-summary-row wf-summary-total">
            <span>Cash on Delivery to collect</span>
            <strong>
              {codTotal === null ? 'Unavailable' : formatPhpCurrency(codTotal)}
            </strong>
          </div>
        </div>

        <div className="wf-summary-box" style={{ maxHeight: 160, overflowY: 'auto' }}>
          <strong style={{ fontSize: 12.5 }}>
            Ordered items &amp; reserved batches
          </strong>
          {items.map((item) => (
            <div key={item.id} className="wf-summary-row">
              <span>
                {item.product_name} ({item.unit_name} × {item.quantity})
              </span>
              <strong>{item.total_pieces.toLocaleString('en-PH')} pcs</strong>
            </div>
          ))}
          {activeReserved.length > 0 && (
            <div style={{ paddingTop: 6, borderTop: '1px solid var(--wf-border)' }}>
              {activeReserved.map((alloc, idx) => (
                <div
                  key={`${alloc.order_item_id}-${alloc.batch_number}-${idx}`}
                  className="wf-summary-row"
                >
                  <span className="admin-mono">Batch {alloc.batch_number}</span>
                  <strong>{alloc.quantity_pieces} pcs</strong>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="wf-notice">
          <strong>In-transit inventory tracking:</strong> Dispatching reduces
          warehouse stock and reservations and places goods in transit. Dispatch
          does <strong>not</strong> record a sale or cash payment yet.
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
              checked={checkedHandover}
              disabled={submitting || uncertainRetryAvailable}
              onChange={(e) => {
                setCheckedHandover(e.target.checked)
                if (validationError) setValidationError('')
              }}
              style={{ marginTop: 2 }}
            />
            <span>
              I confirm all goods listed above have been checked, packed, and
              handed over for delivery.
            </span>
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
              Cancel
            </button>
            <button
              type="submit"
              className="wf-btn wf-btn-primary"
              disabled={
                submitting || (!uncertainRetryAvailable && !checkedHandover)
              }
              aria-busy={submitting}
            >
              {submitting
                ? 'Dispatching...'
                : uncertainRetryAvailable
                  ? 'Retry same request'
                  : 'Confirm Dispatch'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default DispatchDeliveryDialog
