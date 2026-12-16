import { visibleVariantName, variantDisplayLabel } from '../utils/variantPresentation.ts'
import { useCallback, useEffect, useState } from 'react'
import {
  Link,
  useParams,
  useNavigate,
  useSearchParams,
} from 'react-router-dom'
import {
  academicPreview,
  buildVariantPiecesMap,
  fetchCatalogAvailability,
  fetchProductById,
  formatPhpPrice,
  formatWholesalePackaging,
  getWholesaleAvailability,
} from '../services/catalogService'
import type { CatalogProduct } from '../services/catalogService'
import { useCart } from '../context/CartContext'
import { useCheckout } from '../context/CheckoutContext'
import { UNSUPPORTED_BROWSER_STORAGE_MESSAGE } from '../utils/cartStorage.ts'
import AccountNav from '../components/AccountNav'
import { catalogTitle, localVariantPhoto, previewNotice, previewStockLabel } from '../utils/catalogPresentation'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import './ProductDetails.css'

function ProductDetails() {
  const { addToCart, cartCount, cartItems, storageSyncSupported } = useCart()
  const { customer } = useCheckout()
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [product, setProduct] = useState<CatalogProduct | null>(null)
  const [availabilityMap, setAvailabilityMap] = useState<Map<string, number>>(
    () => new Map()
  )
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [quantity, setQuantity] = useState(1)
  const [addedFeedback, setAddedFeedback] = useState(false)
  const [cartError, setCartError] = useState('')

  const loadProduct = useCallback(() => {
    setLoading(true)
    setLoadError('')
    setReloadNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    let active = true
    if (!id) {
      Promise.resolve().then(() => {
        if (!active) return
        setProduct(null)
        setLoading(false)
      })
      return () => {
        active = false
      }
    }

    Promise.all([fetchProductById(id), fetchCatalogAvailability()])
      .then(([result, availability]) => {
        if (!active) return
        setProduct(result)
        setAvailabilityMap(availability)
      })
      .catch((err) => {
        if (!active) return
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load product details right now.'
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [id, reloadNonce])

  if (loading) {
    return (
      <div className="product-not-found" role="status" aria-live="polite">
        <h2>Loading product...</h2>
        <p>Fetching product details from GFH Corp.</p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="product-not-found" role="alert">
        <h2>Unable to load product</h2>
        <p>{loadError}</p>
        <div
          style={{
            display: 'flex',
            gap: '16px',
            justifyContent: 'center',
            marginTop: '12px',
          }}
        >
          <button type="button" onClick={loadProduct}>
            Try again
          </button>
          <Link to="/products">Back to products</Link>
        </div>
      </div>
    )
  }

  if (!product) {
    return (
      <div className="product-not-found">
        <h2>Product not found</h2>
        <Link to="/products">Back to products</Link>
      </div>
    )
  }

  const requestedVariantId = searchParams.get('variant')

  const selectedVariant =
    product.variants.find((variant) => variant.id === requestedVariantId) ||
    product.variants.find(variant => variant.sellingUnits.length > 0) || product.variants[0]

  const selectedUnit = selectedVariant.sellingUnits.at(0)

  const variantTitle = catalogTitle(product, selectedVariant)

  const caseSizeLabel = selectedUnit ? formatWholesalePackaging(selectedVariant, selectedUnit) : selectedVariant.sizeLabel

  const availablePieces = availabilityMap.has(selectedVariant.id)
    ? (availabilityMap.get(selectedVariant.id) ?? null)
    : null

  const stockInfo = getWholesaleAvailability(
    availablePieces,
    selectedUnit?.piecesPerUnit
  )

  const stockLabel = academicPreview ? previewStockLabel : stockInfo.label

  const usedPiecesInCart = cartItems
    .filter((item) => item.variantId === selectedVariant.id)
    .reduce((sum, item) => {
      const matchedUnit = selectedVariant.sellingUnits.find(
        (u) => u.id === item.sellingUnitId
      )
      return sum + (matchedUnit ? item.quantity * matchedUnit.piecesPerUnit : 0)
    }, 0)

  const remainingPieces =
    availablePieces === null
      ? 0
      : Math.max(0, availablePieces - usedPiecesInCart)

  const maxAddableQuantity = selectedUnit ? Math.floor(remainingPieces / selectedUnit.piecesPerUnit) : 0

  const validQuantity =
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= maxAddableQuantity

  const totalPieces = quantity * (selectedUnit?.piecesPerUnit ?? 0)
  const subtotal = quantity * (selectedUnit?.price ?? 0)

  const stockBadgeClass =
    stockInfo.kind === 'in_stock'
      ? 'details-stock available'
      : stockInfo.kind === 'low_stock'
        ? 'details-stock low-stock'
        : 'details-stock unavailable'

  function handleSelectVariant(variantId: string) {
    setAddedFeedback(false)
    setCartError('')
    setQuantity(1)
    setSearchParams({ variant: variantId }, { replace: true })
  }

  function handleAddToCart() {
    if (!product || !selectedUnit || !validQuantity) return
    setCartError('')

    const success = addToCart(
      product.id,
      selectedVariant.id,
      selectedUnit.id,
      selectedUnit.unitName,
      quantity,
      {
        availablePieces,
        piecesByUnitId: buildVariantPiecesMap(selectedVariant),
      }
    )

    if (success) {
      setAddedFeedback(true)
    } else if (!storageSyncSupported) {
      setCartError(UNSUPPORTED_BROWSER_STORAGE_MESSAGE)
    } else {
      setCartError(
        'Unable to add product. Combined cart quantity exceeds available stock.'
      )
    }
  }

  return (
    <div className="product-details-page">
      <header className="details-header">
        <Link to={customer ? '/products' : '/'} className="details-brand">
          <h2>GFH Corp</h2>
          <span>FOOD &amp; BEVERAGES</span>
        </Link>

        <nav className="details-navigation">
          {!customer && <Link to="/">Home</Link>}
          <Link to="/products">Products</Link>
        </nav>

        <div className="details-header-actions">
          <button
            type="button"
            aria-label="Shopping cart"
            onClick={() => navigate('/cart')}
          >
            🛒 {cartCount}
          </button>

          <AccountNav />
        </div>
      </header>

      <main className="details-container">
        <div className="details-top-navigation">
          <Link to="/products">← Back to products</Link>

          <span>
            {customer ? 'Products' : 'Home'} / {product.categoryName} /{' '}
            {variantTitle}
          </span>
        </div>

        <div className="details-card">
          <div className="details-left">
            <ProductImageFrame
              key={selectedVariant.id}
              variant="details"
              className="details-product-image"
              directSrc={localVariantPhoto(product, selectedVariant)}
              variantImagePath={selectedVariant.imagePath}
              
              alt={[variantTitle, selectedVariant.sizeLabel].filter(Boolean).join(', ')}
              categoryName={product.categoryName}
              loading="eager"
            />

            <div className="details-information">
              <h3>Product Specifications</h3>

              <div className="details-spec-list">
                <div className="information-row">
                  <span>SKU</span>
                  <strong>{selectedVariant.sku || '—'}</strong>
                </div>

                <div className="information-row">
                  <span>Category</span>
                  <strong>{product.categoryName}</strong>
                </div>

                <div className="information-row">
                  <span>Brand</span>
                  <strong>{product.brandName}</strong>
                </div>

                <div className="information-row">
                  <span>Variant</span>
                  <strong>
                    {visibleVariantName(selectedVariant.variantName, product.name) ||
                      selectedVariant.sizeLabel ||
                      selectedVariant.sku}
                  </strong>
                </div>

                <div className="information-row">
                  <span>{selectedUnit ? 'Case size' : 'Variant size'}</span>
                  <strong>{caseSizeLabel}</strong>
                </div>

                <div className="information-row">
                  <span>Availability</span>
                  <strong>
                    {stockInfo.kind === 'unavailable'
                      ? stockLabel
                      : `${stockLabel} (${stockInfo.availableUnits} cases)`}
                  </strong>
                </div>
              </div>

              <h3>Description</h3>
              <p className="details-description">
                {product.description || 'No description available.'}
              </p>
            </div>
          </div>

          <div className="details-right">
            <div className="details-meta-row">
              <span className="details-category">
                {product.categoryName.toUpperCase()}
              </span>

              <span className={stockBadgeClass}>
                <span className="details-stock-dot" aria-hidden="true" />
                {stockLabel}
              </span>
            </div>

            <h1>{variantTitle}</h1>

            {academicPreview && <p>{previewNotice}</p>}
            {selectedUnit && <div className="details-price-box">
              <div className="details-price-line">
                <h2 className="details-price">
                  {formatPhpPrice(selectedUnit.price)}
                </h2>
                <span className="details-price-unit">
                  per {selectedUnit.unitName.toLowerCase()}
                </span>
              </div>
              <p className="details-pack-note">
                {caseSizeLabel}
              </p>
            </div>}

            {product.variants.length > 1 && (
              <div className="details-selector-group">
                <span className="details-selector-label">Variant</span>
                <div className="details-selector-options">
                  {product.variants.map((variant) => {
                    const label =
                      variantDisplayLabel(variant.variantName, variant.sizeLabel, product.name) ||
                      variant.sku ||
                      'Variant'
                    const active = variant.id === selectedVariant.id
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        className={
                          active
                            ? 'details-selector-option active'
                            : 'details-selector-option'
                        }
                        aria-pressed={active}
                        onClick={() => handleSelectVariant(variant.id)}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {selectedUnit ? <div className="details-order-box">
              <div className="details-qty-header">
                <h3>Cases</h3>
                <span className="total-pieces">
                  Total pieces: {Math.max(0, totalPieces)}
                </span>
              </div>

              <div className="quantity-selector">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={quantity <= 1 || maxAddableQuantity <= 0}
                  onClick={() => {
                    setAddedFeedback(false)
                    setCartError('')
                    setQuantity(Math.max(1, quantity - 1))
                  }}
                >
                  −
                </button>

                <input
                  type="number"
                  min="1"
                  max={Math.max(1, maxAddableQuantity)}
                  value={quantity}
                  disabled={maxAddableQuantity <= 0}
                  aria-label="Product quantity"
                  onChange={(event) => {
                    setAddedFeedback(false)
                    setCartError('')
                    setQuantity(Number(event.target.value))
                  }}
                />

                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={quantity >= maxAddableQuantity}
                  onClick={() => {
                    setAddedFeedback(false)
                    setCartError('')
                    setQuantity(quantity + 1)
                  }}
                >
                  +
                </button>
              </div>

              {maxAddableQuantity <= 0 ? (
                <p className="quantity-error">
                  {stockInfo.kind === 'unavailable'
                    ? (academicPreview ? previewStockLabel : 'Inventory availability is currently unavailable.')
                    : usedPiecesInCart > 0
                      ? 'Maximum available stock for this variant is already in your cart.'
                      : 'No complete cases are available.'}
                </p>
              ) : !validQuantity ? (
                <p className="quantity-error">
                  Invalid quantity. Up to {maxAddableQuantity}{' '}
                  {selectedUnit.unitName.toLowerCase()}(s) available.
                </p>
              ) : null}

              {cartError && (
                <p className="quantity-error" role="alert">
                  {cartError}
                </p>
              )}

              <div className="details-subtotal">
                <span>Subtotal</span>
                <strong>
                  {validQuantity ? formatPhpPrice(subtotal) : '₱0.00'}
                </strong>
              </div>

              {!storageSyncSupported && (
                <p className="quantity-error" role="alert">
                  {UNSUPPORTED_BROWSER_STORAGE_MESSAGE}
                </p>
              )}

              <button
                type="button"
                className="details-add-to-cart"
                disabled={!storageSyncSupported || !validQuantity}
                onClick={handleAddToCart}
              >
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
                  <path d="M3 3h2l2.6 12.4a1.5 1.5 0 0 0 1.5 1.2h9.7a1.5 1.5 0 0 0 1.5-1.1L22 7H6" />
                  <circle cx="9.5" cy="20.5" r="1.5" />
                  <circle cx="18" cy="20.5" r="1.5" />
                </svg>
                Add to cart
              </button>

              {addedFeedback && (
                <div className="details-added-banner" role="status">
                  <span>
                    Added {quantity} {selectedUnit.unitName.toLowerCase()}(s) to
                    cart.
                  </span>
                  <Link to="/cart">View cart →</Link>
                </div>
              )}
            </div> : <p>This variant has no case available to order online.</p>}
          </div>
        </div>
      </main>

      <footer className="details-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>
    </div>
  )
}

export default ProductDetails
