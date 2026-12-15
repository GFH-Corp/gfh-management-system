import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AdminServiceError,
  fetchAdminDashboard,
  fetchAdminSalesAnalytics,
} from '../services/adminService.ts'
import {
  OrderFulfillmentServiceError,
  fetchAdminFulfillmentOverview,
} from '../services/orderFulfillmentService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  formatFulfillmentLabel,
  formatOrderTotalForStatus,
  formatPhpCurrency,
} from '../utils/adminModel.ts'
import type {
  AdminDashboardData,
  AdminSalesAnalytics,
  AdminSalesChannel,
} from '../utils/adminModel.ts'
import type { AdminFulfillmentOverview } from '../utils/orderFulfillmentModel.ts'
import {
  formatManilaDateTime,
  getManilaToday,
  resolveReportingPeriod,
  startOfManilaMonth,
  validateAnalyticsDateRange,
} from '../utils/businessDates.ts'
import type { ReportingPreset } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import {
  AlertIcon,
  CurrencyIcon,
  CustomersIcon,
  InventoryIcon,
  OrdersIcon,
  RefreshIcon,
  SalesIcon,
} from './components/AdminIcons.tsx'
import CategoryPieChart from './components/CategoryPieChart.tsx'
import DateRangeFilter from './components/DateRangeFilter.tsx'
import MetricCard from './components/MetricCard.tsx'
import {
  OrderStatusBadge,
  StockAlertBadge,
} from './components/OrderStatusBadge.tsx'
import SalesChart from './components/SalesChart.tsx'
import './styles/dashboard.css'

const ACTIVE_QUICK_ACTIONS = [
  {
    to: '/admin/products',
    label: 'Manage products',
    caption: 'Catalog, variants & wholesale pricing',
  },
  {
    to: '/admin/inventory',
    label: 'Manage inventory',
    caption: 'FEFO stock batches & movements',
  },
  {
    to: '/admin/purchasing/new',
    label: 'Create purchase order',
    caption: 'Supplier procurement & receiving',
  },
  {
    to: '/admin/reports',
    label: 'View sales reports',
    caption: 'Financial performance & Excel exports',
  },
  {
    to: '/admin/staff',
    label: 'Manage staff',
    caption: 'Cashier enrollments & access control',
  },
]

function formatGranularityLabel(granularity: string): string {
  if (granularity === 'day') return 'daily'
  if (granularity === 'week') return 'weekly'
  if (granularity === 'month') return 'monthly'
  return granularity
}

