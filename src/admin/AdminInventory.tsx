import { productDisplayLabel } from '../utils/variantPresentation.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AdminCatalogInventoryServiceError,
  fetchAdminCatalogOptions,
} from '../services/adminCatalogService.ts'
import { fetchAdminInventoryList } from '../services/adminInventoryService.ts'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import type { AdminCatalogCategory } from '../utils/adminCatalogModel.ts'
import {
  formatInventoryStockStatus,
  type AdminInventoryListResponse,
  type AdminInventoryVariantRow,
  type InventoryListStatusFilter,
} from '../utils/adminInventoryModel.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { StockMovementsPanel } from './components/inventory/StockMovementsPanel.tsx'
import { AdminDataTable, type AdminDataColumn } from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import { InventoryAlertCard } from './components/shared/InventoryAlertCard.tsx'
import { StockQuantityDisplay } from './components/shared/StockQuantityDisplay.tsx'

type InventoryTab = 'stock' | 'expiration' | 'movements'

function resolveTab(param: string | null): InventoryTab {
  if (param === 'expiration' || param === 'movements') return param
  return 'stock'
}

const VALID_INVENTORY_STATUSES = new Set<InventoryListStatusFilter>([
  'all',
  'in_stock',
  'low_stock',
  'out_of_stock',
  'expired',
  'expiring',
  'reserved',
  'in_transit',
  'inactive',
  'no_selling_unit',
])

