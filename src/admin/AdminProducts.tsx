import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AdminCatalogInventoryServiceError,
  fetchAdminCatalogList,
  fetchAdminCatalogOptions,
  saveAdminCatalogEntity,
} from '../services/adminCatalogService.ts'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import {
  createFrozenCatalogSubmission,
  describeProductVisibilityState,
  type AdminCatalogListProduct,
  type AdminCatalogListResponse,
  type AdminCatalogOptionsResponse,
  type CatalogListStatusFilter,
  type FrozenCatalogSubmission,
} from '../utils/adminCatalogModel.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { BrandsManager } from './components/catalog/BrandsManager.tsx'
import { CategoriesManager } from './components/catalog/CategoriesManager.tsx'
import { AdminConfirmDialog } from './components/shared/AdminConfirmDialog.tsx'
import { AdminDataTable, type AdminDataColumn } from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'

type ProductsTab = 'products' | 'categories' | 'brands'

function resolveTab(param: string | null): ProductsTab {
  if (param === 'categories' || param === 'brands') return param
  return 'products'
}

function AdminProducts() {
  const { admin, refreshOperationsSummary, onAuthErrorRecheck } =
    useAdminOutletContext()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = resolveTab(searchParams.get('tab'))

  const [options, setOptions] = useState<AdminCatalogOptionsResponse | null>(null)
  const [optionsLoading, setOptionsLoading] = useState(true)
  const [optionsError, setOptionsError] = useState('')

  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [brandFilter, setBrandFilter] = useState('')
  const [statusFilter, setStatusFilter] =
    useState<CatalogListStatusFilter>('all')
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [listResult, setListResult] = useState<AdminCatalogListResponse | null>(
    null
  )
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [bannerSuccess, setBannerSuccess] = useState('')

  const [toggleProductTarget, setToggleProductTarget] =
    useState<AdminCatalogListProduct | null>(null)
  const [mutating, setMutating] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenCatalogSubmission<'product'> | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const optionsSeqRef = useRef(0)
  const listSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadOptions = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++optionsSeqRef.current
    setOptionsLoading(true)
    setOptionsError('')
    try {
      const data = await fetchAdminCatalogOptions()
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          optionsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setOptions(data)
      setOptionsLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          optionsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setOptionsLoading(false)
      if (
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setOptionsError(
        err instanceof Error
          ? err.message
          : 'Unable to load catalog categories and brands.'
      )
    }
  }, [admin.id, onAuthErrorRecheck])

  const loadProducts = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++listSeqRef.current
    setListLoading(true)
    setListError('')
    try {
      const data = await fetchAdminCatalogList({
        search: appliedSearch,
        categoryId: categoryFilter || null,
        brandId: brandFilter || null,
        status: statusFilter,
        limit,
        offset,
      })
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          listSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setListResult(data)
      setListLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          listSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setListLoading(false)
      if (
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setListError(
        err instanceof Error
          ? err.message
          : 'Unable to load catalog products.'
      )
    }
  }, [
    admin.id,
    appliedSearch,
    brandFilter,
    categoryFilter,
    limit,
    offset,
    onAuthErrorRecheck,
    statusFilter,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadOptions()
        void loadProducts()
      }
    })
    return () => {
      active = false
    }
  }, [loadOptions, loadProducts])

  async function reloadAllCatalog() {
    await Promise.all([loadOptions(), loadProducts(), refreshOperationsSummary()])
  }

  function handleTabChange(nextTab: ProductsTab) {
    setBannerSuccess('')
    if (nextTab === 'products') {
      setSearchParams({}, { replace: true })
    } else {
      setSearchParams({ tab: nextTab }, { replace: true })
    }
  }

  async function executeToggleArchive(
    submission: FrozenCatalogSubmission<'product'>,
    successText: string
  ) {
    if (mutating) return
    const reqAdmin = admin.id
    setMutating(true)
    setDialogError('')
    setBannerSuccess('')

    try {
      const res = await saveAdminCatalogEntity(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setMutating(false)
      setUncertainSub(null)
      setToggleProductTarget(null)
      setBannerSuccess(
        res.replayed
          ? `${successText} (Confirmed from existing request receipt.)`
          : successText
      )
      await reloadAllCatalog()
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setMutating(false)

      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainSub(null)
          setDialogError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainSub(submission)
          setDialogError(c.userMessage)
          return
        }
        setUncertainSub(null)
        setDialogError(c.userMessage)
        if (c.shouldRefresh) {
          await reloadAllCatalog()
        }
        return
      }

      setUncertainSub(submission)
      setDialogError(
        'Could not confirm catalog update. Refresh or retry the exact request.'
      )
    }
  }

  function handleConfirmToggleProduct() {
    if (!toggleProductTarget) return
    const nextActive = !toggleProductTarget.is_active
    const frozen = createFrozenCatalogSubmission({
      ownerId: admin.id,
      entity: 'product',
      entityId: toggleProductTarget.id,
      expectedVersion: toggleProductTarget.row_version,
      data: {
        name: toggleProductTarget.name,
        category_id: toggleProductTarget.category_id,
        brand_id: toggleProductTarget.brand_id,
        description: toggleProductTarget.description,
        image_path: toggleProductTarget.image_path,
        is_active: nextActive,
      },
    })
    void executeToggleArchive(
      frozen,
      nextActive ? 'Product restored.' : 'Product archived.'
    )
  }

  const categoryActiveMap = new Map(
    (options?.categories ?? []).map((c) => [c.id, c.is_active])
  )
  const brandActiveMap = new Map(
    (options?.brands ?? []).map((b) => [b.id, b.is_active])
  )

  const columns: AdminDataColumn<AdminCatalogListProduct>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div className="adm64-row-title">
          <ProductImageFrame
            variant="admin-thumb"
            productImagePath={row.image_path}
            alt={row.name}
          />
          <div>
            <strong>{row.name}</strong>
            <small>
              {row.brand_name} · {row.category_name} · v{row.row_version}
            </small>
          </div>
        </div>
      ),
    },
    {
      key: 'variants',
      header: 'Variants',
      render: (row) => <strong>{row.variant_count}</strong>,
    },
    {
      key: 'units',
      header: 'Case Configurations',
      render: (row) => (
        <div className="adm64-stock-stack">
          <strong>{row.unit_count} total</strong>
          <small style={{ color: 'var(--admin-text-secondary)' }}>
            {row.online_unit_count} online-enabled
          </small>
        </div>
      ),
    },
    {
      key: 'visibility',
      header: 'Catalog Visibility',
      render: (row) => {
        const vis = describeProductVisibilityState({
          productActive: row.is_active,
          categoryActive: categoryActiveMap.get(row.category_id) ?? true,
          brandActive: brandActiveMap.get(row.brand_id) ?? true,
          effectiveActive: row.effective_active,
          onlineUnitCount: row.online_unit_count,
          totalUnitCount: row.unit_count,
        })
        return (
          <div className="adm64-stock-stack">
            <AdminStatusPill label={vis.badgeLabel} tone={vis.tone} />
            <small style={{ color: 'var(--admin-text-muted)', fontSize: 11 }}>
              {row.is_active ? 'Local: Active' : 'Local: Draft / Archived'}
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
        <div style={{ display: 'inline-flex', gap: 8 }}>
          <Link
            to={`/admin/products/${row.id}`}
            className="admin-btn admin-btn-primary"
          >
            Manage
          </Link>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => {
              setToggleProductTarget(row)
              setDialogError('')
              setUncertainSub(null)
            }}
          >
            {row.is_active ? 'Archive' : 'Restore'}
          </button>
        </div>
      ),
    },
  ]

  const counts = options?.counts

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Products &amp; Wholesale Catalog</h1>
          <p className="admin-page-subtitle">
            Manage products, categories, brands, SKU variants, case wholesale pricing, and Storage images.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/admin/inventory" className="admin-btn admin-btn-secondary">
            Go to Inventory
          </Link>
          <Link to="/admin/products/new" className="admin-btn admin-btn-primary">
            + Add Product
          </Link>
        </div>
      </div>

      {/* Live Catalog Statistics */}
      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Catalog Products</span>
          <span className="adm64-stat-value">
            {counts ? counts.products : '—'}
          </span>
          <span className="adm64-stat-note">
            {counts ? `${counts.active_products} active · ${counts.online_products} online` : 'Loading...'}
          </span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">SKU Variants</span>
          <span className="adm64-stat-value">
            {counts ? counts.variants : '—'}
          </span>
          <span className="adm64-stat-note">Active &amp; archived</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Case Configurations</span>
          <span className="adm64-stat-value">
            {counts ? counts.selling_units : '—'}
          </span>

        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Categories</span>
          <span className="adm64-stat-value">
            {counts ? counts.categories : '—'}
          </span>
          <span className="adm64-stat-note">Excludes "All Products" filter</span>
        </div>
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Brands</span>
          <span className="adm64-stat-value">
            {counts ? counts.brands : '—'}
          </span>
          <span className="adm64-stat-note">Managed catalog brands</span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div className="adm64-tabs" role="tablist" aria-label="Catalog sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'products'}
            className={`adm64-tab ${activeTab === 'products' ? 'active' : ''}`}
            onClick={() => handleTabChange('products')}
          >
            Products
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'categories'}
            className={`adm64-tab ${activeTab === 'categories' ? 'active' : ''}`}
            onClick={() => handleTabChange('categories')}
          >
            Categories
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'brands'}
            className={`adm64-tab ${activeTab === 'brands' ? 'active' : ''}`}
            onClick={() => handleTabChange('brands')}
          >
            Brands
          </button>
        </div>

        <button
          type="button"
          className="admin-btn admin-btn-secondary"
          onClick={() => void reloadAllCatalog()}
        >
          Refresh Catalog
        </button>
      </div>

      {bannerSuccess && (
        <div className="adm64-banner-info" role="status">
          {bannerSuccess}
        </div>
      )}

      {activeTab === 'products' && (
        <>
          <div className="adm64-banner-info">
            <strong>Visibility vs. Availability:</strong> A locally active product also requires active parent Category &amp; Brand, at least one active online-enabled case unit, and physical unexpired warehouse stock before customers can purchase it online.
          </div>

          <AdminFilterBar
            onSubmit={() => {
              setAppliedSearch(searchDraft.trim())
              setOffset(0)
            }}
            onReset={() => {
              setSearchDraft('')
              setAppliedSearch('')
              setCategoryFilter('')
              setBrandFilter('')
              setStatusFilter('all')
              setLimit(25)
              setOffset(0)
            }}
          >
            <label className="adm64-filter-field search">
              <span>Search (name, SKU, brand, category)</span>
              <input
                type="text"
                className="adm64-input"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search products or SKU..."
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
                {(options?.categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {!c.is_active ? '(Archived)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="adm64-filter-field">
              <span>Brand</span>
              <select
                className="adm64-select"
                value={brandFilter}
                onChange={(e) => {
                  setBrandFilter(e.target.value)
                  setOffset(0)
                }}
              >
                <option value="">All brands</option>
                {(options?.brands ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {!b.is_active ? '(Archived)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="adm64-filter-field">
              <span>Visibility</span>
              <select
                className="adm64-select"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as CatalogListStatusFilter)
                  setOffset(0)
                }}
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Draft / Archived</option>
                <option value="online">Online eligible</option>
                <option value="offline">Offline / Incomplete</option>
              </select>
            </label>
          </AdminFilterBar>

          <AdminDataTable
            columns={columns}
            rows={listResult?.products ?? []}
            rowKey={(r) => r.id}
            loading={listLoading}
            error={listError}
            onRetry={() => void loadProducts()}
            emptyTitle="No matching catalog products"
            emptyMessage="Try clearing your search or visibility filters, or create a new draft product."
            totalCount={listResult?.total_count ?? 0}
            limit={listResult?.limit ?? limit}
            offset={listResult?.offset ?? offset}
            onPageChange={(nextOffset) => setOffset(nextOffset)}
          />
        </>
      )}

      {activeTab === 'categories' && (
        <CategoriesManager
          adminId={admin.id}
          categories={options?.categories ?? []}
          loading={optionsLoading}
          error={optionsError}
          onRetryLoad={() => void loadOptions()}
          onReloadOptions={reloadAllCatalog}
          onAuthErrorRecheck={onAuthErrorRecheck}
        />
      )}

      {activeTab === 'brands' && (
        <BrandsManager
          adminId={admin.id}
          brands={options?.brands ?? []}
          loading={optionsLoading}
          error={optionsError}
          onRetryLoad={() => void loadOptions()}
          onReloadOptions={reloadAllCatalog}
          onAuthErrorRecheck={onAuthErrorRecheck}
        />
      )}

      <AdminConfirmDialog
        open={Boolean(toggleProductTarget)}
        title={
          toggleProductTarget?.is_active ? 'Archive Product' : 'Restore Product'
        }
        subtitle={toggleProductTarget ? toggleProductTarget.name : undefined}
        warningText={
          toggleProductTarget?.is_active
            ? 'Archiving this product hides all of its variants and wholesale selling units from the online storefront without cancelling existing orders or deleting batch inventory.'
            : 'Restoring activates this product locally. Online storefront visibility still requires active parent Category & Brand plus active, online-enabled selling units.'
        }
        confirmLabel={
          toggleProductTarget?.is_active ? 'Confirm Archive' : 'Confirm Restore'
        }
        danger={Boolean(toggleProductTarget?.is_active)}
        submitting={mutating}
        uncertainRetryAvailable={Boolean(uncertainSub)}
        errorMessage={dialogError}
        onConfirm={handleConfirmToggleProduct}
        onRetrySameRequest={() => {
          if (uncertainSub) {
            void executeToggleArchive(
              uncertainSub,
              toggleProductTarget?.is_active
                ? 'Product archived.'
                : 'Product restored.'
            )
          }
        }}
        onRefresh={() => {
          setUncertainSub(null)
          void reloadAllCatalog()
        }}
        onClose={() => {
          setToggleProductTarget(null)
          setUncertainSub(null)
        }}
      />
    </div>
  )
}

export default AdminProducts
