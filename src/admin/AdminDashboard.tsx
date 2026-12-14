import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AdminServiceError,
  fetchAdminDashboard,
  fetchAdminSalesAnalytics,
} from '../services/adminService.ts'
import { AdminReportsServiceError, fetchAdminFinancialReport } from '../services/adminReportsService.ts'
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
import { formatNullablePercent } from '../utils/adminReportsModel.ts'
import type { AdminFinancialReportResponse } from '../utils/adminReportsModel.ts'
import type { AdminFulfillmentOverview } from '../utils/orderFulfillmentModel.ts'
import {
  computeMetricComparison,
  formatManilaDateLabel,
  formatManilaDateTime,
  getManilaToday,
  resolveComparisonPeriod,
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
  ReportsIcon,
  SalesIcon,
} from './components/AdminIcons.tsx'
import DateRangeFilter from './components/DateRangeFilter.tsx'
import MetricCard from './components/MetricCard.tsx'
import {
  OrderStatusBadge,
  StockAlertBadge,
} from './components/OrderStatusBadge.tsx'
import SalesChart from './components/SalesChart.tsx'

import { OrderDistribution, ProductRanking, RevenueMix } from './components/DashboardCharts.tsx'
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

function dashboardPeriod(preset: ReportingPreset, today: string, start: string, end: string) {
  return preset === 'custom' ? { start, end } : resolveReportingPeriod(preset, today)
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
  const [compareEnabled, setCompareEnabled] = useState(true)
  const [loadedAnalytics, setAnalytics] = useState<AdminSalesAnalytics | null>(null)
  const [financialReport, setFinancialReport] =
    useState<AdminFinancialReportResponse | null>(null)
  const [previousAnalytics, setPreviousAnalytics] =
    useState<AdminSalesAnalytics | null>(null)
  const [analyticsLoading, setAnalyticsLoading] = useState(true)
  const [analyticsError, setAnalyticsError] = useState('')
  const [comparisonWarning, setComparisonWarning] = useState('')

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
  const activePeriod = dashboardPeriod(preset, todayManila, customStart, customEnd)
  const analytics = loadedAnalytics?.start === activePeriod.start && loadedAnalytics.end === activePeriod.end &&
    loadedAnalytics.channel === channel ? loadedAnalytics : null
  const rangeValidation = validateAnalyticsDateRange(
    activePeriod.start,
    activePeriod.end,
    todayManila
  )
  const comparisonPeriod = rangeValidation.ok
    ? resolveComparisonPeriod(preset, activePeriod.start, activePeriod.end)
    : null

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

    const currentRange = dashboardPeriod(preset, todayManila, customStart, customEnd)
    const check = validateAnalyticsDateRange(currentRange.start, currentRange.end, todayManila)
    if (!check.ok) {
      setAnalytics(null)
      setPreviousAnalytics(null)
      setAnalyticsLoading(false)
      setAnalyticsError('')
      setComparisonWarning('')
      return
    }

    const compPeriod = compareEnabled
      ? resolveComparisonPeriod(preset, currentRange.start, currentRange.end)
      : null

    setAnalyticsLoading(true)
    setAnalyticsError('')
    setComparisonWarning('')

    try {
      const params = { ...currentRange, channel }
      // The financial report includes the complete sales analytics snapshot.
      const currentPromise = fetchAdminFinancialReport(params).then(report => ({
        current: report, report,
      })).catch(async (err: unknown) => {
        if (err instanceof AdminReportsServiceError && err.classified.requiresAuthRecheck) throw err
        return { current: await fetchAdminSalesAnalytics(params), report: null }
      })
      const comparison = compPeriod
        ? fetchAdminSalesAnalytics({ ...compPeriod, channel }).catch((err: unknown) => {
            if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) throw err
            return null
          })
        : Promise.resolve(null)
      const [{ current: currentData, report: finData }, prevData] = await Promise.all([currentPromise, comparison])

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
      setPreviousAnalytics(prevData)
      setFinancialReport(finData)
      if (compPeriod && prevData === null) {
        setComparisonWarning(
          'Previous-period comparison data could not be loaded cleanly. Showing selected period metrics.'
        )
      }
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
      setPreviousAnalytics(null)
      setAnalyticsLoading(false)
      if ((err instanceof AdminServiceError || err instanceof AdminReportsServiceError) && err.classified.requiresAuthRecheck) {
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
    compareEnabled,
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

  const showComparison = compareEnabled && previousAnalytics !== null

  const merchComparison =
    analytics && showComparison
      ? computeMetricComparison(
          analytics.merchandise_sales,
          previousAnalytics.merchandise_sales
        )
      : null

  const txComparison =
    analytics && showComparison
      ? computeMetricComparison(
          analytics.completed_transactions,
          previousAnalytics.completed_transactions
        )
      : null

  const paymentsComparison =
    analytics && showComparison
      ? computeMetricComparison(
          analytics.confirmed_payments,
          previousAnalytics.confirmed_payments
        )
      : null

  const feesComparison =
    analytics && showComparison
      ? computeMetricComparison(
          analytics.delivery_fees,
          previousAnalytics.delivery_fees
        )
      : null

  const summary = financialReport?.summary
  const profit = summary?.gross_profit_available ? summary.gross_profit : null
  const margin = summary?.gross_profit_available ? summary.gross_margin_pct : null
  const busy = dashboardLoading || analyticsLoading
  const lastUpdatedIso = [dashboard?.as_of, analytics?.as_of].filter((date): date is string => !!date)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0]

  return (
    <div className="admin-container dash">
      <header className="dash-heading">
        <div><h1>Admin dashboard</h1><p>Merchandise performance and current operations</p></div>
        <div className="dash-refresh">
          {lastUpdatedIso && <small>Last updated {formatManilaDateTime(lastUpdatedIso)} PHT</small>}
          <button type="button" className="admin-btn admin-btn-primary" aria-busy={busy}
            disabled={busy} onClick={handleRefreshAll}>
            <RefreshIcon />{busy ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>
      <section className="admin-section" aria-label="Sales reporting">
        <DateRangeFilter compact
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          todayManila={todayManila}
          activeStart={activePeriod.start}
          activeEnd={activePeriod.end}
          compareEnabled={compareEnabled}
          comparisonLabel={comparisonPeriod?.label ?? 'Prior period'}
          comparisonStart={comparisonPeriod?.start ?? activePeriod.start}
          comparisonEnd={comparisonPeriod?.end ?? activePeriod.end}
          channel={channel}
          rangeError={rangeValidation.ok ? '' : rangeValidation.message}
          onSelectPreset={handleSelectPreset}
          onChangeCustomStart={setCustomStart}
          onChangeCustomEnd={setCustomEnd}
          onChangeChannel={setChannel}
          onToggleCompare={setCompareEnabled}
        />

        <small className="dash-demo">Academic demonstration · historical data includes simulated transactions.</small>
        {comparisonWarning && (
          <div className="admin-info-box" role="status">
            {comparisonWarning}
          </div>
        )}

        {rangeValidation.ok && analyticsLoading ? (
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
            <div className="admin-kpi-grid-4">
              <MetricCard label="Total Merchandise Revenue" value={formatPhpCurrency(analytics.merchandise_sales)}
                icon={<SalesIcon />} comparison={merchComparison} comparisonLabel={comparisonPeriod?.label}
                supportingText={`Delivery fees excluded · ${formatPhpCurrency(analytics.delivery_fees)}`} />
              <MetricCard label="Gross Profit" value={profit === null ? 'Unavailable' : formatPhpCurrency(profit)}
                mutedValue={profit === null} icon={<CurrencyIcon />}
                supportingText={summary ? `Cost coverage · ${formatNullablePercent(summary.cost_coverage_pct)}` : 'Financial report unavailable'} />
              <MetricCard label="Gross Profit Margin" value={formatNullablePercent(margin)}
                mutedValue={margin === null} icon={<ReportsIcon />}
                supportingText="Gross profit as a share of merchandise revenue" />
              <MetricCard label="Completed Sales Transactions"
                value={analytics.completed_transactions.toLocaleString('en-PH')}
                icon={<OrdersIcon />} comparison={txComparison} comparisonLabel={comparisonPeriod?.label}
                supportingText={`Confirmed payments · ${formatPhpCurrency(analytics.confirmed_payments)}`} />
            </div>
            <div className="dash-grid">
              <article className="admin-card">
                <h3 className="admin-card-title">Sales channel performance</h3>
                <p className="admin-card-subtitle">Merchandise revenue · {formatGranularityLabel(analytics.granularity)} totals in Philippine pesos</p>
                <SalesChart lines series={analytics.series} granularity={analytics.granularity} channel={channel} />
              </article>
              <RevenueMix key={analytics.as_of} analytics={analytics} />
            </div>
          </>
        ) : null}
        <div className="dash-grid">
          {!analyticsLoading && analytics && <ProductRanking analytics={analytics} />}
          {!dashboardLoading && dashboard && <OrderDistribution orders={dashboard.orders} />}
        </div>
        {showComparison && analytics && !analyticsLoading && (
          <details className="dash-details">
            <summary>Historical comparison</summary>
            <div className="admin-card admin-table-wrap">
              <table className="admin-table">
                <caption>{comparisonPeriod?.label} · {comparisonPeriod && formatManilaDateLabel(comparisonPeriod.start)} – {comparisonPeriod && formatManilaDateLabel(comparisonPeriod.end)}</caption>
                <thead><tr><th>Metric</th><th>Selected</th><th>Previous</th><th>Change</th></tr></thead>
                <tbody>
                  {[
                    { label: 'Merchandise revenue', comparison: merchComparison, format: formatPhpCurrency },
                    { label: 'Delivery fees', comparison: feesComparison, format: formatPhpCurrency },
                    { label: 'Completed transactions', comparison: txComparison, format: (n: number) => n.toLocaleString('en-PH') },
                    { label: 'Confirmed payments', comparison: paymentsComparison, format: formatPhpCurrency },
                  ].map(({ label, comparison, format }) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      <td>{comparison?.current != null ? format(comparison.current) : '—'}</td>
                      <td>{comparison?.previous != null ? format(comparison.previous) : '—'}</td>
                      <td>{comparison?.absoluteDelta != null && format(comparison.absoluteDelta)} <small>{comparison?.summaryText}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      {/* CURRENT OPERATIONS */}
      <section className="admin-section" aria-labelledby="ops-heading">
        <div className="admin-section-header">
          <div className="admin-section-title-wrap">
            <h2 id="ops-heading">Current Operations</h2>
            <p>
              Current order queue, customer accounts and inventory across all dates.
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
            <div className="admin-kpi-grid-4">
              <MetricCard
                label="Pending Orders"
                value={dashboard.orders.pending.toLocaleString('en-PH')}
                icon={<OrdersIcon />}
                iconTone={dashboard.orders.pending > 0 ? 'warning' : 'default'}
                supportingText="Orders awaiting admin confirmation"
              />

              <MetricCard label="Registered Customers" value={dashboard.customers.toLocaleString('en-PH')}
                icon={<CustomersIcon />} supportingText="Registered customer accounts" />
              <MetricCard
                label="Low Stock Products"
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
                label="Out-of-Stock Products"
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
            </div>
            <div className="dash-grid">
              <article className="admin-card">
                <h3 className="admin-card-title">Inventory alerts</h3>
                <p className="admin-card-subtitle">Open the matching inventory view to inspect stock.</p>
                <div className="dash-alerts">
                  <Link to="/admin/inventory?status=low_stock"><span>Low-stock variants</span><strong>{dashboard.stock.low_stock_variants.toLocaleString('en-PH')} ›</strong></Link>
                  <Link to="/admin/inventory?status=out_of_stock"><span>Out-of-stock variants</span><strong>{dashboard.stock.out_of_stock_variants.toLocaleString('en-PH')} ›</strong></Link>
                  <Link to="/admin/inventory?tab=expiration"><span>Batches expiring in 30 days</span><strong>{dashboard.stock.expiring_batches_30d.toLocaleString('en-PH')} ›</strong></Link>
                </div>
              </article>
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
            <details className="dash-details">
              <summary>Flagged stock and quick actions</summary>
              {/* Inventory Alerts */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Flagged product variants</h3>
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
            </details>
              {/* Recent Orders */}
              <div className="admin-card dash-recent">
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
                          <th>Placed (PHT)</th>
                          <th>Fulfillment</th>
                          <th>Amount</th>
                          <th>Status</th>
                          <th>Action</th>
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
                            <td>{formatManilaDateTime(order.created_at)}</td>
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
                                className="admin-btn" aria-label={`View order ${order.order_number}`}
                              >
                                View order
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
          </>
        ) : null}
      </section>
    </div>
  )
}

export default AdminDashboard
