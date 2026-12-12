import { useState } from 'react'
import type { FormEvent } from 'react'
import { formatPhpCurrency } from '../../utils/adminModel.ts'
import {
  QUOTE_VALIDITY_HOURS,
  validateDeliveryFeeInput,
} from '../../utils/orderWorkflowModel.ts'
import './OrderWorkflowDialogs.css'

export function DeliveryQuoteModal({
  open,
  isRevision,
  orderNumber,
  customerName,
  deliveryAddressText,
  subtotal,
  initialFee,
  submitting,
  uncertainRetryAvailable,
  errorMessage,
  onClearError,
  onSubmitFee,
  onRetrySameRequest,
  onRefreshStatus,
  onClose,
}: {
  open: boolean
  isRevision: boolean
  orderNumber: string
  customerName: string
  deliveryAddressText: string
  subtotal: number
  initialFee?: number | null
  submitting: boolean
  uncertainRetryAvailable: boolean
  errorMessage: string
  onClearError: () => void
  onSubmitFee: (fee: number) => void
  onRetrySameRequest: () => void
  onRefreshStatus: () => void
  onClose: () => void
}) {
  const [feeInput, setFeeInput] = useState(() =>
    initialFee !== null && initialFee !== undefined ? String(initialFee) : ''
  )
  const [validationError, setValidationError] = useState('')

  if (!open) return null

  const liveCheck = validateDeliveryFeeInput(feeInput, subtotal)
  const proposedTotal = liveCheck.ok ? liveCheck.proposedTotal : null

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainRetryAvailable) {
      onRetrySameRequest()
      return
    }

    const check = validateDeliveryFeeInput(feeInput, subtotal)
    if (!check.ok) {
      setValidationError(check.message)
      return
    }

    setValidationError('')
    onSubmitFee(check.fee)
  }

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-quote-title"
    >
      <div className="wf-dialog">
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-quote-title">
              {isRevision
                ? 'Revise Delivery Quotation'
                : 'Set Delivery Fee & Send Quotation'}
            </h2>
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
            <span>Original delivery address</span>
            <strong>{deliveryAddressText}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Merchandise subtotal</span>
            <strong>{formatPhpCurrency(subtotal)}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Current final total</span>
            <strong>To be confirmed</strong>
          </div>
          <div className="wf-summary-row wf-summary-total">
            <span>Proposed quoted total (Subtotal + fee)</span>
            <strong>
              {proposedTotal === null
                ? 'Enter a valid fee'
                : formatPhpCurrency(proposedTotal)}
            </strong>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <label className="wf-field">
            <span>Delivery fee (PHP)</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 150.00 (enter 0 for free delivery)"
              value={feeInput}
              disabled={submitting || uncertainRetryAvailable}
              onChange={(e) => {
                setFeeInput(e.target.value)
                if (validationError) setValidationError('')
                if (errorMessage) onClearError()
              }}
            />
            <small>
              Enter a non-negative amount with up to two decimal places. Entering
              0 sets free delivery (₱0.00).
            </small>
          </label>

          <div className="wf-notice">
            <strong>{QUOTE_VALIDITY_HOURS}-hour quotation window:</strong>{' '}
            Sending a quotation does not confirm this order or overwrite its
            final total until the customer explicitly accepts the quoted amount.
            {isRevision &&
              ' Revising replaces the previous quotation so old quotes can no longer be accepted.'}
          </div>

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
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting
                ? 'Submitting...'
                : uncertainRetryAvailable
                  ? 'Retry same request'
                  : isRevision
                    ? 'Revise Quotation'
                    : 'Send Quotation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default DeliveryQuoteModal
