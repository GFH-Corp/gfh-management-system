import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AdminServiceError,
  fetchAdminDashboard,
  fetchAdminSalesAnalytics,
} from '../services/adminService.ts'
import { fetchAdminFinancialReport } from '../services/adminReportsService.ts'
import {
  OrderFulfillmentServiceError,
  fetchAdminFulfillmentOverview,
} from '../services/orderFulfillmentService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  GROSS_PROFIT_UNAVAILABLE_TEXT,
  computeChannelBreakdown,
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
  SalesIcon,
} from './components/AdminIcons.tsx'
import DateRangeFilter from './components/DateRangeFilter.tsx'
import MetricCard from './components/MetricCard.tsx'
import {
  OrderStatusBadge,
  StockAlertBadge,
} from './components/OrderStatusBadge.tsx'
import SalesChart from './components/SalesChart.tsx'
import {
  OrderDistribution,
  ProductRanking,
  RevenueMix,
} from './components/DashboardCharts.tsx'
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
  const [compareEnabled, setCompareEnabled] = useState(true)
  const [topProductMode, setTopProductMode] = useState<'revenue' | 'pieces'>(
    'revenue'
  )

  const [analytics, setAnalytics] = useState<AdminSalesAnalytics | null>(null)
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
  const activePeriod = resolveReportingPeriod(preset, todayManila, {
    start: customStart,
    end: customEnd,
  })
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
      const currentPromise = fetchAdminSalesAnalytics({
        start: currentRange.start,
        end: currentRange.end,
        channel,
      })

      const financialPromise = fetchAdminFinancialReport({
        start: currentRange.start,
        end: currentRange.end,
        channel,
      }).catch(() => null)

      const compPromise = compPeriod
        ? fetchAdminSalesAnalytics({
            start: compPeriod.start,
            end: compPeriod.end,
            channel,
          }).catch(() => null)
        : Promise.resolve(null)

      const [currentData, prevData, finData] = await Promise.all([
        currentPromise,
        compPromise,
        financialPromise,
      ])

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

  const channelBreakdown = analytics
    ? computeChannelBreakdown(analytics.online_sales, analytics.walk_in_sales)
    : null

  const topProducts =
    analytics === null
      ? []
      : (topProductMode === 'revenue'
          ? analytics.top_by_revenue
          : analytics.top_by_pieces
        ).slice(0, 5)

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

        {comparisonWarning && (
          <div className="admin-info-box" role="status">
            {comparisonWarning}
          </div>
        )}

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
            <div className="admin-kpi-grid-4">
              <MetricCard
                label="Merchandise Sales"
                value={formatPhpCurrency(analytics.merchandise_sales)}
                icon={<SalesIcon />}
                comparison={merchComparison}
                comparisonLabel={comparisonPeriod?.label}
                supportingText={`Delivery fees (tracked separately): ${formatPhpCurrency(analytics.delivery_fees)}`}
              />

              <MetricCard
                label="Completed Transactions"
                value={analytics.completed_transactions.toLocaleString('en-PH')}
                icon={<OrdersIcon />}
                comparison={txComparison}
                comparisonLabel={comparisonPeriod?.label}
                supportingText={`Granularity: ${formatGranularityLabel(analytics.granularity)} aggregation`}
              />

              <MetricCard
                label="Payments Collected"
                value={formatPhpCurrency(analytics.confirmed_payments)}
                icon={<CurrencyIcon />}
                comparison={paymentsComparison}
                comparisonLabel={comparisonPeriod?.label}
                supportingText="Confirmed cash payments received (distinct from merchandise revenue)"
              />

              <MetricCard
                label="Gross Profit"
                value={
                  financialReport
                    ? financialReport.summary.gross_profit_available &&
                      financialReport.summary.gross_profit !== null
                      ? formatPhpCurrency(financialReport.summary.gross_profit)
                      : 'Unavailable — incomplete cost records'
                    : analytics.gross_profit_available &&
                        analytics.gross_profit !== null
                      ? formatPhpCurrency(analytics.gross_profit)
                      : GROSS_PROFIT_UNAVAILABLE_TEXT
                }
                mutedValue={
                  financialReport
                    ? !financialReport.summary.gross_profit_available ||
                      financialReport.summary.gross_profit === null
                    : !analytics.gross_profit_available ||
                      analytics.gross_profit === null
                }
                icon={<CurrencyIcon />}
                supportingText={
                  financialReport
                    ? financialReport.summary.gross_profit_available
                      ? `COGS: ${(financialReport.summary.cost_of_goods_sold === null ? 'Unavailable' : formatPhpCurrency(financialReport.summary.cost_of_goods_sold))} · Margin: ${formatNullablePercent(financialReport.summary.gross_margin_pct)}`
                      : `Cost coverage: ${formatNullablePercent(financialReport.summary.cost_coverage_pct)}${
                          financialReport.summary.fully_costed_gross_profit !==
                          null
                            ? ` · Fully costed subset: ${formatPhpCurrency(financialReport.summary.fully_costed_gross_profit)}`
                            : ''
                        }`
                    : analytics.gross_profit_available
                      ? 'Merchandise revenue minus tracked product cost'
                      : 'Awaiting product cost tracking enablement'
                }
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
                  series={analytics.series}
                  granularity={analytics.granularity}
                  channel={channel}
                />
              </div>

              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Sales by Channel</h3>
                    <p className="admin-card-subtitle">
                      Online vs. walk-in merchandise revenue share (online
                      pickup counts under Online).
                    </p>
                  </div>
                </div>

                {channelBreakdown && channelBreakdown.hasSales ? (
                  <div className="admin-channel-bars">
                    <div className="admin-channel-row">
                      <div className="admin-channel-labels">
                        <strong>Online</strong>
                        <span>
                          {formatPhpCurrency(analytics.online_sales)} (
                          {(channelBreakdown.onlinePct ?? 0).toFixed(1)}%)
                        </span>
                      </div>
                      <div className="admin-progress-track">
                        <div
                          className="admin-progress-fill online"
                          style={{
                            width: `${Math.min(100, channelBreakdown.onlinePct ?? 0)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="admin-channel-row">
                      <div className="admin-channel-labels">
                        <strong>Walk-in</strong>
                        <span>
                          {formatPhpCurrency(analytics.walk_in_sales)} (
                          {(channelBreakdown.walkInPct ?? 0).toFixed(1)}%)
                        </span>
                      </div>
                      <div className="admin-progress-track">
                        <div
                          className="admin-progress-fill walk-in"
                          style={{
                            width: `${Math.min(100, channelBreakdown.walkInPct ?? 0)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="admin-stat-mini-grid" style={{ marginTop: 8 }}>
                      <div className="admin-stat-mini">
                        <span>Combined channel revenue</span>
                        <strong>{formatPhpCurrency(channelBreakdown.total)}</strong>
                      </div>
                      <div className="admin-stat-mini">
                        <span>Delivery fees (separate)</span>
                        <strong>{formatPhpCurrency(analytics.delivery_fees)}</strong>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="admin-state-box">
                    <strong>No channel revenue yet</strong>
                    <span>
                      Online and walk-in merchandise sales are both ₱0.00 in
                      this reporting range.
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="admin-two-col-even">
              {/* Best-Selling Products */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">
                      Best-Selling Products (Top 5)
                    </h3>
                    <p className="admin-card-subtitle">
                      Ranked across wholesale selling variants in the selected
                      range.
                    </p>
                  </div>
                  <div className="admin-segmented" role="group" aria-label="Product ranking metric">
                    <button
                      type="button"
                      className={topProductMode === 'revenue' ? 'active' : ''}
                      onClick={() => setTopProductMode('revenue')}
                    >
                      By revenue
                    </button>
                    <button
                      type="button"
                      className={topProductMode === 'pieces' ? 'active' : ''}
                      onClick={() => setTopProductMode('pieces')}
                    >
                      By pieces
                    </button>
                  </div>
                </div>

                {topProducts.length === 0 ? (
                  <div className="admin-state-box">
                    <strong>No product sales in this period</strong>
                    <span>
                      Completed items will rank here once transactions occur.
                    </span>
                  </div>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Product Variant</th>
                          <th>Size</th>
                          <th>Pieces</th>
                          <th>Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topProducts.map((item) => (
                          <tr key={item.variant_id}>
                            <td>
                              <strong>{item.product_name}</strong>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: 'var(--admin-text-secondary)',
                                }}
                              >
                                {[item.brand_name, item.variant_name]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </td>
                            <td>{item.size_label || '—'}</td>
                            <td>{item.pieces.toLocaleString('en-PH')} pcs</td>
                            <td>
                              <strong>{formatPhpCurrency(item.revenue)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Historical Comparison */}
              <div className="admin-card">
                <div className="admin-card-header">
                  <div>
                    <h3 className="admin-card-title">Historical Comparison</h3>
                    <p className="admin-card-subtitle">
                      {showComparison && comparisonPeriod
                        ? `${formatManilaDateLabel(activePeriod.start)} – ${formatManilaDateLabel(activePeriod.end)} vs. ${formatManilaDateLabel(comparisonPeriod.start)} – ${formatManilaDateLabel(comparisonPeriod.end)}`
                        : 'Enable "Compare with previous period" above to compare equivalent elapsed periods.'}
                    </p>
                  </div>
                </div>

                {!compareEnabled ? (
                  <div className="admin-state-box">
                    <strong>Period comparison disabled</strong>
                    <span>
                      Toggle &ldquo;Compare with previous period&rdquo; in the
                      toolbar to load equivalent baseline numbers.
                    </span>
                  </div>
                ) : !showComparison ? (
                  <div className="admin-state-box">
                    <span>
                      Previous-period comparison data is unavailable right now.
                    </span>
                  </div>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>Selected</th>
                          <th>Previous</th>
                          <th>Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Merchandise Sales</td>
                          <td>
                            {formatPhpCurrency(analytics.merchandise_sales)}
                          </td>
                          <td>
                            {formatPhpCurrency(
                              previousAnalytics.merchandise_sales
                            )}
                          </td>
                          <td>
                            <strong>
                              {merchComparison?.absoluteDelta !== null &&
                              merchComparison?.absoluteDelta !== undefined
                                ? `${merchComparison.absoluteDelta >= 0 ? '+' : ''}${formatPhpCurrency(merchComparison.absoluteDelta)}`
                                : '—'}
                            </strong>
                            <div
                              style={{
                                fontSize: 11.5,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              {merchComparison?.summaryText}
                            </div>
                          </td>
                        </tr>
                        <tr>
                          <td>Delivery Fees</td>
                          <td>{formatPhpCurrency(analytics.delivery_fees)}</td>
                          <td>
                            {formatPhpCurrency(previousAnalytics.delivery_fees)}
                          </td>
                          <td>
                            <strong>
                              {feesComparison?.absoluteDelta !== null &&
                              feesComparison?.absoluteDelta !== undefined
                                ? `${feesComparison.absoluteDelta >= 0 ? '+' : ''}${formatPhpCurrency(feesComparison.absoluteDelta)}`
                                : '—'}
                            </strong>
                            <div
                              style={{
                                fontSize: 11.5,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              {feesComparison?.summaryText}
                            </div>
                          </td>
                        </tr>
                        <tr>
                          <td>Completed Transactions</td>
                          <td>
                            {analytics.completed_transactions.toLocaleString(
                              'en-PH'
                            )}
                          </td>
                          <td>
                            {previousAnalytics.completed_transactions.toLocaleString(
                              'en-PH'
                            )}
                          </td>
                          <td>
                            <strong>
                              {txComparison?.absoluteDelta !== null &&
                              txComparison?.absoluteDelta !== undefined
                                ? `${txComparison.absoluteDelta >= 0 ? '+' : ''}${txComparison.absoluteDelta}`
                                : '—'}
                            </strong>
                            <div
                              style={{
                                fontSize: 11.5,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              {txComparison?.summaryText}
                            </div>
                          </td>
                        </tr>
                        <tr>
                          <td>Payments Collected</td>
                          <td>
                            {formatPhpCurrency(analytics.confirmed_payments)}
                          </td>
                          <td>
                            {formatPhpCurrency(
                              previousAnalytics.confirmed_payments
                            )}
                          </td>
                          <td>
                            <strong>
                              {paymentsComparison?.absoluteDelta !== null &&
                              paymentsComparison?.absoluteDelta !== undefined
                                ? `${paymentsComparison.absoluteDelta >= 0 ? '+' : ''}${formatPhpCurrency(paymentsComparison.absoluteDelta)}`
                                : '—'}
                            </strong>
                            <div
                              style={{
                                fontSize: 11.5,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              {paymentsComparison?.summaryText}
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
            <section className="dash admin-section" aria-label="Additional dashboard analytics">
              <div className="dash-grid">
                <article className="admin-card">
                  <h3 className="admin-card-title">Online vs. walk-in sales</h3>
                  <p className="admin-card-subtitle">
                    Merchandise sales by channel for the selected period.
                  </p>
                  <SalesChart
                    lines
                    series={analytics.series}
                    granularity={analytics.granularity}
                    channel={channel}
                  />
                </article>
                <RevenueMix key={analytics.as_of} analytics={analytics} />
                <ProductRanking analytics={analytics} />
                {dashboard && <OrderDistribution orders={dashboard.orders} />}
                <MetricCard
                  label="Gross Profit Margin"
                  value={formatNullablePercent(
                    financialReport?.summary.gross_profit_available
                      ? financialReport.summary.gross_margin_pct
                      : null
                  )}
                  icon={<CurrencyIcon />}
                  supportingText="Gross profit as a share of merchandise sales"
                />
              </div>
              <small className="dash-demo">
                Academic demonstration · historical data includes simulated transactions.
              </small>
            </section>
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
