import type { ReactNode } from 'react'
import { formatPhpCurrency } from '../../utils/adminModel.ts'
import { formatManilaDateTime } from '../../utils/businessDates.ts'
import { deriveQuotationBadge } from '../../utils/orderWorkflowModel.ts'
import type { OrderWorkflowState } from '../../utils/orderWorkflowModel.ts'
import './OrderWorkflowDialogs.css'

function formatFeeWithFreeNote(fee: number): string {
  return fee === 0
    ? `${formatPhpCurrency(0)} (Free delivery)`
    : formatPhpCurrency(fee)
}

export function WorkflowStatusBanner({
  workflow,
  orderNumber,
  audience,
  quoteActionSlot,
}: {
  workflow: OrderWorkflowState
  orderNumber: string
  audience: 'admin' | 'customer'
  quoteActionSlot?: ReactNode
}) {
  const quoteBadge = deriveQuotationBadge(workflow, audience)
  const normalizedStatus = workflow.status.trim().toLowerCase()

  return (
    <div className="wf-status-stack">
      {workflow.payment_review_required && (
        <div className="wf-banner danger" role="alert">
          <strong>Payment Review Required</strong>
          <span>
            Financial records for this order require review. Workflow status
            advancement is disabled until payment review is resolved.
          </span>
        </div>
      )}

      {workflow.reservation_expired && (
        <div className="wf-banner danger" role="alert">
          <strong>Reserved Stock Expired</strong>
          <span>
            One or more reserved inventory batches for this order have expired.
            Normal order advancement is blocked (batches are never
            automatically substituted), though cancellation remains available
            when permitted.
          </span>
        </div>
      )}

      {normalizedStatus === 'cancelled' && (
        <div className="wf-banner danger" role="status">
          <strong>Order Cancelled</strong>
          <span>
            {workflow.cancellation_reason
              ? `Cancellation reason: ${workflow.cancellation_reason}`
              : 'This order has been cancelled and reserved inventory has been released.'}
          </span>
        </div>
      )}

      {workflow.fulfillment_method === 'delivery' &&
        normalizedStatus !== 'cancelled' &&
        quoteBadge && (
          <div className={`wf-banner ${quoteBadge.tone}`} role="status">
            <div className="wf-banner-head">
              <div>
                <strong>{quoteBadge.label}</strong>
                {!workflow.quote && normalizedStatus === 'pending_confirmation' && (
                  <div style={{ marginTop: 4 }}>
                    {audience === 'customer'
                      ? 'Our team is preparing your delivery fee quotation. You will be able to review and accept the final total here before your order is confirmed.'
                      : 'Set a delivery fee quotation to propose the final cash-on-delivery total for customer approval.'}
                  </div>
                )}
              </div>
              <span className="admin-mono" style={{ fontSize: 12 }}>
                {orderNumber}
              </span>
            </div>

            {workflow.quote && (
              <>
                <div className="wf-banner-grid">
                  <div className="wf-banner-kv">
                    <span>Merchandise subtotal</span>
                    <strong>{formatPhpCurrency(workflow.subtotal)}</strong>
                  </div>
                  <div className="wf-banner-kv">
                    <span>Quoted delivery fee</span>
                    <strong>{formatFeeWithFreeNote(workflow.quote.fee)}</strong>
                  </div>
                  <div className="wf-banner-kv">
                    <span>
                      {workflow.quote.state === 'accepted'
                        ? 'Confirmed final total'
                        : 'Proposed total'}
                    </span>
                    <strong>{formatPhpCurrency(workflow.quote.quoted_total)}</strong>
                  </div>
                  <div className="wf-banner-kv">
                    <span>Payment method</span>
                    <strong>Cash on Delivery</strong>
                  </div>
                  <div className="wf-banner-kv">
                    <span>Quoted at (Manila)</span>
                    <strong>{formatManilaDateTime(workflow.quote.quoted_at)}</strong>
                  </div>
                  <div className="wf-banner-kv">
                    <span>
                      {workflow.quote.state === 'expired'
                        ? 'Expired at (Manila)'
                        : 'Valid until (Manila)'}
                    </span>
                    <strong>{formatManilaDateTime(workflow.quote.expires_at)}</strong>
                  </div>
                </div>

                {workflow.quote.state === 'expired' && (
                  <div>
                    {audience === 'customer'
                      ? 'This delivery quotation expired after 48 hours. Please contact the store or wait for the administrator to send a revised quotation, or cancel this order if you no longer wish to proceed.'
                      : 'This quotation expired after 48 hours and can no longer be accepted by the customer. Issue a revised quotation or cancel the order.'}
                  </div>
                )}
              </>
            )}

            {quoteActionSlot && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                {quoteActionSlot}
              </div>
            )}
          </div>
        )}
    </div>
  )
}

export default WorkflowStatusBanner