function AdminDashboard() {
  const {
    admin,
    setOperationsSummary,
    setFulfillmentOverview,
    onAuthErrorRecheck,
  } = useAdminOutletContext()

  const [initialToday] = useState(() => getManilaToday())

  // Section A — Business Performance (historical filters only)
  const [preset, setPreset] = useState<ReportingPreset>('this_month')
  const [customStart, setCustomStart] = useState(() =>
    startOfManilaMonth(initialToday)
  )
  const [customEnd, setCustomEnd] = useState(() => initialToday)
  const [channel, setChannel] = useState<AdminSalesChannel>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const [analytics, setAnalytics] = useState<AdminSalesAnalytics | null>(null)
  const [analyticsLoading, setAnalyticsLoading] = useState(true)
  const [analyticsError, setAnalyticsError] = useState('')

  // Section B — Current Operations (strictly unaffected by historical filters)
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null)
  const [liveFulfillment, setLiveFulfillment] =
    useState<AdminFulfillmentOverview | null>(null)
  const [fulfillmentOverviewError, setFulfillmentOverviewError] = useState('')
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const opsSeqRef = useRef(0)
  const analyticsSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const todayManila = dashboard?.today ?? initialToday
  const activePeriod = resolveReportingPeriod(preset, todayManila, {
    start: customStart,
    end: customEnd,
  })
  const rangeValidation = validateAnalyticsDateRange(
    activePeriod.start,
    activePeriod.end,
    todayManila
  )

  const loadOperations = useCallback(async () => {
    const requestAdminId = admin.id
    const reqSeq = ++opsSeqRef.current
    setDashboardLoading(true)
    setDashboardError('')
    setFulfillmentOverviewError('')

    const [dashRes, fulRes] = await Promise.allSettled([
      fetchAdminDashboard(),
      fetchAdminFulfillmentOverview(),
    ])

    if (
      !isCurrentAdminRequest(
        activeAdminRef.current,
        requestAdminId,
        opsSeqRef.current,
        reqSeq
      )
    ) {
      return
    }

    if (dashRes.status === 'fulfilled') {
      setDashboard(dashRes.value)
      setOperationsSummary(dashRes.value)
      setDashboardError('')
    } else {
      const err = dashRes.reason
      setDashboard(null)
      if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setDashboardError(
        err instanceof Error
          ? err.message
          : 'Unable to load current operations.'
      )
    }

    if (fulRes.status === 'fulfilled') {
      setLiveFulfillment(fulRes.value)
      setFulfillmentOverview(fulRes.value)
      setFulfillmentOverviewError('')
    } else {
      const fErr = fulRes.reason
      setLiveFulfillment(null)
      if (
        fErr instanceof OrderFulfillmentServiceError &&
        fErr.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(fErr.classified.code))
      }
      setFulfillmentOverviewError(
        fErr instanceof Error
          ? fErr.message
          : 'Unable to load in-transit fulfillment metrics.'
      )
    }

    setDashboardLoading(false)
  }, [
    admin.id,
    onAuthErrorRecheck,
    setFulfillmentOverview,
    setOperationsSummary,
  ])

  const loadAnalytics = useCallback(async () => {
    const requestAdminId = admin.id
    const reqSeq = ++analyticsSeqRef.current

    const currentRange = resolveReportingPeriod(preset, todayManila, {
      start: customStart,
      end: customEnd,
    })
    const check = validateAnalyticsDateRange(
      currentRange.start,
      currentRange.end,
      todayManila
    )
    if (!check.ok) {
      setAnalytics(null)
      setAnalyticsLoading(false)
      setAnalyticsError('')
      return
    }

    setAnalyticsLoading(true)
    setAnalyticsError('')

    try {
      const currentData = await fetchAdminSalesAnalytics({
        start: currentRange.start,
        end: currentRange.end,
        channel,
      })

      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          analyticsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }

      setAnalytics(currentData)
      setAnalyticsLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          analyticsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setAnalytics(null)
      setAnalyticsLoading(false)
      if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setAnalyticsError(
        err instanceof Error
          ? err.message
          : 'Unable to load historical business analytics.'
      )
    }
  }, [
    admin.id,
    channel,
    customEnd,
    customStart,
    onAuthErrorRecheck,
    preset,
    todayManila,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadOperations()
      }
    })
    return () => {
      active = false
    }
  }, [loadOperations])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadAnalytics()
      }
    })
    return () => {
      active = false
    }
  }, [loadAnalytics])

  function handleRefreshAll() {
    setRefreshTick((n) => n + 1)
    void loadOperations()
    void loadAnalytics()
  }

  function handleSelectPreset(next: ReportingPreset) {
    setPreset(next)
    if (next === 'custom') {
      const resolved = resolveReportingPeriod(preset, todayManila, {
        start: customStart,
        end: customEnd,
      })
      setCustomStart(resolved.start)
      setCustomEnd(resolved.end)
    }
  }

  const lastUpdatedIso = dashboard?.as_of ?? analytics?.as_of ?? null

  return (
    <div className="admin-container">
      {/* Executive Business Overview Banner */}
      <section className="admin-hero-banner" aria-label="Business overview">
        <svg
          className="admin-hero-decor"
          viewBox="0 0 900 240"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <circle cx="820" cy="40" r="140" stroke="white" strokeWidth="1.5" />
          <circle cx="820" cy="40" r="95" stroke="white" strokeWidth="1.2" />
          <polygon
            points="640,240 730,110 820,240"
            stroke="white"
            strokeWidth="1.2"
          />
          <path
            d="M0 190 Q 220 120 450 185 T 900 155"
            stroke="white"
            strokeWidth="1.5"
          />
        </svg>

        <div className="admin-hero-content">
          <span className="admin-hero-eyebrow">
            Executive Dashboard · GFH-Corp
          </span>
          <h1>Business Overview</h1>
          <p>
            Signed in as {admin.displayName}. Track historical revenue
            performance alongside live operational conditions.
          </p>
        </div>

        <div className="admin-hero-actions">
          <span className="admin-hero-timestamp">
            {lastUpdatedIso
              ? `Last updated: ${formatManilaDateTime(lastUpdatedIso)} (PHT)`
              : 'Updating metrics...'}
          </span>
          <button
            type="button"
            className="admin-btn admin-btn-hero"
            disabled={dashboardLoading || analyticsLoading}
            onClick={handleRefreshAll}
          >
            <RefreshIcon />
            <span>
              {dashboardLoading || analyticsLoading
                ? 'Refreshing...'
                : 'Refresh data'}
            </span>
          </button>
        </div>
      </section>

      {/* BUSINESS PERFORMANCE */}
      <section className="admin-section" aria-labelledby="perf-heading">
        <div className="admin-section-header">
          <div className="admin-section-title-wrap">
            <h2 id="perf-heading">Business Performance</h2>
            <p>
              Historical reporting controlled exclusively by the date range and
              sales channel filters below.
            </p>
          </div>
          <span className="admin-scope-pill">Historical Analytics</span>
        </div>

        <DateRangeFilter
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          todayManila={todayManila}
          activeStart={activePeriod.start}
          activeEnd={activePeriod.end}
          showCompare={false}
          compareEnabled={false}
          comparisonLabel=""
          comparisonStart={activePeriod.start}
          comparisonEnd={activePeriod.end}
          channel={channel}
          rangeError={rangeValidation.ok ? '' : rangeValidation.message}
          onSelectPreset={handleSelectPreset}
          onChangeCustomStart={setCustomStart}
          onChangeCustomEnd={setCustomEnd}
          onChangeChannel={setChannel}
          onToggleCompare={() => undefined}
        />

        {analyticsLoading ? (
          <div className="admin-card">
            <div className="admin-state-box" role="status">
              <strong>Loading historical sales analytics...</strong>
              <span>Querying Manila-timezone aggregates from backend.</span>
            </div>
          </div>
        ) : analyticsError ? (
          <div className="admin-error-box" role="alert">
            <span>{analyticsError}</span>
            <button
              type="button"
              className="admin-btn"
              onClick={() => void loadAnalytics()}
            >
              Retry analytics
            </button>
          </div>
        ) : analytics ? (
          <>
            <div className="admin-kpi-grid-3">
              <MetricCard
                label="Merchandise Sales"
                value={formatPhpCurrency(analytics.merchandise_sales)}
                icon={<SalesIcon />}
                supportingText={`Delivery fees (tracked separately): ${formatPhpCurrency(analytics.delivery_fees)}`}
              />

              <MetricCard
                label="Completed Transactions"
                value={analytics.completed_transactions.toLocaleString('en-PH')}
                icon={<OrdersIcon />}
                supportingText={`Granularity: ${formatGranularityLabel(analytics.granularity)} aggregation`}
              />

              <MetricCard
                label="Payments Collected"
                value={formatPhpCurrency(analytics.confirmed_payments)}
                icon={<CurrencyIcon />}
                supportingText="Confirmed cash payments received (distinct from merchandise revenue)"
              />
            </div>

            <div className="admin-two-col">
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Sales Performance</h3>
                    <p className="admin-card-subtitle">
                      Online vs. walk-in merchandise sales (
                      {formatGranularityLabel(analytics.granularity)} buckets).
                      {analytics.granularity !== 'day' &&
                        ' Week/month bucket labels may start earlier; totals reflect only the selected dates.'}
                    </p>
                  </div>
                </div>

                <SalesChart
                  lines
                  series={analytics.series}
                  granularity={analytics.granularity}
                  channel={channel}
                />
              </div>

              <CategoryPieChart
                start={analytics.start}
                end={analytics.end}
                channel={analytics.channel}
                expectedTotal={analytics.merchandise_sales}
                refreshKey={`${analytics.as_of}-${refreshTick}`}
                headingTag="h3"
              />
            </div>
          </>
        ) : null}
      </section>

      {/* CURRENT OPERATIONS */}
      <section className="admin-section" aria-labelledby="ops-heading">
        <div className="admin-section-header">
          <div className="admin-section-title-wrap">
            <h2 id="ops-heading">Current Operations</h2>
            <p>
              Live order queue, customer registrations, and stock status —
              unaffected by historical reporting filters.
            </p>
          </div>
          <span className="admin-scope-pill">
            {dashboard
              ? `Live Snapshot · ${formatManilaDateTime(dashboard.as_of)} (PHT)`
              : 'Live Operational Snapshot'}
          </span>
        </div>

        {dashboardLoading ? (
          <div className="admin-card">
            <div className="admin-state-box" role="status">
              <strong>Loading live operations...</strong>
              <span>Fetching current orders, customers, and inventory alerts.</span>
            </div>
          </div>
        ) : dashboardError ? (
          <div className="admin-error-box" role="alert">
            <span>{dashboardError}</span>
            <button
              type="button"
              className="admin-btn"
              onClick={() => void loadOperations()}
            >
              Retry operations
            </button>
          </div>
        ) : dashboard ? (
          <>
            <div className="admin-kpi-grid-5">
              <MetricCard
                label="Pending Orders"
                value={dashboard.orders.pending.toLocaleString('en-PH')}
                icon={<OrdersIcon />}
                iconTone={dashboard.orders.pending > 0 ? 'warning' : 'default'}
                supportingText="Orders awaiting admin confirmation"
              />

              <MetricCard
                label="Awaiting Fulfillment"
                value={dashboard.orders.awaiting_fulfillment.toLocaleString(
                  'en-PH'
                )}
                icon={<OrdersIcon />}
                supportingText="Confirmed, preparing, ready, or out for delivery"
              />

              <MetricCard
                label="Low Stock"
                value={dashboard.stock.low_stock_variants.toLocaleString(
                  'en-PH'
                )}
                icon={<InventoryIcon />}
                iconTone={
                  dashboard.stock.low_stock_variants > 0 ? 'warning' : 'default'
                }
                supportingText={`Rule: ${dashboard.stock.low_stock_rule}`}
              />

              <MetricCard
                label="Out of Stock"
                value={dashboard.stock.out_of_stock_variants.toLocaleString(
                  'en-PH'
                )}
                icon={<AlertIcon />}
                iconTone={
                  dashboard.stock.out_of_stock_variants > 0
                    ? 'danger'
                    : 'default'
                }
                supportingText="Active variants with less than one complete case"
              />

              <MetricCard
                label="Near Expiration"
                value={dashboard.stock.expiring_batches_30d.toLocaleString(
                  'en-PH'
                )}
                icon={<AlertIcon />}
                iconTone={
                  dashboard.stock.expiring_batches_30d > 0
                    ? 'warning'
                    : 'default'
                }
                supportingText="Stock batches expiring within 30 days"
              />
            </div>

            <div className="admin-two-col-even">
              {/* Order Overview */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Order Overview</h3>
                    <p className="admin-card-subtitle">
                      Aggregate operational order counts plus registered customer
                      accounts.
                    </p>
                  </div>
                  <span className="admin-badge info">
                    <CustomersIcon size={13} />
                    <span style={{ marginLeft: 5 }}>
                      {dashboard.customers.toLocaleString('en-PH')} customers
                    </span>
                  </span>
                </div>

                <div className="admin-stat-mini-grid">
                  <div className="admin-stat-mini">
                    <span>Pending confirmation</span>
                    <strong>{dashboard.orders.pending.toLocaleString('en-PH')}</strong>
                  </div>
                  <div className="admin-stat-mini">
                    <span>Awaiting fulfillment</span>
                    <strong>
                      {dashboard.orders.awaiting_fulfillment.toLocaleString(
                        'en-PH'
                      )}
                    </strong>
                  </div>
                  <div className="admin-stat-mini">
                    <span>Completed</span>
                    <strong>
                      {dashboard.orders.completed.toLocaleString('en-PH')}
                    </strong>
                  </div>
                  <div className="admin-stat-mini">
                    <span>Cancelled</span>
                    <strong>
                      {dashboard.orders.cancelled.toLocaleString('en-PH')}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Inventory Summary */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Warehouse Inventory Summary</h3>
                    <p className="admin-card-subtitle">
                      Excludes dispatched goods in transit. Low stock:{' '}
                      {dashboard.stock.low_stock_rule} · Near expiry: 30d.
                    </p>
                  </div>
                </div>

                <div className="admin-stat-mini-grid">
                  <div className="admin-stat-mini">
                    <span>Warehouse stock on hand</span>
                    <strong>{dashboard.stock.on_hand.toLocaleString('en-PH')} pcs</strong>
                  </div>
                  <div className="admin-stat-mini">
                    <span>Reserved warehouse stock</span>
                    <strong>
                      {dashboard.stock.reserved.toLocaleString('en-PH')} pcs
                    </strong>
                  </div>
                  <div className="admin-stat-mini">
                    <span>Available unexpired stock</span>
                    <strong>
                      {dashboard.stock.available_unexpired.toLocaleString(
                        'en-PH'
                      )}{' '}
                      pcs
                    </strong>
                  </div>
                  <div className="admin-stat-mini">
                    <span>Expired warehouse stock</span>
                    <strong>
                      {dashboard.stock.expired_on_hand.toLocaleString('en-PH')}{' '}
                      pcs
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* In-Transit Inventory & Live Fulfillment */}
            <div className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h3 className="admin-card-title">
                    In-Transit Inventory &amp; Live Fulfillment
                  </h3>
                  <p className="admin-card-subtitle">
                    Separate from warehouse available stock — dispatched goods
                    are not counted as sold until delivery completion.
                  </p>
                </div>
                {liveFulfillment && (
                  <span className="admin-scope-pill">
                    Updated {formatManilaDateTime(liveFulfillment.as_of)} (PHT)
                  </span>
                )}
              </div>

              {fulfillmentOverviewError ? (
                <div className="admin-error-box" role="alert">
                  <span>{fulfillmentOverviewError}</span>
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={() => void loadOperations()}
                  >
                    Retry fulfillment overview
                  </button>
                </div>
              ) : liveFulfillment ? (
                <>
                  {liveFulfillment.expired_in_transit_pieces > 0 && (
                    <div
                      className="admin-error-box"
                      role="alert"
                      style={{ marginBottom: 14 }}
                    >
                      <span>
                        <strong>Expired in-transit stock alert:</strong>{' '}
                        {liveFulfillment.expired_in_transit_pieces.toLocaleString(
                          'en-PH'
                        )}{' '}
                        dispatched piece(s) have passed expiration and require
                        failure recording or verified physical return inspection.
                      </span>
                      <Link
                        to="/admin/orders?status=out_for_delivery"
                        className="admin-btn"
                      >
                        Inspect out-for-delivery orders
                      </Link>
                    </div>
                  )}

                  <div className="admin-kpi-grid-4">
                    <MetricCard
                      label="Inventory in Transit"
                      value={`${liveFulfillment.in_transit_pieces.toLocaleString('en-PH')} pcs`}
                      icon={<InventoryIcon />}
                      supportingText="Dispatched wholesale pieces out for delivery"
                    />
                    <MetricCard
                      label="Out for Delivery Orders"
                      value={liveFulfillment.out_for_delivery_orders.toLocaleString(
                        'en-PH'
                      )}
                      icon={<OrdersIcon />}
                      supportingText="Active deliveries awaiting completion or update"
                    />
                    <MetricCard
                      label="Failed Delivery Orders"
                      value={liveFulfillment.failed_delivery_orders.toLocaleString(
                        'en-PH'
                      )}
                      icon={<AlertIcon />}
                      iconTone={
                        liveFulfillment.failed_delivery_orders > 0
                          ? 'warning'
                          : 'default'
                      }
                      supportingText="Awaiting delivery retry or verified intact return"
                    />
                    <MetricCard
                      label="Expired In-Transit Stock"
                      value={`${liveFulfillment.expired_in_transit_pieces.toLocaleString('en-PH')} pcs`}
                      icon={<AlertIcon />}
                      iconTone={
                        liveFulfillment.expired_in_transit_pieces > 0
                          ? 'danger'
                          : 'default'
                      }
                      supportingText="Cannot be delivered; requires inspection/return"
                    />
                  </div>
                </>
              ) : null}
            </div>

            <div className="admin-two-col-even">
              {/* Recent Orders */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Recent Orders</h3>
                    <p className="admin-card-subtitle">
                      Latest 5 orders across pickup and delivery.
                    </p>
                  </div>
                  <Link to="/admin/orders" className="admin-btn">
                    View all orders
                  </Link>
                </div>

                {dashboard.recent_orders.length === 0 ? (
                  <div className="admin-state-box">
                    <strong>No recent orders yet</strong>
                    <span>Customer orders will appear here as they arrive.</span>
                  </div>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Reference</th>
                          <th>Fulfillment</th>
                          <th>Amount</th>
                          <th>Status</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {dashboard.recent_orders.slice(0, 5).map((order) => (
                          <tr key={order.id}>
                            <td>
                              <strong className="admin-mono">
                                {order.order_number}
                              </strong>
                            </td>
                            <td>
                              {formatFulfillmentLabel(order.fulfillment_method)}
                            </td>
                            <td>
                              {formatOrderTotalForStatus(
                                order.total,
                                order.status
                              )}
                            </td>
                            <td>
                              <OrderStatusBadge status={order.status} />
                            </td>
                            <td>
                              <Link
                                to={`/admin/orders/${order.id}`}
                                style={{
                                  color: 'var(--admin-primary)',
                                  fontWeight: 600,
                                  textDecoration: 'none',
                                }}
                              >
                                Details
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Inventory Alerts */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Inventory Alerts</h3>
                    <p className="admin-card-subtitle">
                      Variants currently flagged as low stock or out of stock.
                    </p>
                  </div>
                </div>

                {dashboard.stock_alerts.length === 0 ? (
                  <div className="admin-state-box">
                    <strong>No stock alerts</strong>
                    <span>All active product variants are above threshold.</span>
                  </div>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Variant</th>
                          <th>Available</th>
                          <th>Pieces per case</th>
                          <th>Alert</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dashboard.stock_alerts.map((item) => (
                          <tr key={item.variant_id}>
                            <td>
                              <strong>{item.product_name}</strong>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: 'var(--admin-text-secondary)',
                                }}
                              >
                                {[item.variant_name, item.size_label]
                                  .filter(Boolean)
                                  .join(' · ') || 'Standard'}
                              </div>
                            </td>
                            <td>
                              {item.available_pieces.toLocaleString('en-PH')}{' '}
                              pcs
                            </td>
                            <td>{item.smallest_unit_pieces} pcs</td>
                            <td>
                              <StockAlertBadge alert={item.alert} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Quick Actions */}
            <div className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h3 className="admin-card-title">Quick Actions</h3>
                  <p className="admin-card-subtitle">
                    Jump directly to active administrator workflows.
                  </p>
                </div>
              </div>

              <div className="admin-quick-actions">
                <Link
                  to="/admin/orders?status=pending_confirmation"
                  className="admin-action-tile"
                >
                  <strong>Review pending orders</strong>
                  <small>
                    {dashboard.orders.pending} pending confirmation
                  </small>
                </Link>

                {ACTIVE_QUICK_ACTIONS.map((action) => (
                  <Link
                    key={action.to}
                    to={action.to}
                    className="admin-action-tile"
                  >
                    <strong>{action.label}</strong>
                    <small>{action.caption}</small>
                  </Link>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </section>
    </div>
  )
}

export default AdminDashboard
