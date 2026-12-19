import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { useCheckout } from '../context/CheckoutContext'
import { formatPhpPrice } from '../services/catalogService'
import { getCustomerOrder } from '../services/orderService.ts'
import { formatOrderTotalForStatus } from '../utils/adminModel.ts'
import { isValidCustomerUuid, UNSUPPORTED_BROWSER_STORAGE_MESSAGE } from '../utils/cartStorage.ts'
import {
  formatDeliveryAddressSnapshot,
  formatOrderItemTitle,
  formatOrderStatus,
  formatPaymentMethod,
} from '../utils/orderModel.ts'
import type { CustomerOrder } from '../utils/orderModel.ts'
import './OrderConfirmation.css'

function OrderConfirmation() {
  const [searchParams] = useSearchParams()
  const requestedOrderId = (searchParams.get('order') ?? '').trim().toLowerCase()

  const { customer, lastPlacedOrder } = useCheckout()
  const { pendingAttempt, storageSyncSupported, retryPendingCartCleanup } =
    useCart()

  const cachedOrder =
    customer &&
    lastPlacedOrder &&
    lastPlacedOrder.customerId === customer.id.trim().toLowerCase() &&
    (!requestedOrderId || lastPlacedOrder.id === requestedOrderId)
      ? lastPlacedOrder
      : null

  const [fetchedOrder, setFetchedOrder] = useState<CustomerOrder | null>(null)
  const [loadedOrderKey, setLoadedOrderKey] = useState<string | null>(null)
  const [fetchError, setFetchError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [retrySeq, setRetrySeq] = useState(0)
  const [cleanupRetrying, setCleanupRetrying] = useState(false)
  const [cleanupMessage, setCleanupMessage] = useState('')

  const customerId = customer?.id ?? null
  const fetchKey =
    customerId && isValidCustomerUuid(requestedOrderId)
      ? `${customerId.trim().toLowerCase()}:${requestedOrderId}:${retrySeq}`
      : null

  useEffect(() => {
    if (!customerId || !fetchKey || !isValidCustomerUuid(requestedOrderId)) {
      return
    }

    let active = true

    getCustomerOrder(requestedOrderId, customerId).then((res) => {
      if (!active) return
      if (res.ok) {
        setFetchedOrder(res.order)
        setFetchError('')
        setNotFound(false)
      } else {
        setFetchedOrder(null)
        setNotFound(res.notFound)
        setFetchError(res.message)
      }
      setLoadedOrderKey(fetchKey)
    })

    return () => {
      active = false
    }
  }, [customerId, fetchKey, requestedOrderId])

  if (!customer) {
    return <Navigate to="/login" replace />
  }

  if (!requestedOrderId && cachedOrder) {
    return (
      <Navigate
        to={`/order-confirmation?order=${encodeURIComponent(cachedOrder.id)}`}
        replace
      />
    )
  }

  const activeOrder =
    fetchedOrder &&
    fetchedOrder.customerId === customer.id.trim().toLowerCase() &&
    fetchedOrder.id === requestedOrderId
      ? fetchedOrder
      : cachedOrder

  const loading =
    Boolean(fetchKey) && loadedOrderKey !== fetchKey && !activeOrder

  const invalidRequest =
    !requestedOrderId || !isValidCustomerUuid(requestedOrderId)

  const showCleanupBanner =
    activeOrder !== null &&
    ((pendingAttempt?.state === 'cleanup_pending' &&
      pendingAttempt.savedOrderId === activeOrder.id) ||
      (!storageSyncSupported && pendingAttempt !== null))

  async function handleRetryCleanup() {
    if (cleanupRetrying) return
    setCleanupRetrying(true)
    setCleanupMessage('')
    const res = await retryPendingCartCleanup()
    setCleanupRetrying(false)
    if (res.ok) {
      setCleanupMessage('Your cart was updated cleanly.')
    } else if (res.message) {
      setCleanupMessage(res.message)
    }
  }

  return (
    <div className="confirmation-page">
      {/* HEADER */}
      <header className="confirmation-header">
        <Link to="/products" className="confirmation-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <Link to="/products" className="confirmation-back-shop">
          Back to shop
        </Link>
      </header>

      <main className="confirmation-main">
        {loading ? (
          <div className="confirmation-card" role="status" aria-live="polite">
            <div className="confirmation-heading">
              <h1>Loading order confirmation...</h1>
              <p>Fetching your saved order details from GFH Corp.</p>
            </div>
          </div>
        ) : invalidRequest || (!activeOrder && notFound) ? (
          <div className="confirmation-card" role="alert">
            <div className="confirmation-heading">
              <h1>Order not available</h1>
              <p>
                {fetchError ||
                  'We could not find that order under your account.'}
              </p>
            </div>

            <Link to="/account?tab=orders" className="confirmation-continue">
              View order history
            </Link>
            <Link to="/products" className="confirmation-cart-link">
              Back to products
            </Link>
          </div>
        ) : !activeOrder ? (
          <div className="confirmation-card" role="alert">
            <div className="confirmation-heading">
              <h1>Unable to load order</h1>
              <p>
                {fetchError ||
                  'We could not load your order confirmation right now.'}
              </p>
            </div>

            <button
              type="button"
              className="confirmation-continue"
              style={{ border: 'none', cursor: 'pointer' }}
              onClick={() => setRetrySeq((n) => n + 1)}
            >
              Retry loading order
            </button>
            <Link to="/account?tab=orders" className="confirmation-cart-link">
              View order history
            </Link>
          </div>
        ) : (
          <div className="confirmation-card">
            {/* SUCCESS ICON */}
            <div className="confirmation-success-icon">
              <svg
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="m8 12 3 3 5-6" />
              </svg>
            </div>

            <div className="confirmation-heading">
              <h1>Order submitted!</h1>
              <p>
                Thank you for ordering with GFH Corp. Your order has been saved
                and is awaiting confirmation.
              </p>
            </div>

            {showCleanupBanner && (
              <div className="confirmation-notice" role="status">
                {storageSyncSupported ? (
                  <>
                    <strong>Cart update pending:</strong> Your order is saved,
                    and your purchased items are waiting to be removed from your
                    cart.{' '}
                    <button
                      type="button"
                      onClick={() => void handleRetryCleanup()}
                      disabled={cleanupRetrying}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: '#173b56',
                        fontWeight: 600,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                      }}
                    >
                      {cleanupRetrying ? 'Retrying...' : 'Retry cart cleanup'}
                    </button>
                  </>
                ) : (
                  <>
                    <strong>Order saved.</strong>{' '}
                    {UNSUPPORTED_BROWSER_STORAGE_MESSAGE}
                  </>
                )}
              </div>
            )}

            {cleanupMessage && (
              <div className="confirmation-notice" role="status">
                {cleanupMessage}
              </div>
            )}

            {/* ORDER REFERENCE */}
            <div className="confirmation-reference">
              <span>Order reference number</span>
              <strong>{activeOrder.orderNumber}</strong>
              <small>
                {new Date(activeOrder.createdAt).toLocaleString('en-PH', {
                  timeZone: 'Asia/Manila',
                })}
              </small>
            </div>

            <div className="confirmation-status">
              {formatOrderStatus(activeOrder.status)}
            </div>

            {/* CUSTOMER INFORMATION */}
            <section className="confirmation-section">
              <h2>Customer information</h2>

              <div className="confirmation-detail">
                <span>Customer name</span>
                <strong>{activeOrder.customerName}</strong>
              </div>

              <div className="confirmation-detail">
                <span>Email address</span>
                <strong>{activeOrder.email}</strong>
              </div>

              <div className="confirmation-detail">
                <span>Contact number</span>
                <strong>{activeOrder.phone}</strong>
              </div>
            </section>

            {/* FULFILLMENT INFORMATION */}
            <section className="confirmation-section">
              <h2>Fulfillment information</h2>

              <div className="confirmation-detail">
                <span>Fulfillment method</span>
                <strong>
                  {activeOrder.fulfillmentMethod === 'pickup'
                    ? 'Store Pickup'
                    : 'Delivery'}
                </strong>
              </div>

              <div className="confirmation-detail">
                <span>
                  {activeOrder.fulfillmentMethod === 'pickup'
                    ? 'Pickup location'
                    : 'Delivery address'}
                </span>
                <strong>
                  {activeOrder.fulfillmentMethod === 'pickup'
                    ? 'GFH Corp Store'
                    : formatDeliveryAddressSnapshot(
                        activeOrder.deliveryAddressSnapshot,
                        activeOrder.deliveryAddress
                      )}
                </strong>
              </div>

              {activeOrder.fulfillmentMethod === 'delivery' &&
                activeOrder.deliveryAddressSnapshot && (
                  <div className="confirmation-detail">
                    <span>Recipient</span>
                    <strong>
                      {activeOrder.deliveryAddressSnapshot.recipient_name} ·{' '}
                      {activeOrder.deliveryAddressSnapshot.phone}
                    </strong>
                  </div>
                )}

              <div className="confirmation-detail">
                <span>Payment due</span>
                <strong>{formatPaymentMethod(activeOrder.paymentMethod)}</strong>
              </div>

              {activeOrder.notes && (
                <div className="confirmation-detail">
                  <span>Order notes</span>
                  <strong>{activeOrder.notes}</strong>
                </div>
              )}
            </section>

            {/* ORDER SUMMARY */}
            <section className="confirmation-section">
              <h2>Order summary</h2>

              {activeOrder.items.map((item) => (
                <div className="confirmation-order-item" key={item.id}>
                  <div>
                    <strong>{formatOrderItemTitle(item)}</strong>
                    <span>
                      {item.quantity} × {item.unitName} · {item.piecesPerUnit} pcs per {item.unitName} ({item.totalPieces} pcs total)
                    </span>
                  </div>
                  <b>{formatPhpPrice(item.lineTotal)}</b>
                </div>
              ))}

              <div className="confirmation-detail">
                <span>Subtotal</span>
                <strong>{formatPhpPrice(activeOrder.subtotal)}</strong>
              </div>

              <div className="confirmation-detail">
                <span>Delivery fee</span>
                <strong>
                  {formatOrderTotalForStatus(
                    activeOrder.deliveryFee,
                    activeOrder.status
                  )}
                </strong>
              </div>

              <div className="confirmation-total">
                <span>
                  {activeOrder.total === null ? 'Total' : 'Total amount'}
                </span>
                <strong>
                  {formatOrderTotalForStatus(
                    activeOrder.total,
                    activeOrder.status
                  )}
                </strong>
              </div>
            </section>

            {/* ORDER NOTICE */}
            <div className="confirmation-notice">
              {activeOrder.fulfillmentMethod === 'pickup' ? (
                'Unpaid order summary. Once confirmed, you can track preparation and pickup readiness in My Account → Orders & tracking.'
              ) : activeOrder.deliveryFee !== null ? (
                'Delivery fee included. Pay the total in cash on delivery. Track your order in My Account.'
              ) : (
                <>
                  Unpaid order summary. Once the administrator sends a delivery
                  fee quotation (valid for 48 hours), you can review and approve
                  it in{' '}
                  <Link to="/account?tab=orders">
                    My Account → Orders &amp; tracking
                  </Link>
                  .
                </>
              )}
            </div>

            {/* ACTION BUTTONS */}
            <Link to="/account?tab=orders" className="confirmation-continue">
              View order history
            </Link>

            <Link to="/products" className="confirmation-cart-link">
              Continue shopping
            </Link>

            <Link to="/cart" className="confirmation-cart-link">
              View shopping cart
            </Link>
          </div>
        )}
      </main>

      {/* FOOTER */}
      <footer className="confirmation-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>
    </div>
  )
}

export default OrderConfirmation
