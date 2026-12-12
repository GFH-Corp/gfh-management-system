import { formatManilaDateTime } from '../../utils/businessDates.ts'
import { formatDeliveryStateLabel } from '../../utils/orderFulfillmentModel.ts'
import type { OrderFulfillmentState } from '../../utils/orderFulfillmentModel.ts'
import '../workflow/OrderWorkflowDialogs.css'

export function FulfillmentStatusBanner({
  fulfillment,
  audience,
}: {
  fulfillment: OrderFulfillmentState
  audience: 'admin' | 'customer'
}) {
  const showDeliveryCard =
    fulfillment.fulfillment_method === 'delivery' &&
    fulfillment.delivery_state !== 'not_applicable' &&
    fulfillment.delivery_state !== 'not_dispatched'

  if (
    !fulfillment.inventory_review_required &&
    !fulfillment.transit_expired &&
    !showDeliveryCard
  ) {
    return null
  }

  return (
    <div className="wf-status-stack">
      {fulfillment.inventory_review_required && (
        <div className="wf-banner danger" role="alert">
          <strong>Inventory Review Required</strong>
          <span>
            {audience === 'admin'
              ? 'Dispatched or reserved inventory requires administrative reconciliation. Automated fulfillment transitions are blocked.'
              : 'This order is currently undergoing an inventory verification check.'}
          </span>
        </div>
      )}

      {fulfillment.transit_expired && (
        <div className="wf-banner danger" role="alert">
          <strong>In-Transit Stock Expired</strong>
          <span>
            {audience === 'admin'
              ? 'One or more batches in transit have passed expiration. Delivery completion and retry are blocked; record delivery failure or receive verified physical return as permitted.'
              : 'One or more items in transit have expired and require review before delivery can continue.'}
          </span>
        </div>
      )}

      {showDeliveryCard && (
        <div
          className={`wf-banner ${
            fulfillment.delivery_state === 'attempt_failed' ||
            fulfillment.delivery_state === 'review_required'
              ? 'danger'
              : fulfillment.delivery_state === 'delivered'
                ? 'success'
                : 'info'
          }`}
          role="status"
        >
          <div className="wf-banner-head">
            <strong>
              Delivery status:{' '}
              {formatDeliveryStateLabel(fulfillment.delivery_state)}
            </strong>
            {fulfillment.in_transit_pieces > 0 && (
              <span>
                {fulfillment.in_transit_pieces.toLocaleString('en-PH')} pcs in
                transit
              </span>
            )}
          </div>

          <div className="wf-banner-grid">
            {fulfillment.dispatched_at && (
              <div className="wf-banner-kv">
                <span>Dispatched (Manila)</span>
                <strong>
                  {formatManilaDateTime(fulfillment.dispatched_at)}
                </strong>
              </div>
            )}
            {fulfillment.returned_at && (
              <div className="wf-banner-kv">
                <span>Returned intact (Manila)</span>
                <strong>
                  {formatManilaDateTime(fulfillment.returned_at)}
                </strong>
              </div>
            )}
            {fulfillment.last_delivery_failure && (
              <div className="wf-banner-kv">
                <span>Last delivery attempt failed</span>
                <strong>
                  {formatManilaDateTime(fulfillment.last_delivery_failure.at)}
                  {fulfillment.last_delivery_failure.reason
                    ? ` — ${fulfillment.last_delivery_failure.reason}`
                    : ''}
                </strong>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default FulfillmentStatusBanner
