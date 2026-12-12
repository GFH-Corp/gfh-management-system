import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AdminReportsServiceError,
  fetchAdminPaymentLedger,
  fetchAdminSalesLedger,
} from '../services/adminReportsService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import type { AdminSalesChannel } from '../utils/adminModel.ts'
import {
  REPORT_EXPORT_MAX_ROWS,
  collectAllReportPages,
  formatCostStatusBadge,
  formatNullablePercent,
} from '../utils/adminReportsModel.ts'
import type {
  AdminPaymentLedgerResponse,
  AdminPaymentLedgerRow,
  AdminSalesLedgerResponse,
  AdminSalesLedgerRow,
  PaymentLedgerStatusFilter,
  SalesCostStatusFilter,
} from '../utils/adminReportsModel.ts'
import {
  formatManilaDateLabel,
  formatManilaDateTime,
  getManilaToday,
  resolveComparisonPeriod,
  resolveReportingPeriod,
  startOfManilaMonth,
  validateAnalyticsDateRange,
} from '../utils/businessDates.ts'
import type { ReportingPreset } from '../utils/businessDates.ts'
import { buildComparisonRows } from '../utils/periodComparison.ts'
import {
  MANAGEMENT_REPORT_DISCLAIMER,
  exportReportWorkbookToXlsx,
} from '../utils/reportExcelExport.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import DateRangeFilter from './components/DateRangeFilter.tsx'
import {
  AdminDataTable,
  type AdminDataColumn,
} from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import PeriodComparisonCard from './components/shared/PeriodComparisonCard.tsx'
import './styles/adminReports.css'

type ActiveTab = 'sales' | 'payments'

const PAGE_LIMIT = 25

function formatPaymentStatusBadge(status: string): {
  label: string
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
} {
  switch (status) {
    case 'confirmed':
      return { label: 'Confirmed', tone: 'success' }
    case 'pending':
      return { label: 'Pending', tone: 'warning' }
    case 'failed':
      return { label: 'Failed', tone: 'danger' }
    case 'refunded':
      return { label: 'Refunded', tone: 'info' }
    default:
      return { label: status, tone: 'neutral' }
  }
}

function formatPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'cash_in_store':
      return 'Cash in Store'
    case 'cash_on_delivery':
      return 'Cash on Delivery'
    case 'cash_on_pickup':
      return 'Cash on Pickup'
    default:
      return method
  }
}

