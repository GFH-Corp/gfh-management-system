import { useState, useEffect, useCallback, useRef } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  academicPreview,
  buildVariantPiecesMap,
  fetchCatalog,
  fetchCatalogAvailability,
  formatPhpPrice,
  formatWholesalePackaging,
  getWholesaleAvailability,
} from '../services/catalogService'
import type {
  CatalogCategory,
  CatalogProduct,
  CatalogSellingUnit,
  CatalogVariant,
} from '../services/catalogService'
import { useCart } from '../context/CartContext'
import { useCheckout } from '../context/CheckoutContext'
import { UNSUPPORTED_BROWSER_STORAGE_MESSAGE } from '../utils/cartStorage.ts'
import AccountNav from '../components/AccountNav'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import './ProductCatalog.css'

function FilterIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 5H21L14 13V20L10 18V13L3 5Z" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 11A8 8 0 0 0 5.6 6.3L4 8" />
      <path d="M4 4V8H8" />
      <path d="M4 13A8 8 0 0 0 18.4 17.7L20 16" />
      <path d="M20 20V16H16" />
    </svg>
  )
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={open ? 'catalog-chevron open' : 'catalog-chevron'}
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9L12 15L18 9" />
    </svg>
  )
}

function CategoryBadgeIcon({ category }: { category: string }) {
  switch (category) {
    case 'Beverages':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 2h8l-1 19a2 2 0 0 1-2 1h-2a2 2 0 0 1-2-1L8 2Z" />
          <path d="M7 7h10" />
        </svg>
      )
    case 'Coffee & Dairy':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
          <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
        </svg>
      )
    case 'Snacks & Confectionery':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 3h12l-1.5 18h-9L6 3Z" />
          <path d="M6 7h12" />
        </svg>
      )
    case 'Biscuits':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <circle cx="9.5" cy="10" r="1" fill="currentColor" />
          <circle cx="14.5" cy="10.5" r="1" fill="currentColor" />
          <circle cx="11.5" cy="14.5" r="1" fill="currentColor" />
        </svg>
      )
    case 'Canned Goods':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <ellipse cx="12" cy="5" rx="7" ry="2.5" />
          <path d="M5 5v14c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5" />
          <path d="M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
        </svg>
      )
    case 'Noodles & Grains':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 11h16a8 8 0 0 1-16 0Z" />
          <path d="M9 19h6" />
          <path d="M8 4v4M12 3v5M16 4v4" />
        </svg>
      )
    case 'Condiments & Pantry':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 3h6v3l2 3v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9l2-3V3Z" />
          <path d="M7 13h10" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      )
  }
}

function formatCardProductTitle(
  product: CatalogProduct,
  variant: CatalogVariant,
  unit: CatalogSellingUnit | undefined
) {
  const baseParts = [product.brandName, product.name]
  if (
    variant.variantName &&
    variant.variantName.toLowerCase() !== product.name.toLowerCase()
  ) {
    baseParts.push(variant.variantName)
  }
  const base = baseParts.join(' ').trim()
  if (!unit || base.toLowerCase().endsWith(unit.unitName.toLowerCase())) {
    return base
  }
  return `${base} ${unit.unitName}`
}

type CatalogCardItem = {
  key: string
  product: CatalogProduct
  variant: CatalogVariant
  unit: CatalogSellingUnit | undefined
  title: string
  packagingLabel: string
}

