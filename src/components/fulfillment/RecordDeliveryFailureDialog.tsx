import { useState } from 'react'
import type { FormEvent } from 'react'
import { MAX_CANCELLATION_REASON_LENGTH } from '../../utils/orderWorkflowModel.ts'
import { validateFulfillmentReason } from '../../utils/orderFulfillmentModel.ts'
import '../workflow/OrderWorkflowDialogs.css'

export function RecordDeliveryFailureDialog({
  open,
  orderNumber,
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

    const check = validateFulfillmentReason(
      reasonInput,
      'delivery failure reason'
    )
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
      aria-labelledby="wf-fail-delivery-title"
    >
      <div className="wf-dialog">
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-fail-delivery-title">Record Failed Delivery Attempt</h2>
            <p>
              Order <strong className="admin-mono">{orderNumber}</strong>
            </p>
          </div>
        </div>

        <div className="wf-notice">
          Recording a failed delivery keeps the database order status as{' '}
          <strong>Out for delivery</strong> while marking fulfillment as{' '}
          <strong>Delivery Attempt Failed</strong>. Dispatched goods remain in
          transit until either a retry succeeds or all goods physically return
          intact.
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <label className="wf-field">
            <span>Delivery failure reason (required)</span>
            <textarea
              rows={3}
              maxLength={MAX_CANCELLATION_REASON_LENGTH}
              placeholder="e.g. Store closed on arrival, customer requested next-day retry..."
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
              Cancel
            </button>
            <button
              type="submit"
              className="wf-btn wf-btn-danger"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting
                ? 'Recording...'
                : uncertainRetryAvailable
                  ? 'Retry same request'
                  : 'Record Failed Attempt'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default RecordDeliveryFailureDialog