function AdminSales() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [initialToday] = useState(() => getManilaToday())
  const [activeTab, setActiveTab] = useState<ActiveTab>('sales')

  const [preset, setPreset] = useState<ReportingPreset>('today')
  const [customStart, setCustomStart] = useState(() =>
    startOfManilaMonth(initialToday)
  )
  const [customEnd, setCustomEnd] = useState(() => initialToday)
  const [channel, setChannel] = useState<AdminSalesChannel>(null)
  const [compareEnabled, setCompareEnabled] = useState(false)

  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [costStatus, setCostStatus] = useState<SalesCostStatusFilter>('all')
  const [salesOffset, setSalesOffset] = useState(0)
  const [salesData, setSalesData] = useState<AdminSalesLedgerResponse | null>(
    null
  )
  const [prevSalesData, setPrevSalesData] =
    useState<AdminSalesLedgerResponse | null>(null)
  const [salesLoading, setSalesLoading] = useState(true)
  const [salesError, setSalesError] = useState('')

  const [paymentSearchInput, setPaymentSearchInput] = useState('')
  const [appliedPaymentSearch, setAppliedPaymentSearch] = useState('')
  const [paymentStatus, setPaymentStatus] =
    useState<PaymentLedgerStatusFilter>('all')
  const [paymentsOffset, setPaymentsOffset] = useState(0)
  const [paymentsData, setPaymentsData] =
    useState<AdminPaymentLedgerResponse | null>(null)
  const [prevPaymentsData, setPrevPaymentsData] =
    useState<AdminPaymentLedgerResponse | null>(null)
  const [paymentsLoading, setPaymentsLoading] = useState(false)
  const [paymentsError, setPaymentsError] = useState('')

  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [exportError, setExportError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const salesSeqRef = useRef(0)
  const paymentsSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const activePeriod = resolveReportingPeriod(preset, initialToday, {
    start: customStart,
    end: customEnd,
  })
  const rangeValidation = validateAnalyticsDateRange(
    activePeriod.start,
    activePeriod.end,
    initialToday
  )
  const comparisonPeriod = rangeValidation.ok
    ? resolveComparisonPeriod(preset, activePeriod.start, activePeriod.end)
    : null

  const handleSelectPreset = (next: ReportingPreset) => {
    if (next === 'custom' && preset !== 'custom') {
      setCustomStart(activePeriod.start)
      setCustomEnd(activePeriod.end)
    }
    setPreset(next)
    setSalesOffset(0)
    setPaymentsOffset(0)
  }

  const handleChangeChannel = (next: AdminSalesChannel) => {
    setChannel(next)
    setSalesOffset(0)
    setPaymentsOffset(0)
  }

  const loadSalesLedger = useCallback(async () => {
    if (!rangeValidation.ok) {
      setSalesData(null)
      setPrevSalesData(null)
      setSalesLoading(false)
      setSalesError('')
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++salesSeqRef.current
    setSalesLoading(true)
    setSalesError('')

    const compPeriod = compareEnabled
      ? resolveComparisonPeriod(preset, activePeriod.start, activePeriod.end)
      : null

    try {
      const [result, prevResult] = await Promise.all([
        fetchAdminSalesLedger({
          start: activePeriod.start,
          end: activePeriod.end,
          channel,
          search: appliedSearch || null,
          costStatus,
          limit: PAGE_LIMIT,
          offset: salesOffset,
        }),
        compPeriod
          ? fetchAdminSalesLedger({
              start: compPeriod.start,
              end: compPeriod.end,
              channel,
              search: appliedSearch || null,
              costStatus,
              limit: 1,
              offset: 0,
            }).catch(() => null)
          : Promise.resolve(null),
      ])
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          salesSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setSalesData(result)
      setPrevSalesData(prevResult)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          salesSeqRef.current,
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
      setSalesData(null)
      setPrevSalesData(null)
      setSalesError(
        err instanceof Error ? err.message : 'Unable to load sales ledger.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          salesSeqRef.current,
          reqSeq
        )
      ) {
        setSalesLoading(false)
      }
    }
  }, [
    activePeriod.end,
    activePeriod.start,
    admin.id,
    appliedSearch,
    channel,
    compareEnabled,
    costStatus,
    onAuthErrorRecheck,
    preset,
    rangeValidation.ok,
    salesOffset,
  ])

  const loadPaymentLedger = useCallback(async () => {
    if (!rangeValidation.ok) {
      setPaymentsData(null)
      setPrevPaymentsData(null)
      setPaymentsLoading(false)
      setPaymentsError('')
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++paymentsSeqRef.current
    setPaymentsLoading(true)
    setPaymentsError('')

    const compPeriod = compareEnabled
      ? resolveComparisonPeriod(preset, activePeriod.start, activePeriod.end)
      : null

    try {
      const [result, prevResult] = await Promise.all([
        fetchAdminPaymentLedger({
          start: activePeriod.start,
          end: activePeriod.end,
          channel,
          status: paymentStatus,
          search: appliedPaymentSearch || null,
          limit: PAGE_LIMIT,
          offset: paymentsOffset,
        }),
        compPeriod
          ? fetchAdminPaymentLedger({
              start: compPeriod.start,
              end: compPeriod.end,
              channel,
              status: paymentStatus,
              search: appliedPaymentSearch || null,
              limit: 1,
              offset: 0,
            }).catch(() => null)
          : Promise.resolve(null),
      ])
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          paymentsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setPaymentsData(result)
      setPrevPaymentsData(prevResult)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          paymentsSeqRef.current,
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
      setPaymentsData(null)
      setPrevPaymentsData(null)
      setPaymentsError(
        err instanceof Error ? err.message : 'Unable to load payment history.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          paymentsSeqRef.current,
          reqSeq
        )
      ) {
        setPaymentsLoading(false)
      }
    }
  }, [
    activePeriod.end,
    activePeriod.start,
    admin.id,
    appliedPaymentSearch,
    channel,
    compareEnabled,
    onAuthErrorRecheck,
    paymentStatus,
    paymentsOffset,
    preset,
    rangeValidation.ok,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      if (activeTab === 'sales') {
        void loadSalesLedger()
      } else {
        void loadPaymentLedger()
      }
    })
    return () => {
      active = false
    }
  }, [activeTab, loadPaymentLedger, loadSalesLedger])

  const handleExportSalesXlsx = async () => {
    if (!rangeValidation.ok) return
    setExporting(true)
    setExportError('')
    setExportMessage('')
    try {
      const collected = await collectAllReportPages({
        pageSize: 100,
        maxRows: REPORT_EXPORT_MAX_ROWS,
        fetchPage: async (limit, offset) => {
          const page = await fetchAdminSalesLedger({
            start: activePeriod.start,
            end: activePeriod.end,
            channel,
            search: appliedSearch || null,
            costStatus,
            limit,
            offset,
          })
          return { rows: page.sales, total_count: page.total_count }
        },
      })

      if (!collected.ok) {
        setExportError(
          `Export blocked: ${collected.totalCount.toLocaleString('en-PH')} matching rows exceed the ${collected.maxRows.toLocaleString('en-PH')}-row export cap. Narrow your date range or filters to export a complete dataset.`
        )
        return
      }

      const channelLabel =
        channel === 'online'
          ? 'Online'
          : channel === 'walk_in'
            ? 'Walk-in'
            : 'All Channels'

      await exportReportWorkbookToXlsx({
        fileName: `gfh-sales-ledger-${activePeriod.start}-to-${activePeriod.end}.xlsx`,
        sheets: [
          {
            name: 'Sales Ledger',
            title: 'GFH Corp — Sales & Transactions Ledger',
            metadata: [
              {
                label: 'Date Range (Asia/Manila)',
                value: `${activePeriod.start} to ${activePeriod.end}`,
              },
              { label: 'Channel', value: channelLabel },
              { label: 'Cost Status Filter', value: costStatus },
              { label: 'Search Filter', value: appliedSearch || 'None' },
              {
                label: 'Rows Exported',
                value: `${collected.rows.length} of ${collected.totalCount}`,
              },
            ],
            columns: [
              { header: 'Sale Ref', width: 20, value: (r) => r.sale_number },
              {
                header: 'Date (Manila)',
                width: 22,
                value: (r) => formatManilaDateTime(r.created_at),
              },
              {
                header: 'Channel',
                width: 12,
                value: (r) =>
                  r.sales_channel.startsWith('online') ? 'Online' : 'Walk-in',
              },
              {
                header: 'Order Ref',
                width: 18,
                value: (r) => r.order_number ?? '',
              },
              {
                header: 'Customer',
                width: 24,
                value: (r) => r.customer_name ?? 'Walk-in Customer',
              },
              {
                header: 'Operator / Cashier',
                width: 22,
                value: (r) =>
                  r.operator_name
                    ? r.operator_name_historical
                      ? `${r.operator_name} (historical)`
                      : r.operator_name
                    : '',
              },
              { header: 'Lines', width: 10, value: (r) => r.line_count },
              { header: 'Pieces', width: 10, value: (r) => r.pieces },
              {
                header: 'Merchandise (PHP)',
                width: 18,
                format: '#,##0.00',
                value: (r) => r.subtotal,
              },
              {
                header: 'Delivery Fee (PHP)',
                width: 18,
                format: '#,##0.00',
                value: (r) => r.delivery_fee,
              },
              {
                header: 'Sale Total (PHP)',
                width: 18,
                format: '#,##0.00',
                value: (r) => r.total,
              },
              {
                header: 'Confirmed Payments (PHP)',
                width: 22,
                format: '#,##0.00',
                value: (r) => r.confirmed_payment_amount,
              },
              {
                header: 'Cost Status',
                width: 14,
                value: (r) => formatCostStatusBadge(r.cost_status).label,
              },
              {
                header: 'COGS (PHP)',
                width: 16,
                format: '#,##0.00',
                value: (r) => r.cost_of_goods_sold,
              },
              {
                header: 'Gross Profit (PHP)',
                width: 18,
                format: '#,##0.00',
                value: (r) => r.gross_profit,
              },
              {
                header: 'Gross Margin (%)',
                width: 16,
                format: '0.00',
                value: (r) => r.gross_margin_pct,
              },
              {
                header: 'Review Flag',
                width: 14,
                value: (r) => (r.review_required ? 'Review Required' : 'OK'),
              },
            ],
            rows: collected.rows,
          },
        ],
      })
      setExportMessage(
        `Exported ${collected.rows.length.toLocaleString('en-PH')} sales transaction(s) to Excel (.xlsx).`
      )
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Unable to export sales ledger workbook.'
      )
    } finally {
      setExporting(false)
    }
  }

  const handleExportPaymentsXlsx = async () => {
    if (!rangeValidation.ok) return
    setExporting(true)
    setExportError('')
    setExportMessage('')
    try {
      const collected = await collectAllReportPages({
        pageSize: 100,
        maxRows: REPORT_EXPORT_MAX_ROWS,
        fetchPage: async (limit, offset) => {
          const page = await fetchAdminPaymentLedger({
            start: activePeriod.start,
            end: activePeriod.end,
            channel,
            status: paymentStatus,
            search: appliedPaymentSearch || null,
            limit,
            offset,
          })
          return { rows: page.payments, total_count: page.total_count }
        },
      })

      if (!collected.ok) {
        setExportError(
          `Export blocked: ${collected.totalCount.toLocaleString('en-PH')} matching payments exceed the ${collected.maxRows.toLocaleString('en-PH')}-row export cap. Narrow your date range or filters.`
        )
        return
      }

      await exportReportWorkbookToXlsx({
        fileName: `gfh-payment-history-${activePeriod.start}-to-${activePeriod.end}.xlsx`,
        sheets: [
          {
            name: 'Payment History',
            title: 'GFH Corp — Payment History Ledger',
            metadata: [
              {
                label: 'Date Range (Asia/Manila)',
                value: `${activePeriod.start} to ${activePeriod.end}`,
              },
              { label: 'Channel', value: channel ?? 'All Channels' },
              { label: 'Payment Status', value: paymentStatus },
              {
                label: 'Search Filter',
                value: appliedPaymentSearch || 'None',
              },
              {
                label: 'Rows Exported',
                value: `${collected.rows.length} of ${collected.totalCount}`,
              },
            ],
            columns: [
              {
                header: 'Payment Ref',
                width: 22,
                value: (r) => r.reference_number ?? r.id,
              },
              {
                header: 'Sale Ref',
                width: 20,
                value: (r) => r.sale_number ?? '',
              },
              {
                header: 'Order Ref',
                width: 18,
                value: (r) => r.order_number ?? '',
              },
              {
                header: 'Channel',
                width: 12,
                value: (r) =>
                  r.channel === 'online' ? 'Online' : 'Walk-in',
              },
              {
                header: 'Customer',
                width: 24,
                value: (r) => r.customer_name ?? 'Walk-in Customer',
              },
              {
                header: 'Method',
                width: 18,
                value: (r) => formatPaymentMethodLabel(r.payment_method),
              },
              {
                header: 'Status',
                width: 14,
                value: (r) => formatPaymentStatusBadge(r.payment_status).label,
              },
              {
                header: 'Amount (PHP)',
                width: 16,
                format: '#,##0.00',
                value: (r) => r.amount,
              },
              {
                header: 'Effective Date (Manila)',
                width: 22,
                value: (r) => formatManilaDateTime(r.effective_at),
              },
            ],
            rows: collected.rows,
          },
        ],
      })
      setExportMessage(
        `Exported ${collected.rows.length.toLocaleString('en-PH')} payment record(s) to Excel (.xlsx).`
      )
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Unable to export payment history workbook.'
      )
    } finally {
      setExporting(false)
    }
  }

  const salesColumns: AdminDataColumn<AdminSalesLedgerRow>[] = [
    {
      key: 'sale',
      header: 'Sale Reference',
      render: (row) => (
        <div>
          <Link to={`/admin/sales/${row.id}`} className="adm67-link adm67-mono">
            {row.sale_number}
          </Link>
          <span className="adm67-subtext">
            {formatManilaDateTime(row.created_at)}
          </span>
        </div>
      ),
    },
    {
      key: 'channel',
      header: 'Channel & Source',
      render: (row) => {
        const isOnline = row.sales_channel.startsWith('online')
        return (
          <div>
            <AdminStatusPill
              label={isOnline ? 'Online' : 'Walk-in POS'}
              tone={isOnline ? 'info' : 'success'}
            />
            <span className="adm67-subtext">
              {isOnline && row.order_id ? (
                <Link
                  to={`/admin/orders/${row.order_id}`}
                  className="adm67-link adm67-mono"
                >
                  {row.order_number ?? 'View Order'}
                </Link>
              ) : (
                <Link to={`/admin/pos/receipts/${row.id}`} className="adm67-link">
                  POS Receipt
                </Link>
              )}
            </span>
          </div>
        )
      },
    },
    {
      key: 'customer',
      header: 'Customer / Operator',
      render: (row) => (
        <div>
          <strong>{row.customer_name ?? 'Walk-in Customer'}</strong>
          <span className="adm67-subtext">
            {row.operator_name
              ? `By ${row.operator_name}${row.operator_name_historical ? ' (historical)' : ''}`
              : 'Online checkout'}
          </span>
        </div>
      ),
    },
    {
      key: 'merchandise',
      header: 'Merchandise & Fee',
      render: (row) => (
        <div>
          <strong>{formatPhpCurrency(row.subtotal)}</strong>
          <span className="adm67-subtext">
            {row.delivery_fee > 0
              ? `Delivery fee: ${formatPhpCurrency(row.delivery_fee)}`
              : `${row.pieces.toLocaleString('en-PH')} pcs (${row.line_count} ${row.line_count === 1 ? 'line' : 'lines'})`}
          </span>
        </div>
      ),
    },
    {
      key: 'payments',
      header: 'Confirmed Payment',
      render: (row) => (
        <div>
          <strong>{formatPhpCurrency(row.confirmed_payment_amount)}</strong>
          {row.review_required && (
            <span className="adm67-subtext">
              <AdminStatusPill label="Review Required" tone="danger" />
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'cost',
      header: 'Cost & Gross Profit',
      render: (row) => {
        const badge = formatCostStatusBadge(row.cost_status)
        return (
          <div>
            <AdminStatusPill label={badge.label} tone={badge.tone} />
            <span className="adm67-subtext">
              {row.gross_profit !== null
                ? `GP: ${formatPhpCurrency(row.gross_profit)} (${formatNullablePercent(row.gross_margin_pct)})`
                : 'GP unavailable'}
            </span>
          </div>
        )
      },
    },
    {
      key: 'actions',
      header: 'Details',
      hideInPrint: true,
      render: (row) => (
        <Link to={`/admin/sales/${row.id}`} className="adm67-link">
          Inspect
        </Link>
      ),
    },
  ]

  const paymentColumns: AdminDataColumn<AdminPaymentLedgerRow>[] = [
    {
      key: 'ref',
      header: 'Payment Ref',
      render: (row) => (
        <div>
          <span className="adm67-mono">
            {row.reference_number ?? row.id.slice(0, 8)}
          </span>
          <span className="adm67-subtext">
            {formatManilaDateTime(row.effective_at)}
          </span>
        </div>
      ),
    },
    {
      key: 'sale',
      header: 'Sale / Source',
      render: (row) => {
        const targetSaleId = row.sale_id ?? row.transaction_id
        const isOnline = row.channel === 'online'
        const channelLabel =
          row.channel === 'online'
            ? 'Online'
            : row.channel === 'walk_in'
              ? 'Walk-in POS'
              : row.channel || 'Unknown'
        return (
          <div>
            {targetSaleId ? (
              <Link
                to={`/admin/sales/${targetSaleId}`}
                className="adm67-link adm67-mono"
              >
                {row.sale_number ?? 'View Sale'}
              </Link>
            ) : (
              <span className="adm67-mono">{row.sale_number ?? '—'}</span>
            )}
            <span className="adm67-subtext">
              {channelLabel}
              {isOnline && row.order_id && row.order_number ? (
                <>
                  {' · '}
                  <Link
                    to={`/admin/orders/${row.order_id}`}
                    className="adm67-link adm67-mono"
                  >
                    {row.order_number}
                  </Link>
                </>
              ) : row.order_number ? (
                ` · ${row.order_number}`
              ) : null}
            </span>
          </div>
        )
      },
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (row) => (
        <strong>{row.customer_name ?? 'Walk-in Customer'}</strong>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (row) => formatPaymentMethodLabel(row.payment_method),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const b = formatPaymentStatusBadge(row.payment_status)
        return <AdminStatusPill label={b.label} tone={b.tone} />
      },
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (row) => <strong>{formatPhpCurrency(row.amount)}</strong>,
    },
  ]

  const summary = salesData?.summary

  return (
    <div className="adm67-page adm67-print-landscape">
      <div className="adm67-print-meta">
        <strong>
          GFH Corp —{' '}
          {activeTab === 'sales'
            ? 'Sales & Transactions Ledger'
            : 'Payment History Ledger'}
        </strong>
        <div>
          Period (Asia/Manila): {formatManilaDateLabel(activePeriod.start)} –{' '}
          {formatManilaDateLabel(activePeriod.end)} · Channel:{' '}
          {channel === 'online'
            ? 'Online'
            : channel === 'walk_in'
              ? 'Walk-in'
              : 'All Channels'}
          {activeTab === 'sales'
            ? ` · Cost Status: ${costStatus}`
            : ` · Payment Status: ${paymentStatus}`}
        </div>
        <div>{MANAGEMENT_REPORT_DISCLAIMER}</div>
      </div>

      <section className="admin-welcome-banner adm67-no-print">
        <div className="admin-welcome-copy">
          <h1>Sales &amp; Transactions</h1>
          <p>
            Combined online and walk-in wholesale transaction ledger with
            payment reconciliation and acquisition cost visibility.
          </p>
        </div>
        <div className="adm67-actions-bar adm67-no-print">
          <button
            type="button"
            className="admin-btn"
            onClick={() => window.print()}
          >
            Print / PDF
          </button>
          <button
            type="button"
            className="admin-btn primary"
            disabled={exporting || !rangeValidation.ok}
            onClick={() =>
              void (activeTab === 'sales'
                ? handleExportSalesXlsx()
                : handleExportPaymentsXlsx())
            }
          >
            {exporting ? 'Exporting .xlsx...' : 'Export Excel (.xlsx)'}
          </button>
        </div>
      </section>

      {exportMessage && (
        <div className="adm67-banner info adm67-no-print" role="status">
          {exportMessage}
        </div>
      )}
      {exportError && (
        <div className="adm67-banner danger adm67-no-print" role="alert">
          {exportError}
        </div>
      )}

      <div className="adm67-no-print">
        <DateRangeFilter
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          todayManila={initialToday}
          activeStart={activePeriod.start}
          activeEnd={activePeriod.end}
          showCompare
          compareEnabled={compareEnabled}
          comparisonLabel={comparisonPeriod?.label ?? 'Prior period'}
          comparisonStart={comparisonPeriod?.start ?? activePeriod.start}
          comparisonEnd={comparisonPeriod?.end ?? activePeriod.end}
          channel={channel}
          rangeError={rangeValidation.ok ? '' : rangeValidation.message}
          onSelectPreset={handleSelectPreset}
          onChangeCustomStart={(v) => {
            setCustomStart(v)
            setSalesOffset(0)
            setPaymentsOffset(0)
          }}
          onChangeCustomEnd={(v) => {
            setCustomEnd(v)
            setSalesOffset(0)
            setPaymentsOffset(0)
          }}
          onChangeChannel={handleChangeChannel}
          onToggleCompare={setCompareEnabled}
        />
      </div>

      <div className="adm67-tabs" role="tablist" aria-label="Sales views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sales'}
          className={`adm67-tab-btn ${activeTab === 'sales' ? 'active' : ''}`}
          onClick={() => setActiveTab('sales')}
        >
          Sales Ledger
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'payments'}
          className={`adm67-tab-btn ${activeTab === 'payments' ? 'active' : ''}`}
          onClick={() => setActiveTab('payments')}
        >
          Payment History
        </button>
      </div>

      {activeTab === 'sales' ? (
        <>
          {summary && (
            <div className="adm67-kpi-grid">
              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Merchandise Sales</span>
                <span className="adm67-kpi-value">
                  {formatPhpCurrency(summary.merchandise_sales)}
                </span>
                <span className="adm67-kpi-sub">
                  Online: {formatPhpCurrency(summary.online_sales)} · Walk-in:{' '}
                  {formatPhpCurrency(summary.walk_in_sales)}
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">
                  Delivery Fees (Separate)
                </span>
                <span className="adm67-kpi-value">
                  {formatPhpCurrency(summary.delivery_fees)}
                </span>
                <span className="adm67-kpi-sub">
                  {summary.transactions.toLocaleString('en-PH')} transactions ·{' '}
                  {summary.pieces_sold.toLocaleString('en-PH')} pieces sold
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Confirmed Payments</span>
                <span className="adm67-kpi-value">
                  {formatPhpCurrency(summary.confirmed_payments_for_sales)}
                </span>
                <span className="adm67-kpi-sub">
                  Actual cash confirmed (merchandise + delivery fees)
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Gross Profit</span>
                <span
                  className={`adm67-kpi-value ${!summary.gross_profit_available ? 'muted' : ''}`}
                >
                  {summary.gross_profit_available &&
                  summary.gross_profit !== null
                    ? formatPhpCurrency(summary.gross_profit)
                    : 'Unavailable — incomplete cost records'}
                </span>
                <span className="adm67-kpi-sub">
                  {summary.gross_profit_available
                    ? `COGS: ${formatPhpCurrency(summary.cost_of_goods_sold ?? 0)} · Margin: ${formatNullablePercent(summary.gross_margin_pct)}`
                    : `Cost coverage: ${formatNullablePercent(summary.cost_coverage_pct)} · Fully costed subset GP: ${
                        summary.fully_costed_gross_profit !== null
                          ? `${formatPhpCurrency(summary.fully_costed_gross_profit)} (${formatNullablePercent(summary.fully_costed_margin_pct)})`
                          : 'Unavailable'
                      }`}
                </span>
              </div>
            </div>
          )}

          {summary && summary.review_required_sales > 0 && (
            <div className="adm67-banner warning" role="status">
              <strong>Reconciliation Notice:</strong>{' '}
              {summary.review_required_sales} transaction(s) in this filtered
              view require financial or stock-allocation review. Filter by
              &ldquo;Review Required&rdquo; to inspect them.
            </div>
          )}

          {compareEnabled && comparisonPeriod && summary && (
            <PeriodComparisonCard
              title="Sales Ledger Period Comparison"
              activeStart={activePeriod.start}
              activeEnd={activePeriod.end}
              comparisonLabel={comparisonPeriod.label}
              comparisonStart={comparisonPeriod.start}
              comparisonEnd={comparisonPeriod.end}
              loading={salesLoading && !prevSalesData}
              rows={
                prevSalesData
                  ? buildComparisonRows([
                      {
                        key: 'merchandise_sales',
                        label: 'Merchandise Sales',
                        current: summary.merchandise_sales,
                        previous: prevSalesData.summary.merchandise_sales,
                        format: 'currency',
                      },
                      {
                        key: 'delivery_fees',
                        label: 'Delivery Fees (Separate)',
                        current: summary.delivery_fees,
                        previous: prevSalesData.summary.delivery_fees,
                        format: 'currency',
                      },
                      {
                        key: 'confirmed_payments',
                        label: 'Confirmed Payments',
                        current: summary.confirmed_payments_for_sales,
                        previous:
                          prevSalesData.summary.confirmed_payments_for_sales,
                        format: 'currency',
                      },
                      {
                        key: 'gross_profit',
                        label: 'Gross Profit',
                        current: summary.gross_profit_available
                          ? summary.gross_profit
                          : null,
                        previous: prevSalesData.summary.gross_profit_available
                          ? prevSalesData.summary.gross_profit
                          : null,
                        format: 'currency',
                        unavailableLabel:
                          'Unavailable — incomplete cost records',
                      },
                      {
                        key: 'transactions',
                        label: 'Completed Transactions',
                        current: summary.transactions,
                        previous: prevSalesData.summary.transactions,
                        format: 'integer',
                      },
                      {
                        key: 'pieces_sold',
                        label: 'Pieces Sold',
                        current: summary.pieces_sold,
                        previous: prevSalesData.summary.pieces_sold,
                        format: 'integer',
                      },
                    ])
                  : []
              }
            />
          )}

          <div className="adm67-no-print">
            <AdminFilterBar
              onSubmit={() => {
                setAppliedSearch(searchInput.trim())
                setSalesOffset(0)
              }}
              onReset={() => {
                setSearchInput('')
                setAppliedSearch('')
                setCostStatus('all')
                setSalesOffset(0)
              }}
            >
              <label className="adm64-filter-field search">
                <span>Search sales</span>
                <input
                  type="search"
                  className="adm64-input"
                  placeholder="Sale ref, order ref, payment ref, customer, or product..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </label>

              <label className="adm64-filter-field">
                <span>Acquisition Cost Status</span>
                <select
                  className="adm64-select"
                  value={costStatus}
                  onChange={(e) => {
                    setCostStatus(e.target.value as SalesCostStatusFilter)
                    setSalesOffset(0)
                  }}
                >
                  <option value="all">All cost statuses</option>
                  <option value="known">Known cost</option>
                  <option value="partial">Partial cost</option>
                  <option value="unknown">Unknown cost</option>
                  <option value="review_required">Review required</option>
                </select>
              </label>
            </AdminFilterBar>
          </div>

          <AdminDataTable
            columns={salesColumns}
            rows={salesData?.sales ?? []}
            rowKey={(r) => r.id}
            loading={salesLoading}
            error={salesError}
            onRetry={() => void loadSalesLedger()}
            emptyTitle="No sales transactions found"
            emptyMessage="No completed online or walk-in sales match the selected date range and filters."
            totalCount={salesData?.total_count ?? 0}
            limit={PAGE_LIMIT}
            offset={salesOffset}
            onPageChange={setSalesOffset}
          />
        </>
      ) : (
        <>
          {paymentsData && (
            <div className="adm67-kpi-grid">
              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Confirmed Payments</span>
                <span className="adm67-kpi-value">
                  {formatPhpCurrency(paymentsData.confirmed_amount)}
                </span>
                <span className="adm67-kpi-sub">
                  {paymentsData.confirmed_count.toLocaleString('en-PH')}{' '}
                  confirmed payment(s)
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Total Payment Records</span>
                <span className="adm67-kpi-value">
                  {paymentsData.total_count.toLocaleString('en-PH')}
                </span>
                <span className="adm67-kpi-sub">
                  Filtered by selected Manila date range and status
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Reconciliation Flags</span>
                <span className="adm67-kpi-value">
                  {paymentsData.review_required_count.toLocaleString('en-PH')}
                </span>
                <span className="adm67-kpi-sub">
                  {paymentsData.review_required_count > 0
                    ? 'Payment record(s) linked to sales requiring review'
                    : 'No reconciliation anomalies flagged'}
                </span>
              </div>
            </div>
          )}

          {compareEnabled && comparisonPeriod && paymentsData && (
            <PeriodComparisonCard
              title="Payment History Period Comparison"
              activeStart={activePeriod.start}
              activeEnd={activePeriod.end}
              comparisonLabel={comparisonPeriod.label}
              comparisonStart={comparisonPeriod.start}
              comparisonEnd={comparisonPeriod.end}
              loading={paymentsLoading && !prevPaymentsData}
              rows={
                prevPaymentsData
                  ? buildComparisonRows([
                      {
                        key: 'confirmed_amount',
                        label: 'Confirmed Payments',
                        current: paymentsData.confirmed_amount,
                        previous: prevPaymentsData.confirmed_amount,
                        format: 'currency',
                      },
                      {
                        key: 'confirmed_count',
                        label: 'Confirmed Payment Count',
                        current: paymentsData.confirmed_count,
                        previous: prevPaymentsData.confirmed_count,
                        format: 'integer',
                      },
                      {
                        key: 'total_count',
                        label: 'Total Payment Records',
                        current: paymentsData.total_count,
                        previous: prevPaymentsData.total_count,
                        format: 'integer',
                      },
                      {
                        key: 'review_required_count',
                        label: 'Reconciliation Flags',
                        current: paymentsData.review_required_count,
                        previous: prevPaymentsData.review_required_count,
                        format: 'integer',
                      },
                    ])
                  : []
              }
            />
          )}

          <div className="adm67-no-print">
            <AdminFilterBar
              onSubmit={() => {
                setAppliedPaymentSearch(paymentSearchInput.trim())
                setPaymentsOffset(0)
              }}
              onReset={() => {
                setPaymentSearchInput('')
                setAppliedPaymentSearch('')
                setPaymentStatus('all')
                setPaymentsOffset(0)
              }}
            >
              <label className="adm64-filter-field search">
                <span>Search payments</span>
                <input
                  type="search"
                  className="adm64-input"
                  placeholder="Payment ref, sale ref, order ref, or customer..."
                  value={paymentSearchInput}
                  onChange={(e) => setPaymentSearchInput(e.target.value)}
                />
              </label>

              <label className="adm64-filter-field">
                <span>Payment Status</span>
                <select
                  className="adm64-select"
                  value={paymentStatus}
                  onChange={(e) => {
                    setPaymentStatus(
                      e.target.value as PaymentLedgerStatusFilter
                    )
                    setPaymentsOffset(0)
                  }}
                >
                  <option value="all">All statuses</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                  <option value="refunded">Refunded</option>
                </select>
              </label>
            </AdminFilterBar>
          </div>

          <AdminDataTable
            columns={paymentColumns}
            rows={paymentsData?.payments ?? []}
            rowKey={(r) => r.id}
            loading={paymentsLoading}
            error={paymentsError}
            onRetry={() => void loadPaymentLedger()}
            emptyTitle="No payment records found"
            emptyMessage="No payment records match the selected date range and filters."
            totalCount={paymentsData?.total_count ?? 0}
            limit={PAGE_LIMIT}
            offset={paymentsOffset}
            onPageChange={setPaymentsOffset}
          />
        </>
      )}

      <p className="adm67-disclaimer">{MANAGEMENT_REPORT_DISCLAIMER}</p>
    </div>
  )
}

export default AdminSales
