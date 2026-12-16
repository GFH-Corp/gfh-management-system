import { productDisplayLabel } from '../../../utils/variantPresentation.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../../../services/adminCatalogService.ts'
import { fetchAdminStockMovements } from '../../../services/adminInventoryService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
  type AdminAuthErrorReason,
} from '../../../utils/adminAuth.ts'
import {
  formatMovementActor,
  formatMovementTypeLabel,
  formatSignedQuantityDelta,
  type AdminStockMovementRow,
  type AdminStockMovementsResponse,
  type StockMovementFilterType,
} from '../../../utils/adminInventoryModel.ts'
import { formatManilaDateLabel, formatManilaDateTime } from '../../../utils/businessDates.ts'
import { AdminDataTable, type AdminDataColumn } from '../shared/AdminDataTable.tsx'
import { AdminFilterBar } from '../shared/AdminFilterBar.tsx'
import { AdminStatusPill } from '../shared/AdminStatusPill.tsx'

export function StockMovementsPanel({
  adminId,
  variantId = null,
  batchId = null,
  defaultLimit = 20,
  reloadTrigger = 0,
  onAuthErrorRecheck,
}: {
  adminId: string
  variantId?: string | null
  batchId?: string | null
  defaultLimit?: number
  reloadTrigger?: number
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}) {
  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<StockMovementFilterType>('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [offset, setOffset] = useState(0)

  const [result, setResult] = useState<AdminStockMovementsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeAdminRef = useRef<string | null>(adminId)
  const seqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = adminId
    return () => {
      activeAdminRef.current = null
    }
  }, [adminId])

  const loadMovements = useCallback(async () => {
    const reqAdmin = adminId
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await fetchAdminStockMovements({
        search: appliedSearch,
        variantId,
        batchId,
        type: typeFilter,
        start: startDate || null,
        end: endDate || null,
        limit: defaultLimit,
        offset,
      })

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
      setResult(data)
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
          : 'Unable to load stock movement history.'
      )
    }
  }, [
    adminId,
    appliedSearch,
    batchId,
    defaultLimit,
    endDate,
    offset,
    onAuthErrorRecheck,
    startDate,
    typeFilter,
    variantId,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadMovements()
    })
    return () => {
      active = false
    }
  }, [loadMovements, reloadTrigger])

  function renderSigned(delta: number) {
    if (delta > 0) {
      return (
        <span className="adm64-signed-pos">
          {formatSignedQuantityDelta(delta)} pcs
        </span>
      )
    }
    if (delta < 0) {
      return (
        <span className="adm64-signed-neg">
          {formatSignedQuantityDelta(delta)} pcs
        </span>
      )
    }
    return <span className="adm64-signed-zero">0</span>
  }

  const columns: AdminDataColumn<AdminStockMovementRow>[] = [
    {
      key: 'created_at',
      header: 'Timestamp (Manila)',
      render: (row) => formatManilaDateTime(row.created_at),
    },
    {
      key: 'type',
      header: 'Movement Type',
      render: (row) => (
        <AdminStatusPill
          label={formatMovementTypeLabel(row.movement_type)}
          tone={
            row.movement_type === 'expired' || row.movement_type === 'damaged'
              ? 'danger'
              : row.movement_type === 'dispatch' ||
                  row.movement_type === 'reservation'
                ? 'info'
                : row.movement_type === 'receipt' ||
                    row.movement_type === 'return'
                  ? 'success'
                  : 'neutral'
          }
        />
      ),
    },
    {
      key: 'item',
      header: 'Product / Batch',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>
            {productDisplayLabel(row.product_name, row.variant_name, row.size_label)}
          </strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            SKU: <code>{row.sku}</code> · Batch: <code>{row.batch_number}</code>
            {row.expiration_date
              ? ` · Exp ${formatManilaDateLabel(row.expiration_date)}`
              : ''}
          </small>
        </div>
      ),
    },
    {
      key: 'physical',
      header: 'Physical Δ',
      align: 'right',
      render: (row) => renderSigned(row.quantity_change),
    },
    {
      key: 'reserved',
      header: 'Reserved Δ',
      align: 'right',
      render: (row) => renderSigned(row.reserved_change),
    },
    {
      key: 'context',
      header: 'Reference & Remarks',
      render: (row) => (
        <div className="adm64-stock-stack">
          {row.order_id && row.order_number ? (
            <Link
              to={`/admin/orders/${row.order_id}`}
              style={{ color: 'var(--admin-primary)', fontWeight: 600, fontSize: 12.5 }}
            >
              Order {row.order_number}
            </Link>
          ) : null}
          <span style={{ fontSize: 12.5, color: 'var(--admin-text-secondary)' }}>
            {row.remarks || '—'}
          </span>
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <span style={{ fontSize: 12.5 }}>
          {formatMovementActor(row.actor_name, row.performed_by)}
        </span>
      ),
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="adm64-banner-info">
        <strong>Movement Ledger Rules:</strong> Audit history is immutable (no edits or deletions). Order reservations change <strong>Reserved Δ</strong> without deducting physical warehouse stock; dispatch deducts physical warehouse stock &amp; reservation into in-transit tracking, and delivery completion does not deduct the same stock twice.
      </div>

      <AdminFilterBar
        onSubmit={() => {
          setAppliedSearch(searchDraft.trim())
          setOffset(0)
        }}
        onReset={() => {
          setSearchDraft('')
          setAppliedSearch('')
          setTypeFilter('all')
          setStartDate('')
          setEndDate('')
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search (SKU, product, batch, order, remarks)</span>
          <input
            type="text"
            className="adm64-input"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search movements..."
          />
        </label>

        <label className="adm64-filter-field">
          <span>Movement type</span>
          <select
            className="adm64-select"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as StockMovementFilterType)
              setOffset(0)
            }}
          >
            <option value="all">All types</option>
            <option value="receipt">Opening / Receipt</option>
            <option value="sale">Sale Fulfillment</option>
            <option value="return">Delivery Return</option>
            <option value="adjustment">Adjustment</option>
            <option value="expired">Expired Disposal</option>
            <option value="damaged">Damaged Deduction</option>
            <option value="reservation">Order Reservation</option>
            <option value="release">Reservation Release</option>
            <option value="dispatch">In-Transit Dispatch</option>
          </select>
        </label>

        <label className="adm64-filter-field">
          <span>From (Manila date)</span>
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
          <span>To (Manila date)</span>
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
        rows={result?.movements ?? []}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={() => void loadMovements()}
        emptyTitle="No stock movements matched"
        emptyMessage="Adjust filters or record an opening batch / stock movement to inspect ledger entries."
        totalCount={result?.total_count ?? 0}
        limit={result?.limit ?? defaultLimit}
        offset={result?.offset ?? offset}
        onPageChange={(nextOffset) => setOffset(nextOffset)}
      />
    </div>
  )
}
