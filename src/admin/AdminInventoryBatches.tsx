import { productDisplayLabel } from '../utils/variantPresentation.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AdminCatalogInventoryServiceError,
  fetchAdminCatalogDetail,
} from '../services/adminCatalogService.ts'
import { fetchAdminInventoryBatches } from '../services/adminInventoryService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import type { AdminCatalogSellingUnit } from '../utils/adminCatalogModel.ts'
import {
  computeBatchAcquisitionCost,
  formatExpiryStatus,
  type AdminInventoryBatchRow,
  type AdminInventoryBatchesResponse,
  type InventoryBatchStatusFilter,
} from '../utils/adminInventoryModel.ts'
import { formatManilaDateLabel } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdjustStockDialog } from './components/inventory/AdjustStockDialog.tsx'
import { OpenBatchDialog } from './components/inventory/OpenBatchDialog.tsx'
import { StockMovementsPanel } from './components/inventory/StockMovementsPanel.tsx'
import { AdminDataTable, type AdminDataColumn } from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'

function AdminInventoryBatches() {
  const { variantId } = useParams()
  const { admin, refreshOperationsSummary, onAuthErrorRecheck } =
    useAdminOutletContext()

  const [statusFilter, setStatusFilter] =
    useState<InventoryBatchStatusFilter>('all')
  const [limit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [data, setData] = useState<AdminInventoryBatchesResponse | null>(null)
  const [sellingUnits, setSellingUnits] = useState<AdminCatalogSellingUnit[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [bannerSuccess, setBannerSuccess] = useState('')
  const [movementReloadKey, setMovementReloadKey] = useState(0)

  const [openBatchDialogOpen, setOpenBatchDialogOpen] = useState(false)
  const [adjustState, setAdjustState] = useState<{
    action: 'adjustment' | 'damaged' | 'expired'
    batch: AdminInventoryBatchRow
  } | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const seqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadBatches = useCallback(async () => {
    if (!variantId) return
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const batchesRes = await fetchAdminInventoryBatches({
        variantId,
        status: statusFilter,
        limit,
        offset,
      })

      let matchedUnits: AdminCatalogSellingUnit[] = []
      try {
        const productDetail = await fetchAdminCatalogDetail(
          batchesRes.product.id
        )
        const v = productDetail.variants.find(
          (entry) => entry.id === batchesRes.variant.id
        )
        if (v) matchedUnits = v.selling_units
      } catch {
        // Conversion helper gracefully falls back to piece-only entry if detail unavailable
      }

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

      setData(batchesRes)
      setSellingUnits(matchedUnits)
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
          : 'Unable to load variant inventory batches.'
      )
    }
  }, [admin.id, limit, offset, onAuthErrorRecheck, statusFilter, variantId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadBatches()
    })
    return () => {
      active = false
    }
  }, [loadBatches])

  async function handleStockMutationSuccess(message: string) {
    setBannerSuccess(message)
    setMovementReloadKey((k) => k + 1)
    await Promise.all([loadBatches(), refreshOperationsSummary()])
  }

  const batches = data?.batches ?? []
  const hasReviewRequired = batches.some((b) => b.review_required)

  const columns: AdminDataColumn<AdminInventoryBatchRow>[] = [
    {
      key: 'batch_number',
      header: 'Batch (FEFO Order)',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>
            <code>{row.batch_number}</code>
          </strong>
          <small style={{ color: 'var(--admin-text-muted)' }}>
            Version v{row.row_version} ·{' '}
            {row.purchase_receipt_id || row.purchase_order_item_id
              ? 'Purchase Receipt'
              : 'Opening / Manual'}
          </small>
        </div>
      ),
    },
    {
      key: 'expiration',
      header: 'Expiration (Manila)',
      render: (row) => {
        const expPill = formatExpiryStatus(row.expiry_status)
        return (
          <div className="adm64-stock-stack">
            <span>
              {row.expiration_date
                ? formatManilaDateLabel(row.expiration_date)
                : 'Unknown expiry'}
            </span>
            <div>
              <AdminStatusPill label={expPill.label} tone={expPill.tone} />
            </div>
          </div>
        )
      },
    },
    {
      key: 'quantities',
      header: 'Warehouse Balances',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.quantity_on_hand.toLocaleString('en-US')} on-hand</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            Reserved: {row.quantity_reserved} · Unreserved: {row.unreserved_pieces} · Sellable:{' '}
            {row.available_unexpired}
          </small>
        </div>
      ),
    },
    {
      key: 'acquisition_cost',
      header: 'Acquisition Cost',
      render: (row) => {
        const costInfo = computeBatchAcquisitionCost(row)
        if (!costInfo.known) {
          return (
            <div className="adm64-stock-stack">
              <strong style={{ color: 'var(--admin-text-secondary)' }}>
                Unknown cost
              </strong>
              <small style={{ color: 'var(--admin-text-muted)' }}>
                Manual / legacy batch
              </small>
            </div>
          )
        }
        const approxPerPiece = costInfo.approxCostPerPiece
          .toFixed(4)
          .replace(/0+$/, '')
          .replace(/\.$/, '')
        return (
          <div className="adm64-stock-stack">
            <strong>
              {formatPhpCurrency(costInfo.unitCost)} / {costInfo.piecesPerUnit} pcs
            </strong>
            <small style={{ color: 'var(--admin-text-secondary)' }}>
              ~₱{approxPerPiece}/pc · Basis:{' '}
              {formatPhpCurrency(costInfo.remainingCostBasis)}
            </small>
            {row.purchase_receipt_id && (
              <small
                className="admin-mono"
                style={{ color: 'var(--admin-text-muted)', fontSize: 11 }}
              >
                Receipt: {row.purchase_receipt_id.slice(0, 8)}...
              </small>
            )}
          </div>
        )
      },
    },
    {
      key: 'in_transit',
      header: 'In Transit',
      render: (row) => (
        <span
          style={{
            color:
              row.in_transit > 0
                ? 'var(--admin-info)'
                : 'var(--admin-text-muted)',
            fontWeight: row.in_transit > 0 ? 700 : 400,
          }}
        >
          {row.in_transit.toLocaleString('en-US')} pcs
        </span>
      ),
    },
    {
      key: 'audit',
      header: 'Audit Status',
      render: (row) =>
        row.review_required ? (
          <AdminStatusPill label="Reconciliation Required" tone="danger" />
        ) : (
          <AdminStatusPill label="Reconciled" tone="success" />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const canDisposeExpired =
          !row.review_required &&
          row.expiry_status === 'expired' &&
          row.unreserved_pieces > 0
        const canDeductDamaged =
          !row.review_required && row.unreserved_pieces > 0

        return (
          <div
            style={{
              display: 'inline-flex',
              flexWrap: 'wrap',
              gap: 6,
              justifyContent: 'flex-end',
            }}
          >
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={row.review_required}
              title={
                row.review_required
                  ? 'Reconciliation review required before adjusting'
                  : 'Adjust batch quantity'
              }
              onClick={() => setAdjustState({ action: 'adjustment', batch: row })}
            >
              Adjust
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={!canDeductDamaged}
              title={
                row.review_required
                  ? 'Reconciliation review required'
                  : row.unreserved_pieces <= 0
                    ? 'No unreserved pieces available to deduct'
                    : 'Record damaged stock deduction'
              }
              onClick={() => setAdjustState({ action: 'damaged', batch: row })}
            >
              Damaged
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={!canDisposeExpired}
              title={
                row.expiry_status !== 'expired'
                  ? 'Premature disposal blocked — only batches expired on or before Manila today can be disposed'
                  : row.unreserved_pieces <= 0
                    ? 'No unreserved expired pieces to dispose'
                    : 'Dispose expired warehouse pieces'
              }
              onClick={() => setAdjustState({ action: 'expired', batch: row })}
            >
              Dispose Expired
            </button>
          </div>
        )
      },
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">
            {data
              ? productDisplayLabel(data.product.name, data.variant.variant_name, data.variant.size_label)
              : 'Variant Batch Inventory'}
          </h1>
          <p className="admin-page-subtitle">
            {data
              ? `SKU: ${data.variant.sku} · ${data.brand.name} · ${data.category.name} · Manila Today: ${data.today}`
              : 'Loading FEFO batch balances...'}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/admin/inventory" className="admin-btn admin-btn-secondary">
            ← Back to Inventory
          </Link>
          {data && (
            <Link
              to={`/admin/products/${data.product.id}`}
              className="admin-btn admin-btn-secondary"
            >
              View Product Details
            </Link>
          )}
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            disabled={!data}
            onClick={() => setOpenBatchDialogOpen(true)}
          >
            + Record Opening Stock
          </button>
        </div>
      </div>

      <div className="adm64-banner-info">
        <strong>FEFO &amp; Expiration Rules (Asia/Manila):</strong> Batches are listed first-expiring-first-out. Dates equal to or earlier than today count as <strong>Expired</strong>. Expired and unknown-expiry batches cannot be increased; reserved pieces and in-transit pieces are never touched by manual stock adjustments.
      </div>

      {hasReviewRequired && (
        <div className="adm64-banner-danger" role="alert">
          <strong>Inventory Reconciliation Required:</strong> One or more batches have a mismatch between physical/reserved counts and ledger totals. Stock adjustment actions are disabled for flagged batches until reconciliation is completed.
        </div>
      )}

      {bannerSuccess && (
        <div className="adm64-banner-info" role="status">
          {bannerSuccess}
        </div>
      )}

      <AdminFilterBar
        onReset={() => {
          setStatusFilter('all')
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field">
          <span>Batch Filter</span>
          <select
            className="adm64-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as InventoryBatchStatusFilter)
              setOffset(0)
            }}
          >
            <option value="all">All batches</option>
            <option value="available">Available unexpired</option>
            <option value="expiring">Expiring ≤30 days</option>
            <option value="expired">Expired</option>
            <option value="unknown_expiry">Unknown expiry warning</option>
            <option value="reserved">Has reserved stock</option>
            <option value="in_transit">Has in-transit stock</option>
            <option value="depleted">Depleted (0 on-hand)</option>
            <option value="review_required">Reconciliation required</option>
          </select>
        </label>
      </AdminFilterBar>

      <AdminDataTable
        columns={columns}
        rows={batches}
        rowKey={(b) => b.id}
        loading={loading}
        error={error}
        onRetry={() => void loadBatches()}
        emptyTitle="No batches matched"
        emptyMessage="No warehouse batches matched the selected filter. Click + Record Opening Stock to initialize a batch."
        totalCount={data?.total_count ?? 0}
        limit={data?.limit ?? limit}
        offset={data?.offset ?? offset}
        onPageChange={(nextOffset) => setOffset(nextOffset)}
      />

      {variantId && (
        <section className="admin-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="admin-panel-title">Variant Stock Movement History</h2>
          <StockMovementsPanel
            adminId={admin.id}
            variantId={variantId}
            defaultLimit={15}
            reloadTrigger={movementReloadKey}
            onAuthErrorRecheck={onAuthErrorRecheck}
          />
        </section>
      )}

      {data && (
        <OpenBatchDialog
          key={`open-${data.variant.id}-${openBatchDialogOpen ? '1' : '0'}`}
          open={openBatchDialogOpen}
          adminId={admin.id}
          variantId={data.variant.id}
          variantLabel={`${productDisplayLabel(data.product.name, data.variant.variant_name, data.variant.size_label)} (${data.variant.sku})`}
          manilaToday={data.today}
          existingBatchNumbers={batches.map((b) => b.batch_number)}
          sellingUnits={sellingUnits}
          onSuccess={handleStockMutationSuccess}
          onAuthErrorRecheck={onAuthErrorRecheck}
          onClose={() => setOpenBatchDialogOpen(false)}
        />
      )}

      {adjustState && (
        <AdjustStockDialog
          key={`adj-${adjustState.batch.id}-${adjustState.action}-${adjustState.batch.row_version}`}
          open
          action={adjustState.action}
          adminId={admin.id}
          batch={adjustState.batch}
          sellingUnits={sellingUnits}
          onSuccess={handleStockMutationSuccess}
          onRefreshParent={loadBatches}
          onAuthErrorRecheck={onAuthErrorRecheck}
          onClose={() => setAdjustState(null)}
        />
      )}
    </div>
  )
}

export default AdminInventoryBatches
