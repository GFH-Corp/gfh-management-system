import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  formatAdminPaymentMethod,
  formatFulfillmentLabel,
  formatPhpCurrency,
} from '../../utils/adminModel.ts'
import { evaluateCashTendered } from '../../utils/orderFulfillmentModel.ts'
import '../workflow/OrderWorkflowDialogs.css'

export function CashPaymentDialog({
  open,
  mode,
  orderNumber,
  customerName,
  fulfillmentMethod,
  paymentMethod,
  subtotal,
  deliveryFee,
  totalPayable,
  submitting,
  uncertainRetryAvailable,
  errorMessage,
  onClearError,
  onConfirmPayment,
  onRetrySameRequest,
  onRefreshStatus,
  onClose,
}: {
  open: boolean
  mode: 'complete_pickup' | 'complete_delivery'
  orderNumber: string
  customerName: string
  fulfillmentMethod: string
  paymentMethod: string
  subtotal: number
  deliveryFee: number
  totalPayable: number | null
  submitting: boolean
  uncertainRetryAvailable: boolean
  errorMessage: string
  onClearError: () => void
  onConfirmPayment: (exactCashReceived: number) => void
  onRetrySameRequest: () => void
  onRefreshStatus: () => void
  onClose: () => void
}) {
  const [cashTendered, setCashTendered] = useState('')
  const [confirmReceived, setConfirmReceived] = useState(false)
  const [confirmChange, setConfirmChange] = useState(false)
  const [confirmGoods, setConfirmGoods] = useState(false)
  const [validationError, setValidationError] = useState('')

  if (!open) return null

  const cashEval = evaluateCashTendered(cashTendered, totalPayable)
  const allChecked = confirmReceived && confirmChange && confirmGoods

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainRetryAvailable) {
      onRetrySameRequest()
      return
    }

    if (!cashEval.ok) {
      setValidationError(cashEval.message)
      return
    }
    if (cashEval.insufficient) {
      setValidationError(
        `Cash tendered is short by ${formatPhpCurrency(cashEval.remainingBalance)}. Full cash payment is required.`
      )
      return
    }
    if (!allChecked) {
      setValidationError(
        'Please confirm all verification checkboxes before completing this order.'
      )
      return
    }

    setValidationError('')
    onConfirmPayment(cashEval.exactCashReceived)
  }

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-cash-title"
    >
      <div className="wf-dialog">
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-cash-title">
              {mode === 'complete_pickup'
                ? 'Record Cash on Pickup & Complete Order'
                : 'Confirm Delivery & Record Cash Payment'}
            </h2>
            <p>
              Order <strong className="admin-mono">{orderNumber}</strong> ·
              Atomic fulfillment completion, payment, and online sale recording
            </p>
          </div>
        </div>

        <div className="wf-summary-box">
          <div className="wf-summary-row">
            <span>Customer</span>
            <strong>{customerName}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Fulfillment method</span>
            <strong>{formatFulfillmentLabel(fulfillmentMethod)}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Payment method</span>
            <strong>{formatAdminPaymentMethod(paymentMethod)}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Merchandise subtotal</span>
            <strong>{formatPhpCurrency(subtotal)}</strong>
          </div>
          <div className="wf-summary-row">
            <span>Delivery fee</span>
            <strong>{formatPhpCurrency(deliveryFee)}</strong>
          </div>
          <div className="wf-summary-row wf-summary-total">
            <span>Exact total payable</span>
            <strong>
              {totalPayable === null
                ? 'Unavailable'
                : formatPhpCurrency(totalPayable)}
            </strong>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <label className="wf-field">
            <span>Cash tendered (PHP)</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder={
                totalPayable !== null ? totalPayable.toFixed(2) : '0.00'
              }
              value={cashTendered}
              disabled={submitting || uncertainRetryAvailable}
              onChange={(e) => {
                setCashTendered(e.target.value)
                if (validationError) setValidationError('')
                if (errorMessage) onClearError()
              }}
            />
            <small>
              Recorded payment equals the exact payable total after change
              (over-tendered cash change is not additional revenue).
            </small>
          </label>

          {cashEval.ok && (
            <div className="wf-summary-box">
              {cashEval.insufficient ? (
                <div className="wf-summary-row">
                  <span style={{ color: 'var(--wf-danger)' }}>
                    Remaining balance short
                  </span>
                  <strong style={{ color: 'var(--wf-danger)' }}>
                    {formatPhpCurrency(cashEval.remainingBalance)}
                  </strong>
                </div>
              ) : (
                <>
                  <div className="wf-summary-row">
                    <span>Change to return to customer</span>
                    <strong>{formatPhpCurrency(cashEval.change)}</strong>
                  </div>
                  <div className="wf-summary-row">
                    <span>Exact payment retained</span>
                    <strong>
                      {formatPhpCurrency(cashEval.exactCashReceived)}
                    </strong>
                  </div>
                </>
              )}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: 13,
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={confirmReceived}
                disabled={submitting || uncertainRetryAvailable}
                onChange={(e) => {
                  setConfirmReceived(e.target.checked)
                  if (validationError) setValidationError('')
                }}
                style={{ marginTop: 2 }}
              />
              <span>
                I confirm full cash payment has been physically received.
              </span>
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={confirmChange}
                disabled={submitting || uncertainRetryAvailable}
                onChange={(e) => {
                  setConfirmChange(e.target.checked)
                  if (validationError) setValidationError('')
                }}
                style={{ marginTop: 2 }}
              />
              <span>
                I confirm exact change has been given back when applicable.
              </span>
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={confirmGoods}
                disabled={submitting || uncertainRetryAvailable}
                onChange={(e) => {
                  setConfirmGoods(e.target.checked)
                  if (validationError) setValidationError('')
                }}
                style={{ marginTop: 2 }}
              />
              <span>
                {mode === 'complete_pickup'
                  ? 'I confirm complete wholesale goods have been collected by the customer.'
                  : 'I confirm complete wholesale goods were successfully delivered to the customer.'}
              </span>
            </label>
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
              disabled={
                submitting ||
                (!uncertainRetryAvailable &&
                  (!cashEval.ok || cashEval.insufficient || !allChecked))
              }
              aria-busy={submitting}
            >
              {submitting
                ? 'Completing...'
                : uncertainRetryAvailable
                  ? 'Retry same request'
                  : mode === 'complete_pickup'
                    ? 'Complete Pickup & Record Payment'
                    : 'Confirm Delivery & Record Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default CashPaymentDialog
