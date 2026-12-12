import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AdminReportsServiceError,
  fetchAdminCustomerDetail,
} from '../services/adminReportsService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  formatFulfillmentLabel,
  formatOrderTotalForStatus,
  formatPhpCurrency,
} from '../utils/adminModel.ts'
import { formatCustomerStatusBadge } from '../utils/adminReportsModel.ts'
import type { AdminCustomerDetailResponse } from '../utils/adminReportsModel.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { OrderStatusBadge } from './components/OrderStatusBadge.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './styles/adminReports.css'

const PAGE_LIMIT = 25

function AdminCustomerDetail() {
  const { customerId } = useParams<{ customerId: string }>()
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [offset, setOffset] = useState(0)
  const [detail, setDetail] = useState<AdminCustomerDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const reqSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadDetail = useCallback(async () => {
    if (!customerId) {
      setError('Customer identifier is missing.')
      setLoading(false)
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++reqSeqRef.current
    setLoading(true)
    setError('')

    try {
      const res = await fetchAdminCustomerDetail({
        customerId,
        limit: PAGE_LIMIT,
        offset,
      })
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setDetail(res)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      if (
        err instanceof AdminReportsServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setDetail(null)
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load customer account details.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        setLoading(false)
      }
    }
  }, [admin.id, customerId, offset, onAuthErrorRecheck])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadDetail()
    })
    return () => {
      active = false
    }
  }, [loadDetail])

  if (loading) {
    return (
      <div className="admin-card">
        <div className="admin-state-box" role="status">
          <strong>Loading customer profile...</strong>
          <span>Retrieving account summary and online order history.</span>
        </div>
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="adm67-page">
        <div className="admin-error-box" role="alert">
          <span>{error || 'Customer not found.'}</span>
          <div className="adm67-actions-bar">
            <Link to="/admin/customers" className="admin-btn">
              Back to Customers
            </Link>
            <button
              type="button"
              className="admin-btn primary"
              onClick={() => void loadDetail()}
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  const { customer, orders, total_count } = detail
  const fullName =
    `${customer.first_name} ${customer.last_name}`.trim() || customer.email
  const badge = formatCustomerStatusBadge(customer.status)
  const hasPrev = offset > 0
  const hasNext = offset + orders.length < total_count

  return (
    <div className="adm67-page">
      <section className="admin-welcome-banner">
        <div className="admin-welcome-copy">
          <h1>{fullName}</h1>
          <p>
            Registered online wholesale customer · Joined{' '}
            {formatManilaDateTime(customer.created_at)}
          </p>
        </div>
        <div className="adm67-actions-bar">
          <Link to="/admin/customers" className="admin-btn">
            Back to Customers
          </Link>
        </div>
      </section>

      <div className="adm67-kpi-grid">
        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Account Status</span>
          <span className="adm67-kpi-value">
            <AdminStatusPill label={badge.label} tone={badge.tone} />
          </span>
          <span className="adm67-kpi-sub">{customer.email}</span>
        </div>

        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Total Orders</span>
          <span className="adm67-kpi-value">
            {customer.order_count.toLocaleString('en-PH')}
          </span>
          <span className="adm67-kpi-sub">
            {customer.completed_order_count} completed ·{' '}
            {customer.cancelled_order_count} cancelled
          </span>
        </div>

        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Lifetime Merchandise</span>
          <span className="adm67-kpi-value">
            {formatPhpCurrency(customer.lifetime_merchandise)}
          </span>
          <span className="adm67-kpi-sub">
            {customer.last_order_at
              ? `Last order: ${formatManilaDateTime(customer.last_order_at)}`
              : 'No orders placed yet'}
          </span>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-card-header">
          <h2 className="admin-card-title">Account Summary</h2>
        </div>
        <dl className="adm67-kv-list">
          <dt>Full Name</dt>
          <dd>{fullName}</dd>
          <dt>Email Address</dt>
          <dd>{customer.email}</dd>
          <dt>Phone</dt>
          <dd>{customer.phone || 'Not provided'}</dd>
          <dt>Profile Status</dt>
          <dd>{customer.profile_complete ? 'Complete' : 'Incomplete'}</dd>
          <dt>Address Privacy</dt>
          <dd>
            Customer delivery addresses are not exposed in this directory and
            appear only within individual delivery orders.
          </dd>
        </dl>
      </div>

      <div className="admin-card">
        <div className="admin-card-header">
          <div>
            <h2 className="admin-card-title">Online Order History</h2>
            <p className="admin-card-subtitle">
              Showing {orders.length} of {total_count} online order(s).
            </p>
          </div>
        </div>
        {orders.length === 0 ? (
          <p className="adm67-subtext">
            This customer has not placed any online orders yet.
          </p>
        ) : (
          <>
            <div className="adm64-table-scroll">
              <table className="adm64-table">
                <thead>
                  <tr>
                    <th>Order Reference</th>
                    <th>Status</th>
                    <th>Fulfillment</th>
                    <th>Payment Method</th>
                    <th>Merchandise</th>
                    <th>Order Total</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <Link
                          to={`/admin/orders/${order.id}`}
                          className="adm67-link adm67-mono"
                        >
                          {order.order_number}
                        </Link>
                        <span className="adm67-subtext">
                          {formatManilaDateTime(order.created_at)}
                        </span>
                      </td>
                      <td>
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td>{formatFulfillmentLabel(order.fulfillment_method)}</td>
                      <td>{order.payment_method.replace(/_/g, ' ')}</td>
                      <td>
                        <strong>{formatPhpCurrency(order.subtotal)}</strong>
                        {order.delivery_fee !== null &&
                          order.delivery_fee > 0 && (
                            <span className="adm67-subtext">
                              + {formatPhpCurrency(order.delivery_fee)} fee
                            </span>
                          )}
                      </td>
                      <td>
                        {formatOrderTotalForStatus(order.total, order.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(hasPrev || hasNext) && (
              <div className="adm64-pagination">
                <button
                  type="button"
                  className="admin-btn"
                  disabled={!hasPrev}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}
                >
                  Previous
                </button>
                <span>
                  Page {Math.floor(offset / PAGE_LIMIT) + 1} of{' '}
                  {Math.max(1, Math.ceil(total_count / PAGE_LIMIT))}
                </span>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={!hasNext}
                  onClick={() => setOffset(offset + PAGE_LIMIT)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default AdminCustomerDetail
