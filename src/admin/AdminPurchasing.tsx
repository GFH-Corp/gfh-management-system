import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import {
  fetchAdminPurchaseList,
  fetchAdminPurchaseSummary,
  fetchAdminSupplierList,
} from '../services/adminPurchasingService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  formatPurchaseStatus,
  type AdminPurchaseListResponse,
  type AdminPurchaseOrderRow,
  type AdminPurchaseSummaryResponse,
  type AdminSupplierRow,
  type PurchaseListStatusFilter,
} from '../utils/adminPurchasingModel.ts'
import { formatManilaDateLabel, formatManilaDateTime } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdminDataTable, type AdminDataColumn } from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'

function AdminPurchasing() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlSupplier = searchParams.get('supplier') ?? ''

  const [summary, setSummary] = useState<AdminPurchaseSummaryResponse | null>(
    null
  )
  const [suppliers, setSuppliers] = useState<AdminSupplierRow[]>([])

  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [supplierFilter, setSupplierFilter] = useState(urlSupplier)
  const [statusFilter, setStatusFilter] =
    useState<PurchaseListStatusFilter>('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [listResult, setListResult] =
    useState<AdminPurchaseListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const seqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const prevUrlSupplierRef = useRef(urlSupplier)
  useEffect(() => {
    if (prevUrlSupplierRef.current === urlSupplier) return
    prevUrlSupplierRef.current = urlSupplier
    void Promise.resolve().then(() => {
      setSupplierFilter(urlSupplier)
      setOffset(0)
    })
  }, [urlSupplier])

  const loadPurchasing = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const [sumRes, listRes, supRes] = await Promise.all([
        fetchAdminPurchaseSummary(),
        fetchAdminPurchaseList({
          search: appliedSearch,
          supplierId: supplierFilter || null,
          status: statusFilter,
          start: startDate || null,
          end: endDate || null,
          limit,
          offset,
        }),
        fetchAdminSupplierList({ status: 'all', limit: 100, offset: 0 }),
      ])

      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }

      setSummary(sumRes)
      setListResult(listRes)
      setSuppliers(supRes.suppliers)
      setLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setLoading(false)
      if (
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load purchase orders.'
      )
    }
  }, [
    admin.id,
    appliedSearch,
    endDate,
    limit,
    offset,
    onAuthErrorRecheck,
    startDate,
    statusFilter,
    supplierFilter,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadPurchasing()
    })
    return () => {
      active = false
    }
  }, [loadPurchasing])

  const columns: AdminDataColumn<AdminPurchaseOrderRow>[] = [
    {
      key: 'po_number',
      header: 'Purchase Order',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong className="admin-mono">{row.purchase_order_number}</strong>
          <small style={{ color: 'var(--admin-text-muted)' }}>
            {row.supplier_reference
              ? `Ref: ${row.supplier_reference}`
              : 'No supplier ref'}{' '}
            · v{row.row_version}
          </small>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.supplier_name}</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            Expected:{' '}
            {row.expected_delivery_date
              ? formatManilaDateLabel(row.expected_delivery_date)
              : 'Not set'}
          </small>
        </div>
      ),
    },
    {
      key: 'quantities',
      header: 'Pieces & Lines',
      render: (row) => {
        const balanceSummary =
          row.status === 'cancelled' && row.unreceived_pieces > 0
            ? `${row.unreceived_pieces.toLocaleString('en-US')} pcs cancelled`
            : row.status === 'closed_partial' && row.unreceived_pieces > 0
              ? `${row.unreceived_pieces.toLocaleString('en-US')} pcs closed`
              : row.status === 'received'
                ? '0 pcs open'
                : `${row.unreceived_pieces.toLocaleString('en-US')} pcs open`
        return (
          <div className="adm64-stock-stack">
            <strong>
              {row.received_pieces.toLocaleString('en-US')} /{' '}
              {row.ordered_pieces.toLocaleString('en-US')} pcs received
            </strong>
            <small style={{ color: 'var(--admin-text-secondary)' }}>
              {row.line_count} line{row.line_count === 1 ? '' : 's'}
              {row.receipt_count !== null
                ? ` · ${row.receipt_count} receipt${row.receipt_count === 1 ? '' : 's'}`
                : ''}
              {` · ${balanceSummary}`}
            </small>
          </div>
        )
      },
    },
    {
      key: 'costs',
      header: 'Acquisition Costs',
      render: (row) => {
        const secondaryLabel =
          row.status === 'cancelled'
            ? `Cancelled: ${formatPhpCurrency(row.unreceived_cost)} · Outstanding: ₱0.00`
            : row.status === 'closed_partial'
              ? `Closed: ${formatPhpCurrency(row.unreceived_cost)} · Outstanding: ₱0.00`
              : row.status === 'received'
                ? 'Outstanding: ₱0.00'
                : `Outstanding: ${formatPhpCurrency(row.unreceived_cost)}`
        return (
          <div className="adm64-stock-stack">
            <strong>Ordered: {formatPhpCurrency(row.ordered_cost)}</strong>
            <small style={{ color: 'var(--admin-text-secondary)' }}>
              Received: {formatPhpCurrency(row.received_cost)} · {secondaryLabel}
            </small>
          </div>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const badge = formatPurchaseStatus(row.status, row.overdue)
        return <AdminStatusPill label={badge.label} tone={badge.tone} />
      },
    },
    {
      key: 'created',
      header: 'Created (Manila)',
      render: (row) => formatManilaDateTime(row.created_at),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div style={{ display: 'inline-flex', gap: 6 }}>
          {row.status === 'draft' && (
            <Link
              to={`/admin/purchasing/${row.id}/edit`}
              className="admin-btn admin-btn-secondary"
            >
              Edit Draft
            </Link>
          )}
          <Link
            to={`/admin/purchasing/${row.id}`}
            className="admin-btn admin-btn-primary"
          >
            View Details
          </Link>
        </div>
      ),
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Purchasing &amp; Receiving</h1>
          <p className="admin-page-subtitle">
            Manage supplier purchase orders, agreed acquisition costs, partial deliveries, and warehouse receiving into FEFO inventory batches.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/admin/suppliers" className="admin-btn admin-btn-secondary">
            Manage Suppliers
          </Link>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => void loadPurchasing()}
          >
            Refresh Purchasing
          </button>
          <Link
            to="/admin/purchasing/new"
            className="admin-btn admin-btn-primary"
          >
            + Create Purchase Order
          </Link>
        </div>
      </div>

      {/* Live Global Purchase Summary */}
      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Outstanding Commitment</span>
          <span className="adm64-stat-value">
            {summary ? formatPhpCurrency(summary.outstanding_cost) : '—'}
          </span>
          <span className="adm64-stat-note">
            {summary
              ? `${summary.outstanding_pieces.toLocaleString('en-US')} unreceived pcs (Ordered value: ${formatPhpCurrency(summary.open_ordered_cost)})`
              : 'Loading...'}
          </span>
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Received Acquisition Cost</span>
          <span className="adm64-stat-value">
            {summary ? formatPhpCurrency(summary.received_cost) : '—'}
          </span>
          <span className="adm64-stat-note">
            {summary
              ? `${summary.received_pieces.toLocaleString('en-US')} pcs across ${summary.receipt_count} receipts (not proof of supplier payment)`
              : 'Loading...'}
          </span>
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Open / Overdue POs</span>
          <span className="adm64-stat-value">
            {summary
              ? summary.counts.ordered + summary.counts.partially_received
              : '—'}
          </span>
          <span className="adm64-stat-note">
            {summary
              ? `${summary.counts.draft} draft · ${summary.counts.ordered} ordered · ${summary.counts.partially_received} partial · ${summary.counts.overdue} overdue`
              : 'Loading...'}
          </span>
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Completed &amp; Closed POs</span>
          <span className="adm64-stat-value">
            {summary
              ? summary.counts.received +
                summary.counts.closed_partial +
                summary.counts.cancelled
              : '—'}
          </span>
          <span className="adm64-stat-note">
            {summary
              ? `${summary.counts.received} received · ${summary.counts.closed_partial} closed partial · ${summary.counts.cancelled} cancelled`
              : 'Loading...'}
          </span>
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Known-Cost Stock Basis</span>
          <span className="adm64-stat-value">
            {summary ? formatPhpCurrency(summary.known_cost_on_hand_value) : '—'}
          </span>
          <span className="adm64-stat-note">
            {summary
              ? `${summary.known_cost_on_hand_pieces.toLocaleString('en-US')} known-cost pcs (incl. expired; ${summary.unknown_cost_on_hand_pieces.toLocaleString('en-US')} unknown-cost pcs)`
              : 'Loading...'}
          </span>
        </div>
      </div>

      <div className="adm64-banner-info">
        <strong>Accounting &amp; Costing Scope:</strong> Received purchase cost records agreed supplier acquisition cost upon delivery (not cash paid to suppliers). Warehouse known-cost stock basis includes any expired physical pieces with known batch costs and excludes unknown-cost legacy/manual batches without converting them to ₱0.
      </div>

      <AdminFilterBar
        onSubmit={() => {
          setAppliedSearch(searchDraft.trim())
          setOffset(0)
        }}
        onReset={() => {
          setSearchDraft('')
          setAppliedSearch('')
          setSupplierFilter('')
          setStatusFilter('all')
          setStartDate('')
          setEndDate('')
          setLimit(25)
          setOffset(0)
          setSearchParams({}, { replace: true })
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search (PO #, supplier, reference, product, SKU)</span>
          <input
            type="text"
            className="adm64-input"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search PO number, supplier, SKU..."
          />
        </label>

        <label className="adm64-filter-field">
          <span>Supplier</span>
          <select
            className="adm64-select"
            value={supplierFilter}
            onChange={(e) => {
              const next = e.target.value
              setSupplierFilter(next)
              setOffset(0)
              setSearchParams(next ? { supplier: next } : {}, { replace: true })
            }}
          >
            <option value="">All suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {!s.is_active ? '(Archived)' : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="adm64-filter-field">
          <span>PO Status</span>
          <select
            className="adm64-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as PurchaseListStatusFilter)
              setOffset(0)
            }}
          >
            <option value="all">All statuses</option>
            <option value="open">Open (ordered + partial)</option>
            <option value="draft">Draft</option>
            <option value="ordered">Ordered</option>
            <option value="partially_received">Partially received</option>
            <option value="received">Received</option>
            <option value="closed_partial">Closed partial</option>
            <option value="cancelled">Cancelled</option>
            <option value="overdue">Overdue</option>
          </select>
        </label>

        <label className="adm64-filter-field">
          <span>Created from (Manila)</span>
          <input
            type="date"
            className="adm64-input"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value)
              setOffset(0)
            }}
          />
        </label>

        <label className="adm64-filter-field">
          <span>Created to (Manila)</span>
          <input
            type="date"
            className="adm64-input"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value)
              setOffset(0)
            }}
          />
        </label>
      </AdminFilterBar>

      <AdminDataTable
        columns={columns}
        rows={listResult?.orders ?? []}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={() => void loadPurchasing()}
        emptyTitle="No purchase orders matched"
        emptyMessage="Create a new draft purchase order or adjust your supplier, status, or creation date filters."
        totalCount={listResult?.total_count ?? 0}
        limit={listResult?.limit ?? limit}
        offset={listResult?.offset ?? offset}
        onPageChange={(nextOffset) => setOffset(nextOffset)}
      />
    </div>
  )
}

export default AdminPurchasing
