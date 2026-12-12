import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchAdminSupplierList } from '../services/adminPurchasingService.ts'
import {
  AdminReportsServiceError,
  fetchAdminFinancialReport,
  fetchAdminInventoryCostReport,
  fetchAdminReceivingReport,
} from '../services/adminReportsService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  computeChannelBreakdown,
  formatPhpCurrency,
} from '../utils/adminModel.ts'
import type { AdminSalesChannel } from '../utils/adminModel.ts'
import type { AdminSupplierRow } from '../utils/adminPurchasingModel.ts'
import {
  REPORT_EXPORT_MAX_ROWS,
  collectAllReportPages,
  formatNullablePercent,
} from '../utils/adminReportsModel.ts'
import type {
  AdminFinancialReportResponse,
  AdminInventoryCostBatchRow,
  AdminInventoryCostReportResponse,
  AdminReceivingReportResponse,
  AdminReceivingReportRow,
  InventoryCostStatusFilter,
} from '../utils/adminReportsModel.ts'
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
import { buildComparisonRows } from '../utils/periodComparison.ts'
import {
  MANAGEMENT_REPORT_DISCLAIMER,
  exportReportWorkbookToXlsx,
} from '../utils/reportExcelExport.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import DateRangeFilter from './components/DateRangeFilter.tsx'
import SalesChart from './components/SalesChart.tsx'
import {
  AdminDataTable,
  type AdminDataColumn,
} from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import PeriodComparisonCard from './components/shared/PeriodComparisonCard.tsx'
import './styles/adminReports.css'

type ReportTab = 'sales' | 'financial' | 'inventory' | 'purchasing'

const PAGE_LIMIT = 25

