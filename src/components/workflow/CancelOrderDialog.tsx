import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  MAX_CANCELLATION_REASON_LENGTH,
  validateCancellationReason,
} from '../../utils/orderWorkflowModel.ts'
import './OrderWorkflowDialogs.css'

export function CancelOrderDialog({
  open,
  orderNumber,
  audience,
  submitting,
  uncertainRetryAvailable,
  errorMessage,
  onClearError,
  onSubmitReason,
  onRetrySameRequest,
  onRefreshStatus,
  onClose,
}: {
  open: boolean
  orderNumber: string
  audience: 'admin' | 'customer'
  submitting: boolean
  uncertainRetryAvailable: boolean
  errorMessage: string
  onClearError: () => void
  onSubmitReason: (reason: string) => void
  onRetrySameRequest: () => void
  onRefreshStatus: () => void
  onClose: () => void
}) {
  const [reasonInput, setReasonInput] = useState('')
  const [validationError, setValidationError] = useState('')

  if (!open) return null

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainRetryAvailable) {
      onRetrySameRequest()
      return
    }

    const check = validateCancellationReason(reasonInput)
    if (!check.ok) {
      setValidationError(check.message)
      return
    }

    setValidationError('')
    onSubmitReason(check.reason)
  }

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-cancel-title"
    >
      <div className="wf-dialog">
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-cancel-title">Cancel Order {orderNumber}</h2>
            <p>
              {audience === 'customer'
                ? 'You can cancel this order while it is still pending confirmation.'
                : 'Cancel this order and release reserved stock batches back to available inventory.'}
            </p>
          </div>
        </div>

        <div className="wf-notice">
          <strong>Irreversible cancellation:</strong> Cancelling this order
          immediately releases reserved stock and cannot be automatically
          restored afterwards.
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <label className="wf-field">
            <span>Cancellation reason (required)</span>
            <textarea
              rows={3}
              maxLength={MAX_CANCELLATION_REASON_LENGTH}
              placeholder="Explain why this order is being cancelled..."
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
              characters (single-line reason without control characters)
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
              Keep order
            </button>
            <button
              type="submit"
              className="wf-btn wf-btn-danger"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting
                ? 'Cancelling...'
                : uncertainRetryAvailable
                  ? 'Retry same request'
                  : 'Confirm Cancel Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default CancelOrderDialog