function AdminInventory() {
  const {
    admin,
    operationsSummary,
    fulfillmentOverview,
    refreshOperationsSummary,
    onAuthErrorRecheck,
  } = useAdminOutletContext()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = resolveTab(searchParams.get('tab'))
  const urlStatusParam = searchParams.get('status') as InventoryListStatusFilter | null
  const initialStatus: InventoryListStatusFilter =
    urlStatusParam && VALID_INVENTORY_STATUSES.has(urlStatusParam)
      ? urlStatusParam
      : 'all'

  const [categories, setCategories] = useState<AdminCatalogCategory[]>([])
  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] =
    useState<InventoryListStatusFilter>(initialStatus)
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [result, setResult] = useState<AdminInventoryListResponse | null>(null)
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

  useEffect(() => {
    let active = true
    fetchAdminCatalogOptions()
      .then((opts) => {
        if (active) setCategories(opts.categories)
      })
      .catch(() => {
        // Non-blocking fallback for category dropdown
      })
    return () => {
      active = false
    }
  }, [])

  const loadInventory = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await fetchAdminInventoryList({
        search: appliedSearch,
        categoryId: categoryFilter || null,
        status: statusFilter,
        limit,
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
          : 'Unable to load warehouse inventory.'
      )
    }
  }, [
    admin.id,
    appliedSearch,
    categoryFilter,
    limit,
    offset,
    onAuthErrorRecheck,
    statusFilter,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadInventory()
    })
    return () => {
      active = false
    }
  }, [loadInventory])

  function handleTabChange(nextTab: InventoryTab) {
    if (nextTab === 'stock') {
      setSearchParams(
        statusFilter === 'all' ? {} : { status: statusFilter },
        { replace: true }
      )
    } else {
      setSearchParams({ tab: nextTab }, { replace: true })
    }
  }

  function applyQuickExpirationFilter(nextStatus: InventoryListStatusFilter) {
    setStatusFilter(nextStatus)
    setOffset(0)
    setSearchParams({ status: nextStatus }, { replace: true })
  }

  const columns: AdminDataColumn<AdminInventoryVariantRow>[] = [
    {
      key: 'variant',
      header: 'Product & Variant',
      render: (row) => (
        <div className="adm64-row-title">
          <ProductImageFrame
            variant="admin-thumb"
            variantImagePath={row.variant_image_path}
            productImagePath={row.product_image_path}
            alt={productDisplayLabel(row.product_name, row.variant_name, row.size_label)}
          />
          <div>
            <strong>
              {productDisplayLabel(row.product_name, row.variant_name, row.size_label)}
            </strong>
            <small>
              SKU: <code>{row.sku}</code> · {row.brand_name} · {row.category_name}
            </small>
          </div>
        </div>
      ),
    },
    {
      key: 'catalog_active',
      header: 'Catalog',
      render: (row) => (
        <AdminStatusPill
          label={row.effective_active ? 'Active' : 'Archived'}
          tone={row.effective_active ? 'info' : 'neutral'}
        />
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse Stock',
      render: (row) => (
        <StockQuantityDisplay
          onHand={row.on_hand}
          reserved={row.reserved}
          availableUnexpired={row.available_unexpired}
          expiredOnHand={row.expired_on_hand}
          inTransit={row.in_transit}
        />
      ),
    },
    {
      key: 'expiry',
      header: 'Expiry & Batches',
      render: (row) => (
        <div className="adm64-stock-stack">
          <span>
            {row.batch_count} batch{row.batch_count === 1 ? '' : 'es'}
          </span>
          {row.expiring_pieces > 0 && (
            <small style={{ color: 'var(--admin-warning)' }}>
              {row.expiring_pieces} pcs expiring ≤30d ({row.expiring_batches} batch
              {row.expiring_batches === 1 ? '' : 'es'})
            </small>
          )}
          {row.unknown_expiry_pieces > 0 && (
            <small style={{ color: 'var(--admin-warning)' }}>
              Warning: {row.unknown_expiry_pieces} pcs unknown expiry
            </small>
          )}
          {row.expired_in_transit > 0 && (
            <small style={{ color: 'var(--admin-danger)' }}>
              {row.expired_in_transit} expired pcs in transit
            </small>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Stock Status',
      render: (row) => {
        const badge = formatInventoryStockStatus(row.stock_status)
        return (
          <div className="adm64-stock-stack">
            <AdminStatusPill label={badge.label} tone={badge.tone} />
            <small style={{ color: 'var(--admin-text-muted)', fontSize: 11 }}>
              {row.smallest_unit_pieces
                ? `${Math.floor(row.available_unexpired / row.smallest_unit_pieces)} complete cases · ${row.smallest_unit_pieces} pcs per case`
                : 'No active case'}
            </small>
          </div>
        )
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Link
          to={`/admin/inventory/${row.variant_id}`}
          className="admin-btn admin-btn-primary"
        >
          Manage Batches
        </Link>
      ),
    },
  ]

  const stock = operationsSummary?.stock

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Inventory &amp; Batch Control</h1>
          <p className="admin-page-subtitle">
            Track physical warehouse batches, FEFO expirations, stock movements, and dispatched in-transit quantities separately.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/admin/products" className="admin-btn admin-btn-secondary">
            Manage Products
          </Link>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => {
              void Promise.all([loadInventory(), refreshOperationsSummary()])
            }}
          >
            Refresh Inventory
          </button>
        </div>
      </div>

      {/* Live Global Summary Cards from admin_dashboard + admin_fulfillment_overview */}
      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Warehouse On-Hand</span>
          <span className="adm64-stat-value">
            {stock ? `${stock.on_hand.toLocaleString('en-US')} pcs` : '—'}
          </span>
          <span className="adm64-stat-note">Excludes dispatched in-transit stock</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Reserved Warehouse</span>
          <span className="adm64-stat-value">
            {stock ? `${stock.reserved.toLocaleString('en-US')} pcs` : '—'}
          </span>
          <span className="adm64-stat-note">Protected for active orders</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Available Unexpired</span>
          <span className="adm64-stat-value">
            {stock
              ? `${stock.available_unexpired.toLocaleString('en-US')} pcs`
              : '—'}
          </span>
          <span className="adm64-stat-note">Sellable warehouse inventory</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Expired Warehouse</span>
          <span className="adm64-stat-value">
            {stock
              ? `${stock.expired_on_hand.toLocaleString('en-US')} pcs`
              : '—'}
          </span>
          <span className="adm64-stat-note">On-hand &amp; excluded from sale</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">In Transit (Dispatched)</span>
          <span className="adm64-stat-value">
            {fulfillmentOverview
              ? `${fulfillmentOverview.in_transit_pieces.toLocaleString('en-US')} pcs`
              : '—'}
          </span>
          <span className="adm64-stat-note">
            {fulfillmentOverview
              ? `${fulfillmentOverview.expired_in_transit_pieces.toLocaleString('en-US')} expired in transit`
              : 'Loading live delivery overview'}
          </span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Stock &amp; Expiry Alerts</span>
          <span className="adm64-stat-value">
            {stock
              ? `${stock.low_stock_variants + stock.out_of_stock_variants}`
              : '—'}
          </span>
          <span className="adm64-stat-note">
            {stock
              ? `${stock.low_stock_variants} low · ${stock.out_of_stock_variants} out · ${stock.expiring_batches_30d} exp ≤30d`
              : 'Authoritative backend counts'}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="adm64-tabs" role="tablist" aria-label="Inventory sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'stock'}
          className={`adm64-tab ${activeTab === 'stock' ? 'active' : ''}`}
          onClick={() => handleTabChange('stock')}
        >
          Warehouse Inventory
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'expiration'}
          className={`adm64-tab ${activeTab === 'expiration' ? 'active' : ''}`}
          onClick={() => handleTabChange('expiration')}
        >
          Expiration Monitoring
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'movements'}
          className={`adm64-tab ${activeTab === 'movements' ? 'active' : ''}`}
          onClick={() => handleTabChange('movements')}
        >
          Stock Movements
        </button>
      </div>

      {activeTab === 'expiration' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="adm64-alert-grid">
            <InventoryAlertCard
              title="Expired Warehouse Stock"
              countText={
                stock
                  ? `${stock.expired_on_hand.toLocaleString('en-US')} pcs`
                  : '—'
              }
              description="Expired batches stay visible in the warehouse until confirmed physical disposal via Manage Batches."
              tone="danger"
              actionSlot={
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => applyQuickExpirationFilter('expired')}
                >
                  Filter Expired Variants
                </button>
              }
            />
            <InventoryAlertCard
              title="Expiring Within 30 Days"
              countText={
                stock
                  ? `${stock.expiring_batches_30d.toLocaleString('en-US')} batches`
                  : '—'
              }
              description="FEFO-prioritized batches approaching expiration in Asia/Manila calendar dates."
              tone="warning"
              actionSlot={
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => applyQuickExpirationFilter('expiring')}
                >
                  Filter Expiring Variants
                </button>
              }
            />
            <InventoryAlertCard
              title="Expired In-Transit Goods"
              countText={
                fulfillmentOverview
                  ? `${fulfillmentOverview.expired_in_transit_pieces.toLocaleString('en-US')} pcs`
                  : '—'
              }
              description="Out-for-delivery stock past expiry cannot be completed cleanly—review delivery orders for verified intact return."
              tone={
                fulfillmentOverview &&
                fulfillmentOverview.expired_in_transit_pieces > 0
                  ? 'danger'
                  : 'info'
              }
              actionSlot={
                <Link
                  to="/admin/orders?status=out_for_delivery"
                  className="admin-btn admin-btn-secondary"
                >
                  Inspect Active Deliveries
                </Link>
              }
            />
            <InventoryAlertCard
              title="Expired Reserved Orders & Unknown Expiry"
              countText={
                stock
                  ? `${stock.reserved.toLocaleString('en-US')} reserved pcs`
                  : '—'
              }
              description="Never silently release expired reservations from inventory. Review affected orders in Order Workflow to cancel properly."
              tone="warning"
              actionSlot={
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    onClick={() => applyQuickExpirationFilter('reserved')}
                  >
                    Filter Reserved Stock
                  </button>
                  <Link
                    to="/admin/orders"
                    className="admin-btn admin-btn-secondary"
                  >
                    Order Workflow
                  </Link>
                </div>
              }
            />
          </div>

          <div className="adm64-banner-info">
            Switch to <strong>Warehouse Inventory</strong> filters (<code>Expired</code>, <code>Expiring ≤30d</code>, <code>Reserved</code>, or click a variant below) and open <strong>Manage Batches</strong> to inspect individual FEFO lot expirations or unknown-expiry warnings.
          </div>
        </div>
      )}

      {(activeTab === 'stock' || activeTab === 'expiration') && (
        <>
          <AdminFilterBar
            onSubmit={() => {
              setAppliedSearch(searchDraft.trim())
              setOffset(0)
            }}
            onReset={() => {
              setSearchDraft('')
              setAppliedSearch('')
              setCategoryFilter('')
              setStatusFilter('all')
              setLimit(25)
              setOffset(0)
              if (activeTab === 'stock') {
                setSearchParams({}, { replace: true })
              }
            }}
          >
            <label className="adm64-filter-field search">
              <span>Search (product, SKU, category, batch number)</span>
              <input
                type="text"
                className="adm64-input"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search SKU, product, or batch..."
              />
            </label>

            <label className="adm64-filter-field">
              <span>Category</span>
              <select
                className="adm64-select"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value)
                  setOffset(0)
                }}
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {!c.is_active ? '(Archived)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="adm64-filter-field">
              <span>Inventory Filter</span>
              <select
                className="adm64-select"
                value={statusFilter}
                onChange={(e) => {
                  const next = e.target.value as InventoryListStatusFilter
                  setStatusFilter(next)
                  setOffset(0)
                }}
              >
                <option value="all">All (active &amp; archived)</option>
                <option value="in_stock">In stock</option>
                <option value="low_stock">Low stock (1–5 units)</option>
                <option value="out_of_stock">Out of stock</option>
                <option value="expired">Has expired stock</option>
                <option value="expiring">Expiring ≤30 days</option>
                <option value="reserved">Has reserved stock</option>
                <option value="in_transit">Has in-transit stock</option>
                <option value="inactive">Archived catalog items</option>
                <option value="no_selling_unit">No active online unit</option>
              </select>
            </label>
          </AdminFilterBar>

          <AdminDataTable
            columns={columns}
            rows={result?.variants ?? []}
            rowKey={(r) => r.variant_id}
            loading={loading}
            error={error}
            onRetry={() => void loadInventory()}
            emptyTitle="No matching variant inventory"
            emptyMessage="Try clearing your search or status filter, or create variants and opening stock batches."
            totalCount={result?.total_count ?? 0}
            limit={result?.limit ?? limit}
            offset={result?.offset ?? offset}
            onPageChange={(nextOffset) => setOffset(nextOffset)}
          />
        </>
      )}

      {activeTab === 'movements' && (
        <StockMovementsPanel
          adminId={admin.id}
          onAuthErrorRecheck={onAuthErrorRecheck}
        />
      )}
    </div>
  )
}

export default AdminInventory
