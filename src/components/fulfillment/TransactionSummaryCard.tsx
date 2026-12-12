import {
  formatAdminPaymentMethod,
  formatPhpCurrency,
} from '../../utils/adminModel.ts'
import { formatManilaDateTime } from '../../utils/businessDates.ts'
import { derivePaymentSummaryDisplay } from '../../utils/orderFulfillmentModel.ts'
import type { OrderFulfillmentState } from '../../utils/orderFulfillmentModel.ts'
import '../workflow/OrderWorkflowDialogs.css'

export function TransactionSummaryCard({
  orderNumber,
  fulfillment,
  audience,
}: {
  orderNumber: string
  fulfillment: OrderFulfillmentState
  audience: 'admin' | 'customer'
}) {
  const paymentSummary = derivePaymentSummaryDisplay(
    fulfillment,
    fulfillment.status
  )
  const confirmed = paymentSummary.confirmedPayment
  const sale = fulfillment.sale

  if (!sale && !confirmed && !fulfillment.payment_review_required) {
    return null
  }

  return (
    <div
      className={`wf-banner ${
        paymentSummary.tone === 'success'
          ? 'success'
          : paymentSummary.tone === 'warning'
            ? 'warning'
            : 'info'
      }`}
      style={{ gap: 12 }}
    >
      <div className="wf-banner-head">
        <div>
          <strong>Transaction Summary · {paymentSummary.label}</strong>
          <div style={{ fontSize: 12, marginTop: 2 }}>
            For reference only — not an official tax invoice.
          </div>
        </div>

        <button
          type="button"
          className="wf-btn"
          onClick={() => window.print()}
        >
          Print transaction summary
        </button>
      </div>

      <div className="wf-banner-grid">
        <div className="wf-banner-kv">
          <span>Order reference</span>
          <strong className="admin-mono">{orderNumber}</strong>
        </div>

        {sale && (
          <>
            <div className="wf-banner-kv">
              <span>Sale reference</span>
              <strong className="admin-mono">{sale.sale_number}</strong>
            </div>
            <div className="wf-banner-kv">
              <span>Sales channel</span>
              <strong>
                {sale.sales_channel === 'online'
                  ? 'Online'
                  : sale.sales_channel}
              </strong>
            </div>
          </>
        )}

        {confirmed && (
          <>
            <div className="wf-banner-kv">
              <span>Payment reference</span>
              <strong className="admin-mono">
                {confirmed.reference_number || confirmed.id}
              </strong>
            </div>
            <div className="wf-banner-kv">
              <span>Payment method</span>
              <strong>
                {formatAdminPaymentMethod(confirmed.payment_method)}
              </strong>
            </div>
            <div className="wf-banner-kv">
              <span>Confirmed payment time (Manila)</span>
              <strong>
                {formatManilaDateTime(
                  confirmed.confirmed_at ?? confirmed.created_at
                )}
              </strong>
            </div>
          </>
        )}

        <div className="wf-banner-kv">
          <span>Merchandise subtotal</span>
          <strong>
            {formatPhpCurrency(sale?.subtotal ?? fulfillment.subtotal)}
          </strong>
        </div>

        <div className="wf-banner-kv">
          <span>Delivery fee</span>
          <strong>
            {formatPhpCurrency(
              sale?.delivery_fee ?? fulfillment.delivery_fee ?? 0
            )}
          </strong>
        </div>

        <div className="wf-banner-kv">
          <span>{confirmed ? 'Total paid' : 'Total recorded'}</span>
          <strong>
            {formatPhpCurrency(
              confirmed?.amount ?? sale?.total ?? fulfillment.total ?? 0
            )}
          </strong>
        </div>
      </div>

      {audience === 'customer' && confirmed && (
        <div style={{ fontSize: 12 }}>
          Payment verified and recorded by GFH Corp. Thank you for your
          wholesale order.
        </div>
      )}
    </div>
  )
}

export default TransactionSummaryCard