function AdminReports() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [initialToday] = useState(() => getManilaToday())
  const [activeTab, setActiveTab] = useState<ReportTab>('sales')

  const [preset, setPreset] = useState<ReportingPreset>('today')
  const [customStart, setCustomStart] = useState(() =>
    startOfManilaMonth(initialToday)
  )
  const [customEnd, setCustomEnd] = useState(() => initialToday)
  const [channel, setChannel] = useState<AdminSalesChannel>(null)
  const [compareEnabled, setCompareEnabled] = useState(true)
  const [topMode, setTopMode] = useState<'revenue' | 'pieces'>('revenue')

  const [financial, setFinancial] =
    useState<AdminFinancialReportResponse | null>(null)
  const [prevFinancial, setPrevFinancial] =
    useState<AdminFinancialReportResponse | null>(null)
  const [financialLoading, setFinancialLoading] = useState(true)
  const [financialError, setFinancialError] = useState('')

  const [invSearchInput, setInvSearchInput] = useState('')
  const [invAppliedSearch, setInvAppliedSearch] = useState('')
  const [invStatus, setInvStatus] = useState<InventoryCostStatusFilter>('all')
  const [invOffset, setInvOffset] = useState(0)
  const [inventoryData, setInventoryData] =
    useState<AdminInventoryCostReportResponse | null>(null)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState('')

  const [suppliers, setSuppliers] = useState<AdminSupplierRow[]>([])
  const [recSupplierId, setRecSupplierId] = useState('')
  const [recSearchInput, setRecSearchInput] = useState('')
  const [recAppliedSearch, setRecAppliedSearch] = useState('')
  const [recOffset, setRecOffset] = useState(0)
  const [receivingData, setReceivingData] =
    useState<AdminReceivingReportResponse | null>(null)
  const [prevReceivingData, setPrevReceivingData] =
    useState<AdminReceivingReportResponse | null>(null)
  const [receivingLoading, setReceivingLoading] = useState(false)
  const [receivingError, setReceivingError] = useState('')

  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [exportError, setExportError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const finSeqRef = useRef(0)
  const invSeqRef = useRef(0)
  const recSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  useEffect(() => {
    let mounted = true
    void fetchAdminSupplierList({ status: 'all', limit: 100, offset: 0 })
      .then((res) => {
        if (mounted) setSuppliers(res.suppliers)
      })
      .catch(() => undefined)
    return () => {
      mounted = false
    }
  }, [])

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
    setRecOffset(0)
  }

  const loadFinancial = useCallback(async () => {
    if (!rangeValidation.ok) {
      setFinancial(null)
      setPrevFinancial(null)
      setFinancialLoading(false)
      setFinancialError('')
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++finSeqRef.current
    setFinancialLoading(true)
    setFinancialError('')

    const compPeriod = compareEnabled
      ? resolveComparisonPeriod(preset, activePeriod.start, activePeriod.end)
      : null

    try {
      const [curr, prev] = await Promise.all([
        fetchAdminFinancialReport({
          start: activePeriod.start,
          end: activePeriod.end,
          channel,
        }),
        compPeriod
          ? fetchAdminFinancialReport({
              start: compPeriod.start,
              end: compPeriod.end,
              channel,
            }).catch(() => null)
          : Promise.resolve(null),
      ])

      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          finSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setFinancial(curr)
      setPrevFinancial(prev)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          finSeqRef.current,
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
      setFinancial(null)
      setPrevFinancial(null)
      setFinancialError(
        err instanceof Error
          ? err.message
          : 'Unable to load financial performance report.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          finSeqRef.current,
          reqSeq
        )
      ) {
        setFinancialLoading(false)
      }
    }
  }, [
    activePeriod.end,
    activePeriod.start,
    admin.id,
    channel,
    compareEnabled,
    onAuthErrorRecheck,
    preset,
    rangeValidation.ok,
  ])

  const loadInventory = useCallback(async () => {
    const requestAdminId = admin.id
    const reqSeq = ++invSeqRef.current
    setInventoryLoading(true)
    setInventoryError('')
    try {
      const res = await fetchAdminInventoryCostReport({
        search: invAppliedSearch || null,
        status: invStatus,
        limit: PAGE_LIMIT,
        offset: invOffset,
      })
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          invSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setInventoryData(res)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          invSeqRef.current,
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
      setInventoryData(null)
      setInventoryError(
        err instanceof Error
          ? err.message
          : 'Unable to load inventory valuation report.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          invSeqRef.current,
          reqSeq
        )
      ) {
        setInventoryLoading(false)
      }
    }
  }, [admin.id, invAppliedSearch, invOffset, invStatus, onAuthErrorRecheck])

  const loadReceiving = useCallback(async () => {
    if (!rangeValidation.ok) {
      setReceivingData(null)
      setPrevReceivingData(null)
      setReceivingLoading(false)
      setReceivingError('')
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++recSeqRef.current
    setReceivingLoading(true)
    setReceivingError('')

    const compPeriod = compareEnabled
      ? resolveComparisonPeriod(preset, activePeriod.start, activePeriod.end)
      : null

    try {
      const [res, prevRes] = await Promise.all([
        fetchAdminReceivingReport({
          start: activePeriod.start,
          end: activePeriod.end,
          supplierId: recSupplierId || null,
          search: recAppliedSearch || null,
          limit: PAGE_LIMIT,
          offset: recOffset,
        }),
        compPeriod
          ? fetchAdminReceivingReport({
              start: compPeriod.start,
              end: compPeriod.end,
              supplierId: recSupplierId || null,
              search: recAppliedSearch || null,
              limit: 1,
              offset: 0,
            }).catch(() => null)
          : Promise.resolve(null),
      ])
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          recSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setReceivingData(res)
      setPrevReceivingData(prevRes)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          recSeqRef.current,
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
      setReceivingData(null)
      setPrevReceivingData(null)
      setReceivingError(
        err instanceof Error
          ? err.message
          : 'Unable to load purchasing & receiving report.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          recSeqRef.current,
          reqSeq
        )
      ) {
        setReceivingLoading(false)
      }
    }
  }, [
    activePeriod.end,
    activePeriod.start,
    admin.id,
    compareEnabled,
    onAuthErrorRecheck,
    preset,
    rangeValidation.ok,
    recAppliedSearch,
    recOffset,
    recSupplierId,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      if (activeTab === 'sales' || activeTab === 'financial') {
        void loadFinancial()
      } else if (activeTab === 'inventory') {
        void loadInventory()
      } else if (activeTab === 'purchasing') {
        void loadReceiving()
      }
    })
    return () => {
      active = false
    }
  }, [activeTab, loadFinancial, loadInventory, loadReceiving])

  const handleExportCurrentTab = async () => {
    setExporting(true)
    setExportError('')
    setExportMessage('')
    try {
      if (activeTab === 'sales' || activeTab === 'financial') {
        if (!financial) {
          setExportError('No financial report data loaded to export.')
          return
        }
        const s = financial.summary
        const channelLabel =
          channel === 'online'
            ? 'Online'
            : channel === 'walk_in'
              ? 'Walk-in'
              : 'All Channels'

        await exportReportWorkbookToXlsx({
          fileName: `gfh-financial-sales-report-${activePeriod.start}-to-${activePeriod.end}.xlsx`,
          sheets: [
            {
              name: 'Financial Summary',
              title: 'GFH Corp — Sales & Financial Performance Summary',
              metadata: [
                {
                  label: 'Period (Asia/Manila)',
                  value: `${activePeriod.start} to ${activePeriod.end}`,
                },
                { label: 'Channel', value: channelLabel },
                { label: 'Granularity', value: financial.granularity },
              ],
              columns: [
                { header: 'Metric', width: 34, value: (r) => r.metric },
                { header: 'Value', width: 24, value: (r) => r.value },
                { header: 'Notes', width: 46, value: (r) => r.note },
              ],
              rows: [
                {
                  metric: 'Merchandise Sales (PHP)',
                  value: s.merchandise_sales,
                  note: `Online: ₱${s.online_sales.toFixed(2)} | Walk-in: ₱${s.walk_in_sales.toFixed(2)}`,
                },
                {
                  metric: 'Delivery Fees (PHP)',
                  value: s.delivery_fees,
                  note: 'Tracked separately from merchandise revenue',
                },
                {
                  metric: 'Confirmed Payments (PHP)',
                  value: financial.confirmed_payments,
                  note: 'Actual confirmed cash payments received',
                },
                {
                  metric: 'Completed Transactions',
                  value: s.transactions,
                  note: `${s.pieces_sold} total pieces sold`,
                },
                {
                  metric: 'Cost Coverage (%)',
                  value: s.cost_coverage_pct,
                  note: `${s.known_cost_pieces} known-cost pcs / ${s.unknown_cost_pieces} unknown-cost pcs`,
                },
                {
                  metric: 'Overall COGS (PHP)',
                  value: s.cost_of_goods_sold,
                  note: s.gross_profit_available
                    ? 'Complete cost coverage'
                    : 'Unavailable — incomplete cost records',
                },
                {
                  metric: 'Overall Gross Profit (PHP)',
                  value: s.gross_profit,
                  note: s.gross_profit_available
                    ? `Margin: ${formatNullablePercent(s.gross_margin_pct)}`
                    : 'Unavailable — incomplete cost records',
                },
                {
                  metric: 'Fully Costed Subset Merchandise (PHP)',
                  value: s.fully_costed_merchandise,
                  note: `${s.fully_costed_sales} fully costed sale(s)`,
                },
                {
                  metric: 'Fully Costed Subset COGS (PHP)',
                  value: s.fully_costed_cogs,
                  note: 'Applies only to fully costed transactions',
                },
                {
                  metric: 'Fully Costed Subset Gross Profit (PHP)',
                  value: s.fully_costed_gross_profit,
                  note: `Margin: ${formatNullablePercent(s.fully_costed_margin_pct)}`,
                },
                {
                  metric: 'Net Profit',
                  value: 'Unavailable',
                  note: 'Operating expenses are not tracked in this ledger',
                },
              ],
            },
            {
              name: 'Trend Series',
              title: 'GFH Corp — Sales Performance Series',
              metadata: [
                {
                  label: 'Period (Asia/Manila)',
                  value: `${activePeriod.start} to ${activePeriod.end}`,
                },
                { label: 'Channel', value: channelLabel },
              ],
              columns: [
                { header: 'Bucket Date', width: 16, value: (r) => r.period_start },
                {
                  header: 'Online Sales (PHP)',
                  width: 18,
                  format: '#,##0.00',
                  value: (r) => r.online,
                },
                {
                  header: 'Walk-in Sales (PHP)',
                  width: 18,
                  format: '#,##0.00',
                  value: (r) => r.walk_in,
                },
                {
                  header: 'Total Merchandise (PHP)',
                  width: 22,
                  format: '#,##0.00',
                  value: (r) => r.online + r.walk_in,
                },
              ],
              rows: financial.series,
            },
            {
              name: 'Best Sellers',
              title: 'GFH Corp — Top Products by Revenue',
              metadata: [
                {
                  label: 'Period (Asia/Manila)',
                  value: `${activePeriod.start} to ${activePeriod.end}`,
                },
              ],
              columns: [
                { header: 'Product', width: 28, value: (r) => r.product_name },
                { header: 'Variant', width: 22, value: (r) => r.variant_name },
                { header: 'Brand', width: 18, value: (r) => r.brand_name },
                { header: 'Pieces Sold', width: 14, value: (r) => r.pieces },
                {
                  header: 'Merchandise Revenue (PHP)',
                  width: 24,
                  format: '#,##0.00',
                  value: (r) => r.revenue,
                },
              ],
              rows: financial.top_by_revenue,
            },
          ],
        })
        setExportMessage(
          'Exported Sales & Financial Performance workbook (.xlsx).'
        )
      } else if (activeTab === 'inventory') {
        const collected = await collectAllReportPages({
          pageSize: 100,
          maxRows: REPORT_EXPORT_MAX_ROWS,
          fetchPage: async (limit, offset) => {
            const page = await fetchAdminInventoryCostReport({
              search: invAppliedSearch || null,
              status: invStatus,
              limit,
              offset,
            })
            return { rows: page.batches, total_count: page.total_count }
          },
        })
        if (!collected.ok) {
          setExportError(
            `Export blocked: ${collected.totalCount.toLocaleString('en-PH')} batches exceed the ${collected.maxRows.toLocaleString('en-PH')}-row export cap.`
          )
          return
        }
        await exportReportWorkbookToXlsx({
          fileName: `gfh-inventory-valuation-${initialToday}.xlsx`,
          sheets: [
            {
              name: 'Inventory Valuation',
              title: 'GFH Corp — Inventory Valuation & Expiration Report',
              metadata: [
                { label: 'As Of (Asia/Manila)', value: initialToday },
                { label: 'Status Filter', value: invStatus },
                { label: 'Search', value: invAppliedSearch || 'None' },
                {
                  label: 'Valuation Basis',
                  value:
                    'Known physical stock acquisition cost basis (includes expired physical stock with known costs; not market or resale value).',
                },
              ],
              columns: [
                { header: 'Product', width: 26, value: (r) => r.product_name },
                { header: 'Variant', width: 20, value: (r) => r.variant_name },
                { header: 'SKU', width: 16, value: (r) => r.sku },
                { header: 'Batch', width: 18, value: (r) => r.batch_number },
                { header: 'Expiry', width: 14, value: (r) => r.expiration_date },
                { header: 'Expiry Status', width: 14, value: (r) => r.expiry_status },
                { header: 'On-Hand Pcs', width: 14, value: (r) => r.quantity_on_hand },
                { header: 'Reserved Pcs', width: 14, value: (r) => r.quantity_reserved },
                {
                  header: 'Available Unexpired',
                  width: 18,
                  value: (r) => r.available_unexpired,
                },
                { header: 'Expired Pcs', width: 14, value: (r) => r.expired_pieces },
                {
                  header: 'Cost Basis (PHP)',
                  width: 18,
                  format: '#,##0.00',
                  value: (r) => r.cost_basis,
                },
              ],
              rows: collected.rows,
            },
          ],
        })
        setExportMessage(
          `Exported ${collected.rows.length.toLocaleString('en-PH')} inventory batch row(s) to Excel (.xlsx).`
        )
      } else {
        if (!rangeValidation.ok) return
        const collected = await collectAllReportPages({
          pageSize: 100,
          maxRows: REPORT_EXPORT_MAX_ROWS,
          fetchPage: async (limit, offset) => {
            const page = await fetchAdminReceivingReport({
              start: activePeriod.start,
              end: activePeriod.end,
              supplierId: recSupplierId || null,
              search: recAppliedSearch || null,
              limit,
              offset,
            })
            return { rows: page.receipts, total_count: page.total_count }
          },
        })
        if (!collected.ok) {
          setExportError(
            `Export blocked: ${collected.totalCount.toLocaleString('en-PH')} receipts exceed the ${collected.maxRows.toLocaleString('en-PH')}-row export cap.`
          )
          return
        }
        await exportReportWorkbookToXlsx({
          fileName: `gfh-purchasing-receiving-${activePeriod.start}-to-${activePeriod.end}.xlsx`,
          sheets: [
            {
              name: 'Receiving Report',
              title: 'GFH Corp — Purchasing & Stock Receiving Report',
              metadata: [
                {
                  label: 'Receipt Date Range (Asia/Manila)',
                  value: `${activePeriod.start} to ${activePeriod.end}`,
                },
                {
                  label: 'Basis Notice',
                  value:
                    'Filtered by stock receipt date (not PO creation date). Received acquisition cost is not proof of supplier payment.',
                },
              ],
              columns: [
                {
                  header: 'Received At (Manila)',
                  width: 22,
                  value: (r) => formatManilaDateTime(r.received_at),
                },
                {
                  header: 'Receipt Number',
                  width: 20,
                  value: (r) => r.receipt_number,
                },
                {
                  header: 'PO Number',
                  width: 20,
                  value: (r) => r.purchase_order_number,
                },
                { header: 'Supplier', width: 24, value: (r) => r.supplier_name },
                {
                  header: 'Delivery Ref',
                  width: 18,
                  value: (r) => r.supplier_delivery_reference ?? '',
                },
                { header: 'Lines', width: 10, value: (r) => r.line_count },
                {
                  header: 'Received Pcs',
                  width: 14,
                  value: (r) => r.received_pieces,
                },
                {
                  header: 'Received Cost (PHP)',
                  width: 20,
                  format: '#,##0.00',
                  value: (r) => r.received_cost,
                },
                {
                  header: 'Received By',
                  width: 20,
                  value: (r) => r.received_by_name ?? '',
                },
              ],
              rows: collected.rows,
            },
          ],
        })
        setExportMessage(
          `Exported ${collected.rows.length.toLocaleString('en-PH')} stock receipt row(s) to Excel (.xlsx).`
        )
      }
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to export Excel workbook.'
      )
    } finally {
      setExporting(false)
    }
  }

  const inventoryColumns: AdminDataColumn<AdminInventoryCostBatchRow>[] = [
    {
      key: 'product',
      header: 'Product / Variant',
      render: (r) => (
        <div>
          <Link to={`/admin/inventory/${r.variant_id}`} className="adm67-link">
            {r.product_name}
          </Link>
          <span className="adm67-subtext">
            {r.variant_name}
            {r.size_label ? ` · ${r.size_label}` : ''} · {r.sku}
          </span>
        </div>
      ),
    },
    {
      key: 'batch',
      header: 'Batch & Expiry',
      render: (r) => (
        <div>
          <span className="adm67-mono">{r.batch_number}</span>
          <span className="adm67-subtext">
            Exp: {r.expiration_date} ·{' '}
            <AdminStatusPill
              label={r.expiry_status}
              tone={
                r.expiry_status === 'expired'
                  ? 'danger'
                  : r.expiry_status === 'expiring_soon'
                    ? 'warning'
                    : 'success'
              }
            />
          </span>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Stock Pieces',
      render: (r) => (
        <div>
          <strong>{r.quantity_on_hand.toLocaleString('en-PH')} on-hand</strong>
          <span className="adm67-subtext">
            {r.available_unexpired.toLocaleString('en-PH')} available ·{' '}
            {r.quantity_reserved.toLocaleString('en-PH')} reserved
            {r.expired_pieces > 0
              ? ` · ${r.expired_pieces.toLocaleString('en-PH')} expired`
              : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'cost',
      header: 'Acquisition Cost Basis',
      render: (r) => (
        <div>
          <strong>
            {r.cost_basis !== null
              ? formatPhpCurrency(r.cost_basis)
              : 'Unknown cost'}
          </strong>
          <span className="adm67-subtext">
            {r.purchase_unit_cost !== null && r.purchase_pieces_per_unit
              ? `${formatPhpCurrency(r.purchase_unit_cost)} / ${r.purchase_pieces_per_unit} pcs`
              : 'No purchase cost recorded'}
          </span>
        </div>
      ),
    },
  ]

  const receivingColumns: AdminDataColumn<AdminReceivingReportRow>[] = [
    {
      key: 'date',
      header: 'Receipt Date',
      render: (r) => (
        <div>
          <strong>{formatManilaDateTime(r.received_at)}</strong>
          <span className="adm67-subtext">
            {r.received_by_name ? `By ${r.received_by_name}` : 'Recorded'}
          </span>
        </div>
      ),
    },
    {
      key: 'receipt',
      header: 'Receipt & PO',
      render: (r) => (
        <div>
          <span className="adm67-mono">{r.receipt_number}</span>
          <span className="adm67-subtext">
            <Link
              to={`/admin/purchasing/${r.purchase_order_id}`}
              className="adm67-link adm67-mono"
            >
              {r.purchase_order_number}
            </Link>
          </span>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (r) => (
        <div>
          <strong>{r.supplier_name}</strong>
          {r.supplier_delivery_reference && (
            <span className="adm67-subtext">
              Ref: {r.supplier_delivery_reference}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Received Qty',
      render: (r) => (
        <div>
          <strong>{r.received_pieces.toLocaleString('en-PH')} pcs</strong>
          <span className="adm67-subtext">{r.line_count} line(s)</span>
        </div>
      ),
    },
    {
      key: 'cost',
      header: 'Received Cost',
      render: (r) => <strong>{formatPhpCurrency(r.received_cost)}</strong>,
    },
  ]

  const summary = financial?.summary
  const prevSummary = prevFinancial?.summary
  const channelSplit = summary
    ? computeChannelBreakdown(summary.online_sales, summary.walk_in_sales)
    : null
  const merchComp =
    summary && prevSummary
      ? computeMetricComparison(
          summary.merchandise_sales,
          prevSummary.merchandise_sales
        )
      : null
  const topList =
    topMode === 'revenue'
      ? (financial?.top_by_revenue ?? [])
      : (financial?.top_by_pieces ?? [])
  const activeTabLabel =
    activeTab === 'sales'
      ? 'Sales Performance'
      : activeTab === 'financial'
        ? 'Financial Performance'
        : activeTab === 'inventory'
          ? 'Inventory Valuation & Expiration'
          : 'Purchasing & Receiving'
  const activeChannelLabel =
    channel === 'online'
      ? 'Online'
      : channel === 'walk_in'
        ? 'Walk-in'
        : 'All Channels'

  return (
    <div className="adm67-page adm67-print-landscape">
      <div className="adm67-print-meta">
        <strong>GFH Corp — Reports &amp; Analytics</strong>
        <div>
          Report: {activeTabLabel} · Period (Asia/Manila):{' '}
          {formatManilaDateLabel(activePeriod.start)} –{' '}
          {formatManilaDateLabel(activePeriod.end)} · Channel:{' '}
          {activeChannelLabel}
        </div>
      </div>

      <section className="admin-welcome-banner adm67-no-print">
        <div className="admin-welcome-copy">
          <h1>Reports &amp; Analytics</h1>
          <p>
            Sales performance, financial profitability with cost-coverage
            transparency, inventory valuation, and purchasing receipts.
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
            disabled={exporting}
            onClick={() => void handleExportCurrentTab()}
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

      <div className="adm67-tabs" role="tablist" aria-label="Report categories">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sales'}
          className={`adm67-tab-btn ${activeTab === 'sales' ? 'active' : ''}`}
          onClick={() => setActiveTab('sales')}
        >
          Sales Performance
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'financial'}
          className={`adm67-tab-btn ${activeTab === 'financial' ? 'active' : ''}`}
          onClick={() => setActiveTab('financial')}
        >
          Financial Performance
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'inventory'}
          className={`adm67-tab-btn ${activeTab === 'inventory' ? 'active' : ''}`}
          onClick={() => setActiveTab('inventory')}
        >
          Inventory Valuation &amp; Expiration
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'purchasing'}
          className={`adm67-tab-btn ${activeTab === 'purchasing' ? 'active' : ''}`}
          onClick={() => setActiveTab('purchasing')}
        >
          Purchasing &amp; Receiving
        </button>
      </div>

      {activeTab !== 'inventory' && (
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
            onChangeCustomStart={setCustomStart}
            onChangeCustomEnd={setCustomEnd}
            onChangeChannel={setChannel}
            onToggleCompare={setCompareEnabled}
          />
        </div>
      )}

      {(activeTab === 'sales' || activeTab === 'financial') &&
        (financialLoading ? (
          <div className="admin-card">
            <div className="admin-state-box" role="status">
              <strong>Loading reporting metrics...</strong>
              <span>Aggregating Manila-timezone sales and cost records.</span>
            </div>
          </div>
        ) : financialError ? (
          <div className="admin-error-box" role="alert">
            <span>{financialError}</span>
            <button
              type="button"
              className="admin-btn"
              onClick={() => void loadFinancial()}
            >
              Retry
            </button>
          </div>
        ) : financial && summary ? (
          activeTab === 'sales' ? (
            <>
              <div className="adm67-kpi-grid">
                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">Merchandise Sales</span>
                  <span className="adm67-kpi-value">
                    {formatPhpCurrency(summary.merchandise_sales)}
                  </span>
                  <span className="adm67-kpi-sub">
                    {merchComp
                      ? merchComp.summaryText
                      : `Online: ${formatPhpCurrency(summary.online_sales)} · Walk-in: ${formatPhpCurrency(summary.walk_in_sales)}`}
                  </span>
                </div>

                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">
                    Completed Transactions
                  </span>
                  <span className="adm67-kpi-value">
                    {summary.transactions.toLocaleString('en-PH')}
                  </span>
                  <span className="adm67-kpi-sub">
                    {summary.pieces_sold.toLocaleString('en-PH')} wholesale
                    pieces sold
                  </span>
                </div>

                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">Delivery Fees</span>
                  <span className="adm67-kpi-value">
                    {formatPhpCurrency(summary.delivery_fees)}
                  </span>
                  <span className="adm67-kpi-sub">
                    Tracked separately from merchandise revenue
                  </span>
                </div>

                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">Confirmed Payments</span>
                  <span className="adm67-kpi-value">
                    {formatPhpCurrency(financial.confirmed_payments)}
                  </span>
                  <span className="adm67-kpi-sub">
                    Actual cash payments confirmed in period
                  </span>
                </div>
              </div>

              {compareEnabled && comparisonPeriod && (
                <PeriodComparisonCard
                  title="Sales Performance Period Comparison"
                  activeStart={activePeriod.start}
                  activeEnd={activePeriod.end}
                  comparisonLabel={comparisonPeriod.label}
                  comparisonStart={comparisonPeriod.start}
                  comparisonEnd={comparisonPeriod.end}
                  loading={financialLoading && !prevFinancial}
                  rows={
                    prevFinancial && prevSummary
                      ? buildComparisonRows([
                          {
                            key: 'merchandise_sales',
                            label: 'Merchandise Sales',
                            current: summary.merchandise_sales,
                            previous: prevSummary.merchandise_sales,
                            format: 'currency',
                          },
                          {
                            key: 'online_sales',
                            label: 'Online Sales',
                            current: summary.online_sales,
                            previous: prevSummary.online_sales,
                            format: 'currency',
                          },
                          {
                            key: 'walk_in_sales',
                            label: 'Walk-in Sales',
                            current: summary.walk_in_sales,
                            previous: prevSummary.walk_in_sales,
                            format: 'currency',
                          },
                          {
                            key: 'delivery_fees',
                            label: 'Delivery Fees',
                            current: summary.delivery_fees,
                            previous: prevSummary.delivery_fees,
                            format: 'currency',
                          },
                          {
                            key: 'confirmed_payments',
                            label: 'Confirmed Payments',
                            current: financial.confirmed_payments,
                            previous: prevFinancial.confirmed_payments,
                            format: 'currency',
                          },
                          {
                            key: 'transactions',
                            label: 'Completed Transactions',
                            current: summary.transactions,
                            previous: prevSummary.transactions,
                            format: 'integer',
                          },
                          {
                            key: 'pieces_sold',
                            label: 'Wholesale Pieces Sold',
                            current: summary.pieces_sold,
                            previous: prevSummary.pieces_sold,
                            format: 'integer',
                          },
                        ])
                      : []
                  }
                />
              )}

              <div className="admin-two-col adm67-sales-analytics-row">
                <div className="admin-card adm67-print-keep-together adm67-sales-chart-card">
                  <div className="admin-card-header">
                    <div>
                      <h2 className="admin-card-title">Revenue Trend</h2>
                      <p className="admin-card-subtitle">
                        Online vs. walk-in merchandise sales (
                        {financial.granularity === 'day'
                          ? 'daily'
                          : financial.granularity === 'week'
                            ? 'weekly'
                            : financial.granularity === 'month'
                              ? 'monthly'
                              : financial.granularity}{' '}
                        buckets).
                      </p>
                    </div>
                  </div>
                  <SalesChart
                    series={financial.series}
                    granularity={financial.granularity}
                    channel={channel}
                  />
                </div>

                <div className="admin-card adm67-print-keep-together adm67-channel-breakdown-card">
                  <div className="admin-card-header">
                    <div>
                      <h2 className="admin-card-title">Channel Breakdown</h2>
                      <p className="admin-card-subtitle">
                        Merchandise sales split across Online and Walk-in POS.
                      </p>
                    </div>
                  </div>
                  {channelSplit && (
                    <dl className="adm67-kv-list adm67-channel-kv-list">
                      <div className="adm67-kv-item">
                        <dt>Online Merchandise</dt>
                        <dd>
                          {formatPhpCurrency(summary.online_sales)} (
                          {channelSplit.onlinePct !== null
                            ? `${channelSplit.onlinePct.toFixed(1)}%`
                            : '0.0%'}
                          )
                        </dd>
                      </div>
                      <div className="adm67-kv-item">
                        <dt>Walk-in Merchandise</dt>
                        <dd>
                          {formatPhpCurrency(summary.walk_in_sales)} (
                          {channelSplit.walkInPct !== null
                            ? `${channelSplit.walkInPct.toFixed(1)}%`
                            : '0.0%'}
                          )
                        </dd>
                      </div>
                      <div className="adm67-kv-item">
                        <dt>Delivery Fees</dt>
                        <dd>{formatPhpCurrency(summary.delivery_fees)}</dd>
                      </div>
                      <div className="adm67-kv-item">
                        <dt>Confirmed Payments</dt>
                        <dd>{formatPhpCurrency(financial.confirmed_payments)}</dd>
                      </div>
                    </dl>
                  )}
                </div>
              </div>

              <div className="admin-card adm67-bestsellers-card">
                <div className="admin-card-header">
                  <div>
                    <h2 className="admin-card-title">Best Sellers</h2>
                    <p className="admin-card-subtitle">
                      Top wholesale products in the selected period.
                    </p>
                  </div>
                  <div className="admin-segmented adm67-no-print">
                    <button
                      type="button"
                      className={topMode === 'revenue' ? 'active' : ''}
                      onClick={() => setTopMode('revenue')}
                    >
                      By Revenue
                    </button>
                    <button
                      type="button"
                      className={topMode === 'pieces' ? 'active' : ''}
                      onClick={() => setTopMode('pieces')}
                    >
                      By Pieces
                    </button>
                  </div>
                </div>
                {topList.length === 0 ? (
                  <p className="adm67-subtext">
                    No product sales recorded in this period.
                  </p>
                ) : (
                  <div className="adm64-table-scroll">
                    <table className="adm64-table adm67-bestsellers-table">
                      <thead>
                        <tr>
                          <th>Product / Variant</th>
                          <th>Brand</th>
                          <th>Pieces Sold</th>
                          <th>Merchandise Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topList.map((item) => (
                          <tr key={item.variant_id}>
                            <td>
                              <strong>{item.product_name}</strong>
                              <span className="adm67-subtext">
                                {item.variant_name}
                                {item.size_label ? ` · ${item.size_label}` : ''}
                              </span>
                            </td>
                            <td>{item.brand_name}</td>
                            <td>{item.pieces.toLocaleString('en-PH')}</td>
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
            </>
          ) : (
            <>
              <div className="adm67-kpi-grid adm67-kpi-grid-financial">
                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">Merchandise Revenue</span>
                  <span className="adm67-kpi-value">
                    {formatPhpCurrency(summary.merchandise_sales)}
                  </span>
                  <span className="adm67-kpi-sub">
                    Excludes delivery fees (
                    {formatPhpCurrency(summary.delivery_fees)})
                  </span>
                </div>

                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">Cost Coverage</span>
                  <span className="adm67-kpi-value">
                    {formatNullablePercent(summary.cost_coverage_pct)}
                  </span>
                  <span className="adm67-kpi-sub">
                    {summary.known_cost_pieces.toLocaleString('en-PH')} known /{' '}
                    {summary.unknown_cost_pieces.toLocaleString('en-PH')}{' '}
                    unknown-cost pieces
                  </span>
                </div>

                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">Overall Gross Profit</span>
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
                      : `Requires 100% known acquisition costs across all ${summary.transactions} sale(s)`}
                  </span>
                </div>

                <div className="adm67-kpi-card">
                  <span className="adm67-kpi-label">
                    Fully Costed Subset GP
                  </span>
                  <span
                    className={`adm67-kpi-value ${summary.fully_costed_gross_profit === null ? 'muted' : ''}`}
                  >
                    {summary.fully_costed_gross_profit !== null
                      ? formatPhpCurrency(summary.fully_costed_gross_profit)
                      : 'Unavailable'}
                  </span>
                  <span className="adm67-kpi-sub">
                    {summary.fully_costed_sales} fully costed sale(s) · Revenue:{' '}
                    {summary.fully_costed_merchandise !== null
                      ? formatPhpCurrency(summary.fully_costed_merchandise)
                      : 'Unavailable'}{' '}
                    · COGS:{' '}
                    {summary.fully_costed_cogs !== null
                      ? formatPhpCurrency(summary.fully_costed_cogs)
                      : 'Unavailable'}{' '}
                    · Margin:{' '}
                    {formatNullablePercent(summary.fully_costed_margin_pct)}
                  </span>
                </div>

                <div className="adm67-kpi-card adm67-kpi-card-full-row">
                  <span className="adm67-kpi-label">Net Profit</span>
                  <span className="adm67-kpi-value muted">
                    Unavailable — operating expenses not tracked
                  </span>
                  <span className="adm67-kpi-sub">
                    Operating expense ledger is outside current reporting scope
                  </span>
                </div>
              </div>

              {summary.review_required_sales > 0 && (
                <div className="adm67-banner warning" role="status">
                  <strong>Reconciliation Warning:</strong>{' '}
                  {summary.review_required_sales} transaction(s) in this period
                  require financial or allocation review.
                </div>
              )}

              {compareEnabled && comparisonPeriod && (
                <PeriodComparisonCard
                  title="Financial Performance Period Comparison"
                  activeStart={activePeriod.start}
                  activeEnd={activePeriod.end}
                  comparisonLabel={comparisonPeriod.label}
                  comparisonStart={comparisonPeriod.start}
                  comparisonEnd={comparisonPeriod.end}
                  loading={financialLoading && !prevFinancial}
                  rows={
                    prevFinancial && prevSummary
                      ? buildComparisonRows([
                          {
                            key: 'merchandise_revenue',
                            label: 'Merchandise Revenue',
                            current: summary.merchandise_sales,
                            previous: prevSummary.merchandise_sales,
                            format: 'currency',
                          },
                          {
                            key: 'confirmed_payments',
                            label: 'Confirmed Payments',
                            current: financial.confirmed_payments,
                            previous: prevFinancial.confirmed_payments,
                            format: 'currency',
                          },
                          {
                            key: 'delivery_fees',
                            label: 'Delivery Fees (Separate)',
                            current: summary.delivery_fees,
                            previous: prevSummary.delivery_fees,
                            format: 'currency',
                          },
                          {
                            key: 'overall_gross_profit',
                            label: 'Overall Gross Profit',
                            current: summary.gross_profit_available
                              ? summary.gross_profit
                              : null,
                            previous: prevSummary.gross_profit_available
                              ? prevSummary.gross_profit
                              : null,
                            format: 'currency',
                            unavailableLabel:
                              'Unavailable — incomplete cost records',
                          },
                          {
                            key: 'fully_costed_gross_profit',
                            label: 'Fully Costed Subset GP',
                            current: summary.fully_costed_gross_profit,
                            previous: prevSummary.fully_costed_gross_profit,
                            format: 'currency',
                            unavailableLabel: 'Unavailable',
                          },
                        ])
                      : []
                  }
                />
              )}

              <div className="admin-card adm67-print-keep-together adm67-reconciliation-card">
                <div className="admin-card-header">
                  <h2 className="admin-card-title">
                    Cost Coverage &amp; Reconciliation Breakdown
                  </h2>
                </div>
                <dl className="adm67-kv-list adm67-reconciliation-list">
                  <div className="adm67-kv-item adm67-reconciliation-metric">
                    <dt>Fully Costed Sales</dt>
                    <dd>{summary.fully_costed_sales}</dd>
                  </div>
                  <div className="adm67-kv-item adm67-reconciliation-metric">
                    <dt>Partially Costed Sales</dt>
                    <dd>{summary.partially_costed_sales}</dd>
                  </div>
                  <div className="adm67-kv-item adm67-reconciliation-metric">
                    <dt>Unknown-Cost Sales</dt>
                    <dd>{summary.unknown_cost_sales}</dd>
                  </div>
                  <div className="adm67-kv-item adm67-reconciliation-amount">
                    <dt>Confirmed Payments</dt>
                    <dd>{formatPhpCurrency(financial.confirmed_payments)}</dd>
                  </div>
                  <div className="adm67-kv-item adm67-reconciliation-amount">
                    <dt>Delivery Fees (Separate)</dt>
                    <dd>{formatPhpCurrency(summary.delivery_fees)}</dd>
                  </div>
                  <div className="adm67-kv-item adm67-reconciliation-note">
                    <dt>Accounting Note</dt>
                    <dd>
                      Fully costed gross profit reflects only transactions with
                      100% tracked batch acquisition costs and is never
                      substituted for overall gross profit when unknown-cost
                      stock is present.
                    </dd>
                  </div>
                </dl>
              </div>
            </>
          )
        ) : null)}

      {activeTab === 'inventory' && (
        <>
          {inventoryData && (
            <div className="adm67-kpi-grid">
              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Total On-Hand Pieces</span>
                <span className="adm67-kpi-value">
                  {inventoryData.summary.on_hand.toLocaleString('en-PH')}
                </span>
                <span className="adm67-kpi-sub">
                  Available unexpired:{' '}
                  {inventoryData.summary.available_unexpired.toLocaleString(
                    'en-PH'
                  )}{' '}
                  · Reserved:{' '}
                  {inventoryData.summary.reserved.toLocaleString('en-PH')}
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Expired Pieces</span>
                <span className="adm67-kpi-value">
                  {inventoryData.summary.expired_pieces.toLocaleString('en-PH')}
                </span>
                <span className="adm67-kpi-sub">
                  As of {inventoryData.today} ({inventoryData.timezone})
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Cost Tracking Coverage</span>
                <span className="adm67-kpi-value">
                  {inventoryData.summary.known_cost_pieces.toLocaleString(
                    'en-PH'
                  )}{' '}
                  known
                </span>
                <span className="adm67-kpi-sub">
                  Unknown-cost on-hand:{' '}
                  {inventoryData.summary.unknown_cost_pieces.toLocaleString(
                    'en-PH'
                  )}{' '}
                  pcs
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Known Cost Basis</span>
                <span className="adm67-kpi-value">
                  {formatPhpCurrency(inventoryData.summary.known_cost_basis)}
                </span>
                <span className="adm67-kpi-sub">
                  Includes expired physical stock with known costs; not market
                  or resale value.
                </span>
              </div>
            </div>
          )}

          <div className="adm67-no-print">
            <AdminFilterBar
              onSubmit={() => {
                setInvAppliedSearch(invSearchInput.trim())
                setInvOffset(0)
              }}
              onReset={() => {
                setInvSearchInput('')
                setInvAppliedSearch('')
                setInvStatus('all')
                setInvOffset(0)
              }}
            >
              <label className="adm64-filter-field search">
                <span>Search inventory</span>
                <input
                  type="search"
                  className="adm64-input"
                  placeholder="Product, variant, SKU, or batch..."
                  value={invSearchInput}
                  onChange={(e) => setInvSearchInput(e.target.value)}
                />
              </label>

              <label className="adm64-filter-field">
                <span>Inventory Filter</span>
                <select
                  className="adm64-select"
                  value={invStatus}
                  onChange={(e) => {
                    setInvStatus(e.target.value as InventoryCostStatusFilter)
                    setInvOffset(0)
                  }}
                >
                  <option value="all">All batches</option>
                  <option value="known_cost">Known cost</option>
                  <option value="unknown_cost">Unknown cost</option>
                  <option value="expired">Expired stock</option>
                  <option value="expiring">Expiring soon</option>
                  <option value="reserved">Has reserved stock</option>
                  <option value="inactive">Inactive variants</option>
                </select>
              </label>
            </AdminFilterBar>
          </div>

          <AdminDataTable
            columns={inventoryColumns}
            rows={inventoryData?.batches ?? []}
            rowKey={(r) => r.batch_id}
            loading={inventoryLoading}
            error={inventoryError}
            onRetry={() => void loadInventory()}
            emptyTitle="No inventory batches found"
            emptyMessage="No stock batches match the selected inventory filter."
            totalCount={inventoryData?.total_count ?? 0}
            limit={PAGE_LIMIT}
            offset={invOffset}
            onPageChange={setInvOffset}
          />
        </>
      )}

      {activeTab === 'purchasing' && (
        <>
          <div className="adm67-banner info">
            <strong>Receipt Date Basis:</strong> This report filters by stock
            receipt date (not purchase order creation date). Received
            acquisition cost reflects recorded inventory intake and is not proof
            of supplier payment.
          </div>

          {receivingData && (
            <div className="adm67-kpi-grid">
              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Stock Receipts</span>
                <span className="adm67-kpi-value">
                  {receivingData.summary.receipt_count.toLocaleString('en-PH')}
                </span>
                <span className="adm67-kpi-sub">
                  Recorded receipts in selected date range
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">Received Pieces</span>
                <span className="adm67-kpi-value">
                  {receivingData.summary.received_pieces.toLocaleString(
                    'en-PH'
                  )}
                </span>
                <span className="adm67-kpi-sub">
                  Total pieces added across filtered stock receipts
                </span>
              </div>

              <div className="adm67-kpi-card">
                <span className="adm67-kpi-label">
                  Received Acquisition Cost
                </span>
                <span className="adm67-kpi-value">
                  {formatPhpCurrency(receivingData.summary.received_cost)}
                </span>
                <span className="adm67-kpi-sub">
                  Tracked batch acquisition cost (not proof of supplier payment)
                </span>
              </div>
            </div>
          )}

          {compareEnabled && comparisonPeriod && receivingData && (
            <PeriodComparisonCard
              title="Purchasing & Receiving Period Comparison"
              activeStart={activePeriod.start}
              activeEnd={activePeriod.end}
              comparisonLabel={comparisonPeriod.label}
              comparisonStart={comparisonPeriod.start}
              comparisonEnd={comparisonPeriod.end}
              loading={receivingLoading && !prevReceivingData}
              rows={
                prevReceivingData
                  ? buildComparisonRows([
                      {
                        key: 'receipt_count',
                        label: 'Stock Receipts',
                        current: receivingData.summary.receipt_count,
                        previous: prevReceivingData.summary.receipt_count,
                        format: 'integer',
                      },
                      {
                        key: 'received_pieces',
                        label: 'Received Pieces',
                        current: receivingData.summary.received_pieces,
                        previous: prevReceivingData.summary.received_pieces,
                        format: 'integer',
                      },
                      {
                        key: 'received_cost',
                        label: 'Received Acquisition Cost',
                        current: receivingData.summary.received_cost,
                        previous: prevReceivingData.summary.received_cost,
                        format: 'currency',
                      },
                    ])
                  : []
              }
            />
          )}

          <div className="adm67-no-print">
            <AdminFilterBar
              onSubmit={() => {
                setRecAppliedSearch(recSearchInput.trim())
                setRecOffset(0)
              }}
              onReset={() => {
                setRecSearchInput('')
                setRecAppliedSearch('')
                setRecSupplierId('')
                setRecOffset(0)
              }}
            >
              <label className="adm64-filter-field search">
                <span>Search receipts</span>
                <input
                  type="search"
                  className="adm64-input"
                  placeholder="Receipt #, PO number, supplier, or delivery ref..."
                  value={recSearchInput}
                  onChange={(e) => setRecSearchInput(e.target.value)}
                />
              </label>

              <label className="adm64-filter-field">
                <span>Supplier</span>
                <select
                  className="adm64-select"
                  value={recSupplierId}
                  onChange={(e) => {
                    setRecSupplierId(e.target.value)
                    setRecOffset(0)
                  }}
                >
                  <option value="">All suppliers</option>
                  {suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))}
                </select>
              </label>
            </AdminFilterBar>
          </div>

          <AdminDataTable
            columns={receivingColumns}
            rows={receivingData?.receipts ?? []}
            rowKey={(r) => r.id}
            loading={receivingLoading}
            error={receivingError}
            onRetry={() => void loadReceiving()}
            emptyTitle="No receiving records found"
            emptyMessage="No stock receipts were recorded in the selected date range and filter."
            totalCount={receivingData?.total_count ?? 0}
            limit={PAGE_LIMIT}
            offset={recOffset}
            onPageChange={setRecOffset}
          />
        </>
      )}

      <p className="adm67-disclaimer">{MANAGEMENT_REPORT_DISCLAIMER}</p>
    </div>
  )
}

export default AdminReports