function ProductCatalog() {
  const navigate = useNavigate()
  const { cartCount, cartItems, storageSyncSupported, addToCart } = useCart()
  const { customer } = useCheckout()

  const [dbCategories, setDbCategories] = useState<CatalogCategory[]>([])
  const [dbProducts, setDbProducts] = useState<CatalogProduct[]>([])
  const [availabilityMap, setAvailabilityMap] = useState<Map<string, number>>(
    () => new Map()
  )
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [reloadNonce, setReloadNonce] = useState(0)
  const [recentlyAddedKey, setRecentlyAddedKey] = useState<string | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [])

  const loadCatalog = useCallback(() => {
    setLoading(true)
    setLoadError('')
    setReloadNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([fetchCatalog(), fetchCatalogAvailability()])
      .then(([snapshot, availability]) => {
        if (!active) return
        setDbCategories(snapshot.categories)
        setDbProducts(snapshot.products)
        setAvailabilityMap(availability)
      })
      .catch((err) => {
        if (!active) return
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load the product catalog right now.'
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [reloadNonce])

  const [searchParams, setSearchParams] = useSearchParams()

  const categoryNames = ['All Products', ...dbCategories.map((c) => c.name)]
  const requestedCategory = searchParams.get('category')

  const selectedCategory =
    requestedCategory &&
    (loading || categoryNames.includes(requestedCategory))
      ? requestedCategory
      : 'All Products'

  function setSelectedCategory(category: string) {
    if (category === 'All Products') {
      setSearchParams({})
    } else {
      setSearchParams({ category })
    }
  }

  const [selectedBrands, setSelectedBrands] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState(
    searchParams.get('search') || ''
  )
  const [sortBy, setSortBy] = useState('default')
  const [brandExpanded, setBrandExpanded] = useState(true)
  const [categoryExpanded, setCategoryExpanded] = useState(true)
  const [brandSearch, setBrandSearch] = useState('')
  const [allProductsChosen, setAllProductsChosen] = useState(false)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  const categoryProducts = dbProducts.filter(
    (product) =>
      selectedCategory === 'All Products' ||
      product.categoryName === selectedCategory
  )

  const availableBrands = [
    ...new Set(categoryProducts.map((product) => product.brandName)),
  ].sort((a, b) => a.localeCompare(b))

  const visibleBrands = availableBrands.filter((brand) =>
    brand.toLowerCase().includes(brandSearch.trim().toLowerCase())
  )

  function isCategoryHighlighted(category: string) {
    if (category === 'All Products') {
      return allProductsChosen && selectedCategory === 'All Products'
    }
    return selectedCategory === category
  }

  const categoryVariants: CatalogCardItem[] = categoryProducts.flatMap(product =>
    product.variants.map(variant => {
      const unit = variant.sellingUnits.at(0)
      return {
        key: variant.id,
        product,
        variant,
        unit,
        title: formatCardProductTitle(product, variant, unit),
        packagingLabel: unit ? formatWholesalePackaging(variant, unit) : variant.sizeLabel,
      }
    })
  )

  const filteredVariants = categoryVariants.filter((entry) => {
    const query = searchQuery.trim().toLowerCase()

    const matchesSearch =
      !query ||
      entry.title.toLowerCase().includes(query) ||
      entry.product.name.toLowerCase().includes(query) ||
      entry.product.brandName.toLowerCase().includes(query) ||
      entry.variant.variantName.toLowerCase().includes(query) ||
      entry.variant.sku.toLowerCase().includes(query) ||
      entry.unit?.unitName.toLowerCase().includes(query) ||
      entry.packagingLabel.toLowerCase().includes(query)

    const matchesBrand =
      selectedBrands.length === 0 ||
      selectedBrands.includes(entry.product.brandName)

    return matchesSearch && matchesBrand
  })

  const sortedVariants = [...filteredVariants].sort((a, b) => {
    if (sortBy === 'price-low' || sortBy === 'price-high') {
      if (!a.unit || !b.unit) return Number(Boolean(b.unit)) - Number(Boolean(a.unit))
      return sortBy === 'price-low' ? a.unit.price - b.unit.price : b.unit.price - a.unit.price
    }
    switch (sortBy) {
      case 'name-az':
        return a.title.localeCompare(b.title)

      case 'name-za':
        return b.title.localeCompare(a.title)

      default:
        return 0
    }
  })

  const [requestedPage, setRequestedPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil(sortedVariants.length / 9))
  const page = Math.min(requestedPage, pageCount)
  const visibleVariants = sortedVariants.slice((page - 1) * 9, page * 9)

  function handleCategoryChange(category: string) {
    setRequestedPage(1)
    setAllProductsChosen(category === 'All Products')
    setSelectedCategory(category)
    setSelectedBrands([])
    setMobileFiltersOpen(false)
  }

  function handleBrandChange(brand: string) {
    setRequestedPage(1)
    setSelectedBrands((previous) =>
      previous.includes(brand)
        ? previous.filter((item) => item !== brand)
        : [...previous, brand]
    )
  }

  function clearFilters() {
    setRequestedPage(1)
    setSelectedCategory('All Products')
    setSelectedBrands([])
    setSearchQuery('')
    setBrandSearch('')
    setAllProductsChosen(false)
    setSortBy('default')
  }

  function openProductDetails(
    productId: string,
    variantId: string
  ) {
    navigate(
      `/products/${productId}?variant=${encodeURIComponent(variantId)}`
    )
  }

  function handleCardKeyDown(
    event: KeyboardEvent<HTMLElement>,
    productId: string,
    variantId: string
  ) {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openProductDetails(productId, variantId)
    }
  }

  function handleQuickAddToCart(
    event: MouseEvent<HTMLButtonElement>,
    entry: CatalogCardItem,
    availablePieces: number | null
  ) {
    event.stopPropagation()
    if (!entry.unit) return

    const added = addToCart(
      entry.product.id,
      entry.variant.id,
      entry.unit.id,
      entry.unit.unitName,
      1,
      {
        availablePieces,
        piecesByUnitId: buildVariantPiecesMap(entry.variant),
      }
    )
    if (!added) return

    setRecentlyAddedKey(entry.key)
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setRecentlyAddedKey((current) =>
        current === entry.key ? null : current
      )
    }, 1300)
  }

  return (
    <div className="catalog-page">
      {/* TOP BAR WITH CENTERED PILL SEARCH & CART PILL */}
      <header className="catalog-header">
        <Link to={customer ? '/products' : '/'} className="catalog-brand">
          <h2>GFH Corp</h2>
          <span>FOOD &amp; BEVERAGES</span>
        </Link>

        <div className="catalog-header-search">
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M16 16L21 21" />
          </svg>

          <input
            type="search"
            placeholder="Search products or brands..."
            aria-label="Search products or brands"
            value={searchQuery}
            onChange={(event) => { setRequestedPage(1); setSearchQuery(event.target.value) }}
          />
        </div>

        <div className="catalog-header-actions">
          <Link
            to="/cart"
            className="catalog-cart-pill"
            aria-label={`Shopping cart with ${cartCount} item(s)`}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 3h2l2.6 12.4a1.5 1.5 0 0 0 1.5 1.2h9.7a1.5 1.5 0 0 0 1.5-1.1L22 7H6" />
              <circle cx="9.5" cy="20.5" r="1.5" />
              <circle cx="18" cy="20.5" r="1.5" />
            </svg>
            <span>{cartCount}</span>
          </Link>

          <AccountNav />
        </div>
      </header>

      {/* FULL-WIDTH SPLIT WORKSPACE */}
      <div className="catalog-workspace">
        {/* LEFT NAVIGATION + CATEGORIES + BRANDS RAIL */}
        <aside
          id="catalog-filter-panel"
          className={
            mobileFiltersOpen
              ? 'catalog-sidebar mobile-open'
              : 'catalog-sidebar'
          }
          aria-label="Store navigation and product filters"
        >
          <div className="catalog-sidebar-body">
            {/* Quick navigation (Home for guests only, Orders, Account) */}
            <nav className="catalog-rail-nav" aria-label="Customer navigation">
              {!customer && (
                <Link to="/" className="catalog-rail-link">
                  <span className="catalog-rail-icon" aria-hidden="true">
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                      <polyline points="9 22 9 12 15 12 15 22" />
                    </svg>
                  </span>
                  <span>Home</span>
                </Link>
              )}

              <Link to="/account?tab=orders" className="catalog-rail-link">
                <span className="catalog-rail-icon" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <polyline points="12 7 12 12 15.5 14" />
                  </svg>
                </span>
                <span>Orders</span>
              </Link>

              <Link to="/account" className="catalog-rail-link">
                <span className="catalog-rail-icon" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="9.5" r="3" />
                    <path d="M6.8 18.2a6 6 0 0 1 10.4 0" />
                  </svg>
                </span>
                <span>Account</span>
              </Link>
            </nav>

            {/* Categories */}
            <section className="catalog-filter-section">
              <button
                type="button"
                className="catalog-section-toggle"
                aria-expanded={categoryExpanded}
                onClick={() => setCategoryExpanded(!categoryExpanded)}
              >
                <span>Categories</span>
                <Chevron open={categoryExpanded} />
              </button>

              {categoryExpanded && (
                <div className="catalog-categories">
                  {categoryNames.map((category) => {
                    const isActive = isCategoryHighlighted(category)

                    return (
                      <button
                        type="button"
                        key={category}
                        className={
                          isActive
                            ? 'catalog-category active'
                            : 'catalog-category'
                        }
                        aria-pressed={isActive}
                        onClick={() => handleCategoryChange(category)}
                      >
                        <span className="catalog-cat-badge" aria-hidden="true">
                          <CategoryBadgeIcon category={category} />
                        </span>
                        <span className="catalog-cat-label">{category}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Dynamic brand filters */}
            <section className="catalog-filter-section">
              <button
                type="button"
                className="catalog-section-toggle"
                aria-expanded={brandExpanded}
                onClick={() => setBrandExpanded(!brandExpanded)}
              >
                <span>Brands</span>
                <Chevron open={brandExpanded} />
              </button>

              {brandExpanded && (
                <>
                  <input
                    type="search"
                    className="catalog-brand-search"
                    placeholder="Find a brand..."
                    aria-label="Find a brand"
                    value={brandSearch}
                    onChange={(event) => setBrandSearch(event.target.value)}
                  />

                  <div className="catalog-brand-list">
                    {!brandSearch.trim() && (
                      <label
                        className={
                          selectedBrands.length === 0
                            ? 'catalog-brand-option selected'
                            : 'catalog-brand-option'
                        }
                      >
                        <input
                          type="checkbox"
                          checked={selectedBrands.length === 0}
                          onChange={() => { setRequestedPage(1); setSelectedBrands([]) }}
                        />
                        <span className="catalog-checkbox" aria-hidden="true" />
                        <span className="catalog-brand-label">All brands</span>
                      </label>
                    )}

                    {visibleBrands.map((brand) => (
                      <label
                        key={brand}
                        className={
                          selectedBrands.includes(brand)
                            ? 'catalog-brand-option selected'
                            : 'catalog-brand-option'
                        }
                      >
                        <input
                          type="checkbox"
                          checked={selectedBrands.includes(brand)}
                          onChange={() => handleBrandChange(brand)}
                        />
                        <span className="catalog-checkbox" aria-hidden="true" />
                        <span className="catalog-brand-label">{brand}</span>
                      </label>
                    ))}

                    {visibleBrands.length === 0 && (
                      <p className="catalog-no-brands">No brands available</p>
                    )}
                  </div>
                </>
              )}
            </section>

            <button
              type="button"
              className="catalog-clear-filters"
              onClick={clearFilters}
            >
              <RefreshIcon />
              Clear all filters
            </button>
          </div>
        </aside>

        {/* FULL-SPACE PRODUCT PANEL */}
        <main className="catalog-results">
          <div className="catalog-sheet">
            {!storageSyncSupported && (
              <p
                role="alert"
                style={{
                  margin: '0 0 16px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '13px',
                }}
              >
                {UNSUPPORTED_BROWSER_STORAGE_MESSAGE}
              </p>
            )}
            {academicPreview && <p>Academic preview ? Simulated case prices. Ordering unavailable.</p>}
            <div className="catalog-results-bar">
              <div className="catalog-results-heading">
                <h1>{selectedCategory}</h1>
                <p aria-live="polite">
                  {loading
                    ? 'Loading catalog...'
                    : `${sortedVariants.length} ${
                        sortedVariants.length === 1 ? 'item' : 'items'
                      } found`}
                </p>
              </div>

              <div className="catalog-results-controls">
                <select
                  className="catalog-sort"
                  aria-label="Sort products"
                  value={sortBy}
                  onChange={(event) => { setRequestedPage(1); setSortBy(event.target.value) }}
                >
                  <option value="default">Sort by: Default</option>
                  <option value="price-low">Price: Low to high</option>
                  <option value="price-high">Price: High to low</option>
                  <option value="name-az">Name: A–Z</option>
                  <option value="name-za">Name: Z–A</option>
                </select>

                <button
                  type="button"
                  className="catalog-mobile-filter"
                  aria-expanded={mobileFiltersOpen}
                  aria-controls="catalog-filter-panel"
                  onClick={() => setMobileFiltersOpen(!mobileFiltersOpen)}
                >
                  <FilterIcon />
                  Filters
                </button>
              </div>
            </div>

            {loading ? (
              <div className="catalog-empty" role="status" aria-live="polite">
                <h2>Loading products...</h2>
                <p>Fetching the latest wholesale catalog from GFH Corp.</p>
              </div>
            ) : loadError ? (
              <div className="catalog-empty" role="alert">
                <h2>Unable to load catalog</h2>
                <p>{loadError}</p>
                <button
                  type="button"
                  className="catalog-clear-filters"
                  onClick={() => void loadCatalog()}
                >
                  <RefreshIcon />
                  Try again
                </button>
              </div>
            ) : dbProducts.length === 0 ? (
              <div className="catalog-empty">
                <h2>No products available</h2>
                <p>
                  Our wholesale catalog is currently empty. Please check back
                  soon.
                </p>
              </div>
            ) : sortedVariants.length > 0 ? (
              <div className="catalog-product-grid">
                {visibleVariants.map((entry) => {
                  const { product, variant, unit, title, packagingLabel } = entry
                  const availablePieces = availabilityMap.has(variant.id)
                    ? (availabilityMap.get(variant.id) ?? null)
                    : null
                  const stockInfo = getWholesaleAvailability(
                    availablePieces,
                    unit?.piecesPerUnit
                  )

                  const usedPieces = cartItems
                    .filter((item) => item.variantId === variant.id)
                    .reduce((sum, item) => {
                      const matchedUnit = variant.sellingUnits.find(
                        (u) => u.id === item.sellingUnitId
                      )
                      return (
                        sum +
                        (matchedUnit
                          ? item.quantity * matchedUnit.piecesPerUnit
                          : 0)
                      )
                    }, 0)

                  const canAddMore =
                    unit !== undefined && stockInfo.availablePieces !== null &&
                    stockInfo.availablePieces - usedPieces >= unit.piecesPerUnit
                  const justAdded = recentlyAddedKey === entry.key

                  const stockClassName =
                    stockInfo.kind === 'in_stock'
                      ? 'catalog-stock in-stock'
                      : stockInfo.kind === 'low_stock'
                        ? 'catalog-stock low-stock'
                        : 'catalog-stock out-of-stock'

                  return (
                    <article
                      key={entry.key}
                      className="catalog-product-card"
                      role="link"
                      tabIndex={0}
                      aria-label={`View details for ${title}, ${variant.sizeLabel}`}
                      onClick={() =>
                        openProductDetails(product.id, variant.id)
                      }
                      onKeyDown={(event) =>
                        handleCardKeyDown(
                          event,
                          product.id,
                          variant.id
                        )
                      }
                    >
                      <ProductImageFrame
                        variant="catalog"
                        className="catalog-product-image"
                        variantImagePath={variant.imagePath}
                        
                        alt={title}
                        categoryName={product.categoryName}
                      />

                      <div className="catalog-product-info">
                        <h3 className="catalog-product-name">{title}</h3>

                        <p className="catalog-packaging">{packagingLabel}</p>

                        <span className={stockClassName}>
                          <span
                            className="catalog-stock-dot"
                            aria-hidden="true"
                          />
                          {stockInfo.label}
                          {stockInfo.availableUnits > 0 && ` · ${stockInfo.availableUnits} cases`}
                        </span>

                        {unit && <div className="catalog-price-row">
                          <span className="catalog-product-price">
                            {formatPhpPrice(unit.price)}
                          </span>
                          <span className="catalog-price-unit">
                            per {unit.unitName.toLowerCase()}
                          </span>
                        </div>}

                        <button
                          type="button"
                          className={
                            justAdded
                              ? 'catalog-add-cart added'
                              : 'catalog-add-cart'
                          }
                          disabled={!storageSyncSupported || !canAddMore}
                          onClick={(event) =>
                            handleQuickAddToCart(event, entry, availablePieces)
                          }
                        >
                          {justAdded ? (
                            <>
                              <svg
                                width="17"
                                height="17"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                              Added to cart
                            </>
                          ) : stockInfo.kind === 'unavailable' ? (
                            stockInfo.label
                          ) : stockInfo.availableUnits <= 0 ? (
                            'Out of Stock'
                          ) : !canAddMore ? (
                            'Max stock in cart'
                          ) : (
                            <>
                              <svg
                                width="17"
                                height="17"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.1"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M12 5v14" />
                                <path d="M5 12h14" />
                              </svg>
                              Add to cart
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="catalog-empty">
                <h2>No products found</h2>
                <p>Try another search term, category, or brand filter.</p>
                <button
                  type="button"
                  className="catalog-clear-filters"
                  onClick={clearFilters}
                >
                  <RefreshIcon />
                  Clear all filters
                </button>
              </div>
            )}
            {pageCount > 1 && <nav className="catalog-pagination" aria-label="Catalog pages">
              <button type="button" disabled={page === 1} onClick={() => setRequestedPage(page - 1)}>Previous</button>
              <span aria-live="polite">Page {page} of {pageCount}</span>
              <button type="button" disabled={page === pageCount} onClick={() => setRequestedPage(page + 1)}>Next</button>
            </nav>}
          </div>
        </main>
      </div>
    </div>
  )
}

export default ProductCatalog
