import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminServiceError, searchAdminOrders } from '../services/adminService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  ADMIN_FULFILLMENT_OPTIONS,
  ADMIN_ORDER_STATUS_OPTIONS,
  ADMIN_PAYMENT_STATE_OPTIONS,
  formatAdminPaymentMethod,
  formatFulfillmentLabel,
  formatOrderTotalForStatus,
  formatPhpCurrency,
} from '../utils/adminModel.ts'
import type {
  AdminFulfillmentFilter,
  AdminOrderSearchResponse,
  AdminOrderStatus,
  AdminPaymentState,
} from '../utils/adminModel.ts'
import {
  formatManilaDateTime,
  getManilaToday,
  validateAnalyticsDateRange,
} from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { CopyIcon, RefreshIcon } from './components/AdminIcons.tsx'
import {
  OrderStatusBadge,
  PaymentStateBadge,
} from './components/OrderStatusBadge.tsx'

function isSupportedStatus(value: string | null): value is AdminOrderStatus {
  return (
    value !== null &&
    ADMIN_ORDER_STATUS_OPTIONS.some((opt) => opt.value === value)
  )
}

function AdminOrders() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [searchParams, setSearchParams] = useSearchParams()

  const urlSearch = searchParams.get('search') ?? ''
  const urlStatusParam = searchParams.get('status')
  const urlStatus = isSupportedStatus(urlStatusParam) ? urlStatusParam : null

  const [searchDraft, setSearchDraft] = useState(urlSearch)
  const [appliedSearch, setAppliedSearch] = useState(urlSearch)
  const [statusFilter, setStatusFilter] = useState<AdminOrderStatus | null>(
    urlStatus
  )
  const [fulfillmentFilter, setFulfillmentFilter] =
    useState<AdminFulfillmentFilter>(null)
  const [paymentFilter, setPaymentFilter] = useState<AdminPaymentState | null>(
    null
  )
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [result, setResult] = useState<AdminOrderSearchResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const searchSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  // Keep filters synced when navigating from Header Search or Dashboard links
  const prevUrlKeyRef = useRef(`${urlSearch}|${urlStatus ?? ''}`)
  useEffect(() => {
    const nextUrlKey = `${urlSearch}|${urlStatus ?? ''}`
    if (prevUrlKeyRef.current === nextUrlKey) return
    prevUrlKeyRef.current = nextUrlKey
    void Promise.resolve().then(() => {
      setSearchDraft(urlSearch)
      setAppliedSearch(urlSearch)
      setStatusFilter(urlStatus)
      setOffset(0)
    })
  }, [urlSearch, urlStatus])

  const todayManila = getManilaToday()

  let dateRangeError = ''
  if (startDate || endDate) {
    if (!startDate || !endDate) {
      dateRangeError = 'Select both start and end dates to filter by date.'
    } else {
      const check = validateAnalyticsDateRange(startDate, endDate, todayManila)
      if (!check.ok) {
        dateRangeError = check.message
      }
    }
  }

  const runSearch = useCallback(async () => {
    if (dateRangeError) {
      setResult(null)
      setLoading(false)
      return
    }

    const requestAdminId = admin.id
    const reqSeq = ++searchSeqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await searchAdminOrders({
        search: appliedSearch,
        status: statusFilter,
        fulfillment: fulfillmentFilter,
        start: startDate || null,
        end: endDate || null,
        payment: paymentFilter,
        limit,
        offset,
      })

      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          searchSeqRef.current,
          reqSeq
        )
      ) {
        return
      }

      setResult(data)
      setLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          searchSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setResult(null)
      setLoading(false)
      if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load orders right now.'
      )
    }
  }, [
    admin.id,
    appliedSearch,
    dateRangeError,
    endDate,
    fulfillmentFilter,
    limit,
    offset,
    onAuthErrorRecheck,
    paymentFilter,
    startDate,
    statusFilter,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void runSearch()
      }
    })

    const handleFocus = () => {
      void runSearch()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runSearch()
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [runSearch])

  function syncUrlParams(nextSearch: string, nextStatus: AdminOrderStatus | null) {
    const params = new URLSearchParams()
    if (nextSearch.trim()) params.set('search', nextSearch.trim())
    if (nextStatus) params.set('status', nextStatus)
    prevUrlKeyRef.current = `${nextSearch.trim()}|${nextStatus ?? ''}`
    setSearchParams(params, { replace: true })
  }

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const trimmed = searchDraft.trim()
    setAppliedSearch(trimmed)
    setOffset(0)
    syncUrlParams(trimmed, statusFilter)
  }

  function handleStatusSelect(next: AdminOrderStatus | null) {
    setStatusFilter(next)
    setOffset(0)
    syncUrlParams(appliedSearch, next)
  }

  function handleClearFilters() {
    setSearchDraft('')
    setAppliedSearch('')
    setStatusFilter(null)
    setFulfillmentFilter(null)
    setPaymentFilter(null)
    setStartDate('')
    setEndDate('')
    setOffset(0)
    syncUrlParams('', null)
  }

  async function handleCopyReference(id: string, orderNumber: string) {
    try {
      await navigator.clipboard.writeText(orderNumber)
      setCopiedId(id)
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current))
      }, 1600)
    } catch {
      // Ignore clipboard unavailability.
    }
  }

  const totalCount = result?.total_count ?? 0
  const showingFrom = result && result.orders.length > 0 ? result.offset + 1 : 0
  const showingTo = result ? result.offset + result.orders.length : 0
  const hasPrev = offset > 0
  const hasNext = result ? result.offset + result.orders.length < totalCount : false

  return (
    <div className="admin-container">
      {/* Header Summary Card */}
      <section className="admin-card">
        <div className="admin-card-header" style={{ marginBottom: 14 }}>
          <div>
            <span className="admin-badge info" style={{ marginBottom: 8 }}>
              Read-Only Phase 6.1
            </span>
            <h1 className="admin-card-title" style={{ fontSize: 22 }}>
              Order Management
            </h1>
            <p className="admin-card-subtitle">
              Search and inspect historical and active customer orders across
              store pickup and delivery. Order mutations are disabled until the
              processing backend is enabled.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="admin-btn"
              onClick={handleClearFilters}
            >
              Clear filters
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={loading}
              onClick={() => void runSearch()}
            >
              <RefreshIcon />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Status Tabs */}
        <div
          className="admin-preset-row"
          role="tablist"
          aria-label="Filter orders by status"
          style={{ marginBottom: 14 }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === null}
            className={`admin-preset-btn ${statusFilter === null ? 'active' : ''}`}
            onClick={() => handleStatusSelect(null)}
          >
            All statuses
          </button>
          {ADMIN_ORDER_STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === opt.value}
              className={`admin-preset-btn ${statusFilter === opt.value ? 'active' : ''}`}
              onClick={() => handleStatusSelect(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Search & Filter Bar */}
        <form
          onSubmit={handleSearchSubmit}
          className="admin-toolbar-controls"
          style={{ alignItems: 'flex-end' }}
        >
          <label className="admin-field" style={{ flex: '1 1 240px' }}>
            <span>Order reference or customer name</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="search"
                className="admin-input"
                style={{ flex: 1 }}
                placeholder="Search order number or customer..."
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
              />
              <button type="submit" className="admin-btn admin-btn-primary">
                Search
              </button>
            </div>
          </label>

          <label className="admin-field">
            <span>Fulfillment</span>
            <select
              className="admin-select"
              value={fulfillmentFilter ?? ''}
              onChange={(e) => {
                const v = e.target.value
                setFulfillmentFilter(
                  v === 'pickup' || v === 'delivery' ? v : null
                )
                setOffset(0)
              }}
            >
              <option value="">All fulfillment</option>
              {ADMIN_FULFILLMENT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-field">
            <span>Payment status</span>
            <select
              className="admin-select"
              value={paymentFilter ?? ''}
              onChange={(e) => {
                const v = e.target.value
                const match = ADMIN_PAYMENT_STATE_OPTIONS.find(
                  (opt) => opt.value === v
                )
                setPaymentFilter(match ? match.value : null)
                setOffset(0)
              }}
            >
              <option value="">All payment states</option>
              {ADMIN_PAYMENT_STATE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-field">
            <span>Created from (Manila)</span>
            <input
              type="date"
              className="admin-input"
              max={todayManila}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value)
                setOffset(0)
              }}
            />
          </label>

          <label className="admin-field">
            <span>Created to (Manila)</span>
            <input
              type="date"
              className="admin-input"
              max={todayManila}
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value)
                setOffset(0)
              }}
            />
          </label>

          <label className="admin-field">
            <span>Rows per page</span>
            <select
              className="admin-select"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value))
                setOffset(0)
              }}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </form>

        {dateRangeError && (
          <div className="admin-error-box" style={{ marginTop: 12 }} role="alert">
            <span>{dateRangeError}</span>
          </div>
        )}
      </section>

      {/* Orders Table Card */}
      <section className="admin-card">
        {loading ? (
          <div className="admin-state-box" role="status">
            <strong>Loading orders...</strong>
            <span>Querying server-side paginated order records.</span>
          </div>
        ) : error ? (
          <div className="admin-error-box" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="admin-btn"
              onClick={() => void runSearch()}
            >
              Retry search
            </button>
          </div>
        ) : !result || result.orders.length === 0 ? (
          <div className="admin-state-box">
            <strong>No matching orders found</strong>
            <span>
              Try adjusting your search query, status tab, payment filter, or
              date range.
            </span>
          </div>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Order reference</th>
                    <th>Customer</th>
                    <th>Date &amp; time</th>
                    <th>Fulfillment</th>
                    <th>Payment method</th>
                    <th>Final amount</th>
                    <th>Payment status</th>
                    <th>Order status</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {result.orders.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="admin-ref-cell">
                          <strong className="admin-mono">
                            {row.order_number}
                          </strong>
                          <button
                            type="button"
                            className="admin-copy-btn"
                            title={`Copy order reference ${row.order_number}`}
                            aria-label={`Copy order reference ${row.order_number}`}
                            onClick={() =>
                              void handleCopyReference(row.id, row.order_number)
                            }
                          >
                            <CopyIcon />
                          </button>
                          {copiedId === row.id && (
                            <span
                              style={{
                                fontSize: 11,
                                color: 'var(--admin-success)',
                                fontWeight: 600,
                              }}
                            >
                              Copied
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <strong>{row.customer_name}</strong>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: 'var(--admin-text-secondary)',
                          }}
                        >
                          {row.line_count} item line
                          {row.line_count === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td>{formatManilaDateTime(row.created_at)}</td>
                      <td>{formatFulfillmentLabel(row.fulfillment_method)}</td>
                      <td>{formatAdminPaymentMethod(row.payment_method)}</td>
                      <td>
                        <strong>
                          {formatOrderTotalForStatus(row.total, row.status)}
                        </strong>
                        {row.total === null && (
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--admin-text-secondary)',
                            }}
                          >
                            Subtotal: {formatPhpCurrency(row.subtotal)}
                          </div>
                        )}
                      </td>
                      <td>
                        <PaymentStateBadge state={row.payment_state} />
                        {row.confirmed_payment_amount > 0 && (
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--admin-text-secondary)',
                              marginTop: 3,
                            }}
                          >
                            Paid: {formatPhpCurrency(row.confirmed_payment_amount)}
                          </div>
                        )}
                      </td>
                      <td>
                        <OrderStatusBadge status={row.status} />
                      </td>
                      <td>
                        <Link
                          to={`/admin/orders/${row.id}`}
                          className="admin-btn"
                          style={{ height: 32, padding: '0 10px', fontSize: 12 }}
                        >
                          View details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="admin-pagination">
              <span>
                Showing <strong>{showingFrom}</strong>–<strong>{showingTo}</strong>{' '}
                of <strong>{totalCount.toLocaleString('en-PH')}</strong> orders
              </span>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={!hasPrev || loading}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={!hasNext || loading}
                  onClick={() => setOffset(offset + limit)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

export default AdminOrders
