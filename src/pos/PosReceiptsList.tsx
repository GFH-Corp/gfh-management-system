import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminDataTable, type AdminDataColumn } from '../admin/components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from '../admin/components/shared/AdminFilterBar.tsx'
import { PosStaffServiceError, fetchPosSalesList } from '../services/posStaffService.ts'
import type { AdminAuthErrorReason } from '../utils/adminAuth.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  formatManilaDateTime,
  getManilaToday,
  validateAnalyticsDateRange,
} from '../utils/businessDates.ts'
import type { PosSalesListResponse, PosSalesListRow } from '../utils/posStaffModel.ts'

export function PosReceiptsList({
  actorId,
  title,
  subtitle,
  posRoute,
  receiptBasePath,
  onAuthErrorRecheck,
}: {
  actorId: string
  title: string
  subtitle?: string
  posRoute?: string
  receiptBasePath: string
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}) {
  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const limit = 25
  const [offset, setOffset] = useState(0)

  const [result, setResult] = useState<PosSalesListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeActorRef = useRef<string | null>(actorId)
  const seqRef = useRef(0)

  useEffect(() => {
    activeActorRef.current = actorId
    return () => {
      activeActorRef.current = null
    }
  }, [actorId])

  const dateValidation =
    startDate && endDate
      ? validateAnalyticsDateRange(startDate, endDate, getManilaToday())
      : null

  const loadSales = useCallback(async () => {
    if (dateValidation && !dateValidation.ok) {
      setError(dateValidation.message)
      setLoading(false)
      return
    }

    const reqActor = actorId
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await fetchPosSalesList({
        search: appliedSearch,
        start: startDate || null,
        end: endDate || null,
        limit,
        offset,
      })
      if (activeActorRef.current !== reqActor || seqRef.current !== reqSeq) {
        return
      }
      setResult(data)
      setLoading(false)
    } catch (err) {
      if (activeActorRef.current !== reqActor || seqRef.current !== reqSeq) {
        return
      }
      setLoading(false)
      if (
        err instanceof PosStaffServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error ? err.message : 'Unable to load walk-in receipts.'
      )
    }
  }, [
    actorId,
    appliedSearch,
    dateValidation,
    endDate,
    limit,
    offset,
    onAuthErrorRecheck,
    startDate,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadSales()
    })
    return () => {
      active = false
    }
  }, [loadSales])

  const columns: AdminDataColumn<PosSalesListRow>[] = [
    {
      key: 'sale',
      header: 'Receipt & Payment Ref',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.sale_number}</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            {row.payment_reference || 'Cash confirmed'}
          </small>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Cashier',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.customer_name || 'Walk-in Customer'}</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            Cashier: {row.operator_name} · {row.line_count} line
            {row.line_count === 1 ? '' : 's'}
          </small>
        </div>
      ),
    },
    {
      key: 'amounts',
      header: 'Total & Tender',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{formatPhpCurrency(row.total)}</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            Cash: {formatPhpCurrency(row.cash_received)} · Change:{' '}
            {formatPhpCurrency(row.change_given)}
          </small>
        </div>
      ),
    },
    {
      key: 'created',
      header: 'Date (Manila)',
      render: (row) => formatManilaDateTime(row.created_at),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Link
          to={`${receiptBasePath}/${row.id}`}
          className="admin-btn admin-btn-primary"
        >
          View / Reprint
        </Link>
      ),
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">{title}</h1>
          {subtitle && <p className="admin-page-subtitle">{subtitle}</p>}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => void loadSales()}
          >
            Refresh
          </button>
          {posRoute && (
            <Link to={posRoute} className="admin-btn admin-btn-primary">
              Open Cashier POS
            </Link>
          )}
        </div>
      </div>

      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Matching Walk-in Receipts</span>
          <span className="adm64-stat-value">
            {result ? result.total_count.toLocaleString('en-US') : '—'}
          </span>
          <span className="adm64-stat-note">Role-scoped POS transactions</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Matching Sales Total</span>
          <span className="adm64-stat-value">
            {result ? formatPhpCurrency(result.total_sales) : '—'}
          </span>
          <span className="adm64-stat-note">Confirmed cash walk-in sales</span>
        </div>
      </div>

      <AdminFilterBar
        onSubmit={() => {
          setOffset(0)
          setAppliedSearch(searchDraft.trim())
        }}
        onReset={() => {
          setSearchDraft('')
          setAppliedSearch('')
          setStartDate('')
          setEndDate('')
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search (sale #, customer, cashier, payment ref)</span>
          <input
            id="pos-sales-search"
            type="text"
            className="adm64-input"
            placeholder="Search receipts..."
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
          />
        </label>
        <label className="adm64-filter-field">
          <span>From (Manila)</span>
          <input
            id="pos-sales-start"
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
          <span>To (Manila)</span>
          <input
            id="pos-sales-end"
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
        rows={result?.sales ?? []}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={() => void loadSales()}
        emptyTitle="No walk-in receipts found"
        emptyMessage="Completed POS cash sales for this view will appear here."
        totalCount={result?.total_count ?? 0}
        limit={result?.limit ?? limit}
        offset={result?.offset ?? offset}
        onPageChange={(next) => setOffset(next)}
      />
    </div>
  )
}
