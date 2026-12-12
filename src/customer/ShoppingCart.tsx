import { isCaseCartLine } from '../utils/storage.ts'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import {
  buildVariantPiecesMap,
  fetchCatalog,
  fetchCatalogAvailability,
  formatPhpPrice,
} from '../services/catalogService'
import type { CatalogProduct, CatalogVariant } from '../services/catalogService'
import { useCheckout } from '../context/CheckoutContext'
import { isSupabaseConfigured } from '../lib/supabaseClient'
import { UNSUPPORTED_BROWSER_STORAGE_MESSAGE } from '../utils/cartStorage.ts'
import { isProfileComplete } from '../utils/customerProfile'
import AccountNav from '../components/AccountNav'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import './ShoppingCart.css'

const MAX_CHECKOUT_LINES = 100

function ShoppingCart() {
  const navigate = useNavigate()
  const { customer, authLoading, prepareCheckout } = useCheckout()

  const {
    cartItems,
    cartCount,
    cartLoading,
    cartError,
    storageSyncSupported,
    pendingAttempt,
    getProtectedQuantity,
    retryPendingCartCleanup,
    updateQuantity,
    removeFromCart,
  } = useCart()
  const [cleanupRetrying, setCleanupRetrying] = useState(false)

  const cartOwnerKey = authLoading
    ? 'loading'
    : customer
      ? customer.id
      : 'guest'
  const cartSignature = cartItems
    .map((item) => `${item.productId}:${item.variantId}:${item.sellingUnitId}`)
    .join('|')
  const fetchToken = `${cartOwnerKey}:${cartSignature}`

  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([])
  const [availabilityMap, setAvailabilityMap] = useState<Map<string, number>>(
    () => new Map()
  )
  const [loadedForKey, setLoadedForKey] = useState<string | null>(null)
  const [loadError, setLoadError] = useState('')
  const [availabilityError, setAvailabilityError] = useState('')
  const [unselectedState, setUnselectedState] = useState<{
    ownerKey: string
    keys: string[]
  }>({ ownerKey: cartOwnerKey, keys: [] })

  const unselectedItems =
    unselectedState.ownerKey === cartOwnerKey ? unselectedState.keys : []

  useEffect(() => {
    if (authLoading || cartLoading || cartItems.length === 0) return
    let active = true

    Promise.allSettled([fetchCatalog(), fetchCatalogAvailability()]).then(
      ([catalogResult, availabilityResult]) => {
        if (!active) return

        if (catalogResult.status === 'rejected') {
          setCatalogProducts([])
          setAvailabilityMap(new Map())
          setAvailabilityError('')
          setLoadError(
            catalogResult.reason instanceof Error
              ? catalogResult.reason.message
              : 'Unable to load product details for your cart.'
          )
          setLoadedForKey(fetchToken)
          return
        }

        setCatalogProducts(catalogResult.value.products)
        setLoadError('')

        if (availabilityResult.status === 'fulfilled') {
          setAvailabilityMap(availabilityResult.value)
          setAvailabilityError('')
        } else {
          setAvailabilityMap(new Map())
          setAvailabilityError(
            'Unable to verify live inventory availability right now. Your cart items are preserved; you may reduce or remove items while availability is unavailable.'
          )
        }

        setLoadedForKey(fetchToken)
      }
    )

    return () => {
      active = false
    }
  }, [authLoading, cartLoading, cartItems.length, fetchToken])

  const loading =
    authLoading ||
    cartLoading ||
    (cartItems.length > 0 && loadedForKey !== fetchToken)

  const detailedItems = cartItems.flatMap((item) => {
    const product = catalogProducts.find((p) => p.id === item.productId)
    const variant = product?.variants.find((v) => v.id === item.variantId)
    const unit = variant?.sellingUnits.find((u) => u.id === item.sellingUnitId)

    if (!isCaseCartLine(item) || !product || !variant || !unit) return []

    const availablePieces = availabilityMap.has(variant.id)
      ? (availabilityMap.get(variant.id) ?? null)
      : null

    const combinedVariantPieces = cartItems
      .filter((entry) => entry.variantId === variant.id)
      .reduce((sum, entry) => {
        const matched = variant.sellingUnits.find(
          (u) => u.id === entry.sellingUnitId
        )
        return sum + (matched ? entry.quantity * matched.piecesPerUnit : 0)
      }, 0)

    const canIncrease =
      availablePieces !== null &&
      combinedVariantPieces + unit.piecesPerUnit <= availablePieces

    const exceedsStock =
      availablePieces === null || combinedVariantPieces > availablePieces

    return [
      {
        ...item,
        product,
        variant,
        unit,
        availablePieces,
        canIncrease,
        exceedsStock,
        key: `${item.productId}-${item.variantId}-${item.sellingUnitId}`,
        subtotal: unit.price * item.quantity,
        totalPieces: unit.piecesPerUnit * item.quantity,
      },
    ]
  })

  const unavailableItems = cartItems.filter((line) => !detailedItems.some((item) =>
    item.productId === line.productId && item.variantId === line.variantId && item.sellingUnitId === line.sellingUnitId
  ))

  const selectedItems = detailedItems.filter(
    (item) => !unselectedItems.includes(item.key)
  )

  const allSelected =
    detailedItems.length > 0 &&
    selectedItems.length === detailedItems.length

  const subtotal = selectedItems.reduce(
    (total, item) => total + item.subtotal,
    0
  )

  const totalUnits = selectedItems.reduce(
    (total, item) => total + item.quantity,
    0
  )

  const totalPieces = selectedItems.reduce(
    (total, item) => total + item.totalPieces,
    0
  )

  const hasStockIssue = selectedItems.some((item) => item.exceedsStock)
  const exceedsMaxLines = selectedItems.length > MAX_CHECKOUT_LINES
  const hasProtectedSelection = selectedItems.some(
    (item) =>
      getProtectedQuantity(item.productId, item.variantId, item.sellingUnitId) >
      0
  )
  const isGuest = !authLoading && !customer
  const isSignedInReady =
    !authLoading && customer !== null && isProfileComplete(customer)
  const hasCleanupPending = pendingAttempt?.state === 'cleanup_pending'
  const hasActivePendingAttempt =
    pendingAttempt?.state === 'submitting' ||
    pendingAttempt?.state === 'uncertain'

  function handleCheckout() {
    if (isGuest) {
      if (
        !storageSyncSupported ||
        selectedItems.length === 0 ||
        hasStockIssue ||
        exceedsMaxLines
      ) {
        return
      }
      prepareCheckout(
        selectedItems.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          sellingUnitId: item.sellingUnitId,
          unitName: item.unit.unitName,
          quantity: item.quantity,
        }))
      )
      navigate('/login', { state: { from: '/checkout' } })
      return
    }

    if (!isSignedInReady || hasCleanupPending) return

    if (hasActivePendingAttempt) {
      navigate('/checkout')
      return
    }

    if (
      !storageSyncSupported ||
      !isSupabaseConfigured ||
      loadError ||
      availabilityError ||
      selectedItems.length === 0 ||
      exceedsMaxLines ||
      hasStockIssue
    ) {
      return
    }

    prepareCheckout(
      selectedItems.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        sellingUnitId: item.sellingUnitId,
        unitName: item.unit.unitName,
        quantity: item.quantity,
      }))
    )

    navigate('/checkout')
  }

  async function handleRetryCleanup() {
    if (cleanupRetrying) return
    setCleanupRetrying(true)
    await retryPendingCartCleanup()
    setCleanupRetrying(false)
  }

  function toggleSelection(key: string) {
    setUnselectedState((previous) => {
      const currentKeys =
        previous.ownerKey === cartOwnerKey ? previous.keys : []
      return {
        ownerKey: cartOwnerKey,
        keys: currentKeys.includes(key)
          ? currentKeys.filter((item) => item !== key)
          : [...currentKeys, key],
      }
    })
  }

  function toggleSelectAll() {
    setUnselectedState({
      ownerKey: cartOwnerKey,
      keys: allSelected ? detailedItems.map((item) => item.key) : [],
    })
  }

  function handleQuantityChange(
    productId: string,
    variant: CatalogVariant,
    sellingUnitId: string,
    currentQuantity: number,
    nextQuantity: number,
    availablePieces: number | null
  ) {
    if (!Number.isInteger(nextQuantity) || nextQuantity < 1) {
      return
    }
    const updated = updateQuantity(
      productId,
      variant.id,
      sellingUnitId,
      nextQuantity,
      {
        availablePieces,
        piecesByUnitId: buildVariantPiecesMap(variant),
      }
    )
    if (!updated && nextQuantity > currentQuantity && storageSyncSupported) {
      alert('Insufficient stock for the combined quantity of this variant.')
    }
  }

  function removeSelected() {
    if (
      !storageSyncSupported ||
      selectedItems.length === 0 ||
      hasProtectedSelection
    ) {
      return
    }

    const confirmed = window.confirm(
      'Remove the selected products from your cart?'
    )

    if (!confirmed) return

    selectedItems.forEach((item) => {
      removeFromCart(item.productId, item.variantId, item.sellingUnitId)
    })
  }

  return (
    <div className="shopping-cart-page">
      <header className="shopping-cart-header">
        <Link
          to={customer ? '/products' : '/'}
          className="shopping-cart-brand"
        >
          <h2>GFH Corp</h2>
          <span>FOOD &amp; BEVERAGES</span>
        </Link>

        <nav className="shopping-cart-navigation">
          {!customer && <Link to="/">Home</Link>}
          <Link to="/products">Products</Link>
        </nav>

        <div className="shopping-cart-header-actions">
          <span>🛒 {cartCount}</span>
          <AccountNav />
        </div>
      </header>

      <main className="shopping-cart-container">
        <Link to="/products" className="continue-shopping-link">
          ← Continue shopping
        </Link>

        <div className="shopping-cart-heading">
          <h1>Shopping Cart</h1>
          <p>{cartCount} product entries in your cart</p>
        </div>

        {pendingAttempt && (
          <div
            className="cart-checkout-notice"
            role="status"
            style={{
              marginBottom: '16px',
              padding: '12px 14px',
              borderRadius: '8px',
              background: '#f0f5f9',
              border: '1px solid #cbd5e1',
              textAlign: 'left',
              color: '#173b56',
            }}
          >
            {hasCleanupPending ? (
              <>
                <strong>Order saved — cart update pending.</strong>{' '}
                Your order{' '}
                {pendingAttempt.savedOrderNumber
                  ? `(${pendingAttempt.savedOrderNumber}) `
                  : ''}
                was saved, and purchased items are still waiting to be cleared
                from your cart.{' '}
                {storageSyncSupported && (
                  <button
                    type="button"
                    onClick={() => void handleRetryCleanup()}
                    disabled={cleanupRetrying}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: '#173b56',
                      fontWeight: 600,
                      textDecoration: 'underline',
                      cursor: 'pointer',
                    }}
                  >
                    {cleanupRetrying ? 'Retrying...' : 'Retry cart cleanup'}
                  </button>
                )}
                {pendingAttempt.savedOrderId && (
                  <>
                    {storageSyncSupported ? ' · ' : ''}
                    <Link
                      to={`/order-confirmation?order=${encodeURIComponent(pendingAttempt.savedOrderId)}`}
                    >
                      View confirmation
                    </Link>
                  </>
                )}
              </>
            ) : (
              <>
                <strong>Pending order in progress.</strong>{' '}
                Submitted items cannot be removed or decreased below their
                submitted quantities until this order attempt is resolved.{' '}
                <Link to="/checkout">Resume checkout</Link>
              </>
            )}
          </div>
        )}

        {(!storageSyncSupported || cartError) && (
          <p className="cart-checkout-notice" role="alert" style={{ marginBottom: '16px', textAlign: 'left', color: '#b91c1c' }}>
            {!storageSyncSupported
              ? UNSUPPORTED_BROWSER_STORAGE_MESSAGE
              : cartError}
          </p>
        )}

        {!loading && !loadError && availabilityError && (
          <p className="cart-checkout-notice" role="alert" style={{ marginBottom: '16px', textAlign: 'left', color: '#b91c1c' }}>
            {availabilityError}
          </p>
        )}

        {!loading &&
          !loadError &&
          !availabilityError &&
          detailedItems.some((item) => item.exceedsStock) && (
            <p className="cart-checkout-notice" role="alert" style={{ marginBottom: '16px', textAlign: 'left', color: '#b91c1c' }}>
              One or more items in your cart exceed current available stock.
              Please adjust quantities or remove affected items.
            </p>
          )}

        {!loading && !loadError && unavailableItems.length > 0 && (
          <section aria-label="Unavailable cart items">
            <p role="alert">New orders require complete cases. Remove unavailable items and choose a current case from the catalog. Your saved quantities have not been converted.</p>
            {unavailableItems.map((item) => (
              <div key={item.sellingUnitId}>
                {item.quantity} × {item.unitName} · {catalogProducts.find(p => p.id === item.productId)?.name ?? 'Unavailable product'}{' '}
                <button type="button" disabled={!storageSyncSupported || getProtectedQuantity(item.productId, item.variantId, item.sellingUnitId) > 0}
                  onClick={() => removeFromCart(item.productId, item.variantId, item.sellingUnitId)}>Remove item</button>
              </div>
            ))}
          </section>
        )}

        {loading ? (
          <div className="empty-shopping-cart" role="status" aria-live="polite">
            <h2>Loading your cart...</h2>
            <p>Checking live inventory availability.</p>
          </div>
        ) : loadError ? (
          <div className="empty-shopping-cart" role="alert">
            <h2>Unable to load cart inventory</h2>
            <p>{loadError}</p>
            <Link to="/products" className="browse-products-button">
              Back to products
            </Link>
          </div>
        ) : detailedItems.length === 0 ? (
          <div className="empty-shopping-cart">
            <span className="empty-cart-icon">🛒</span>

            <h2>{cartItems.length ? 'No purchasable cases in your cart' : 'Your cart is empty'}</h2>

            <p>Browse our products to start shopping.</p>

            <Link to="/products" className="browse-products-button">
              Browse products
            </Link>
          </div>
        ) : (
          <div className="shopping-cart-layout">
            <section className="shopping-cart-items">
              <div className="cart-selection-header">
                <label className="cart-select-all">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                  />
                  Select all
                </label>

                <button
                  type="button"
                  className="remove-selected-button"
                  disabled={
                    !storageSyncSupported ||
                    selectedItems.length === 0 ||
                    hasProtectedSelection
                  }
                  onClick={removeSelected}
                >
                  Remove selected
                </button>
              </div>

              {detailedItems.map((item) => {
                const protectedQty = getProtectedQuantity(
                  item.productId,
                  item.variantId,
                  item.sellingUnitId
                )
                return (
                <div className="shopping-cart-item" key={item.key}>
                  <input
                    type="checkbox"
                    className="cart-item-checkbox"
                    aria-label={`Select ${item.product.name} ${item.unit.unitName}`}
                    checked={!unselectedItems.includes(item.key)}
                    onChange={() => toggleSelection(item.key)}
                  />

                  <Link
                    to={`/products/${item.productId}?variant=${encodeURIComponent(item.variantId)}&unit=${encodeURIComponent(item.sellingUnitId)}`}
                    className="cart-product-image"
                  >
                    <ProductImageFrame
                      variant="cart"
                      variantImagePath={item.variant.imagePath}
                      productImagePath={item.product.imagePath}
                      alt={`${item.product.brandName} ${item.product.name}`}
                    />
                  </Link>

                  <div className="cart-product-information">
                    <Link
                      to={`/products/${item.productId}?variant=${encodeURIComponent(item.variantId)}&unit=${encodeURIComponent(item.sellingUnitId)}`}
                      className="cart-product-name"
                    >
                      {item.product.brandName} {item.product.name}
                    </Link>

                    <p className="cart-product-unit">
                      {item.unit.unitName} · {item.unit.piecesPerUnit} pcs per case
                    </p>

                    <p className="cart-product-price">
                      {formatPhpPrice(item.unit.price)}
                      {' / '}
                      {item.unit.unitName.toLowerCase()}
                    </p>

                    <div className="cart-quantity-selector">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        disabled={
                          !storageSyncSupported ||
                          item.quantity <= Math.max(1, protectedQty)
                        }
                        onClick={() =>
                          handleQuantityChange(
                            item.productId,
                            item.variant,
                            item.sellingUnitId,
                            item.quantity,
                            item.quantity - 1,
                            item.availablePieces
                          )
                        }
                      >
                        −
                      </button>

                      <span>{item.quantity}</span>

                      <button
                        type="button"
                        aria-label="Increase quantity"
                        disabled={!storageSyncSupported || !item.canIncrease}
                        onClick={() =>
                          handleQuantityChange(
                            item.productId,
                            item.variant,
                            item.sellingUnitId,
                            item.quantity,
                            item.quantity + 1,
                            item.availablePieces
                          )
                        }
                      >
                        +
                      </button>
                    </div>

                    <p className="cart-total-pieces">
                      Total pieces: {item.totalPieces}
                    </p>

                    {protectedQty > 0 && (
                      <p className="cart-checkout-notice" style={{ textAlign: 'left', color: '#173b56' }}>
                        Included in pending order (minimum qty: {protectedQty}).
                      </p>
                    )}

                    {item.exceedsStock && (
                      <p className="cart-checkout-notice" role="alert">
                        {item.availablePieces === null
                          ? 'Inventory availability is currently unavailable.'
                          : `Only ${Math.floor(item.availablePieces / item.unit.piecesPerUnit)} complete cases available.`}
                      </p>
                    )}
                  </div>

                  <div className="cart-item-actions">
                    <strong className="cart-item-subtotal">
                      {formatPhpPrice(item.subtotal)}
                    </strong>

                    <button
                      type="button"
                      className="remove-cart-item-button"
                      disabled={!storageSyncSupported || protectedQty > 0}
                      onClick={() =>
                        removeFromCart(
                          item.productId,
                          item.variantId,
                          item.sellingUnitId
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                </div>
                )
              })}
            </section>

            <aside className="shopping-cart-summary">
              <h2>Order Summary</h2>

              <div className="cart-summary-row">
                <span>Selected products</span>
                <strong>{selectedItems.length}</strong>
              </div>

              <div className="cart-summary-row">
                <span>Total cases</span>
                <strong>{totalUnits}</strong>
              </div>

              <div className="cart-summary-row">
                <span>Total pieces</span>
                <strong>{totalPieces}</strong>
              </div>

              <div className="cart-summary-row">
                <span>Subtotal</span>
                <strong>{formatPhpPrice(subtotal)}</strong>
              </div>

              <div className="cart-summary-row">
                <span>Fulfillment</span>
                <span>Selected at checkout</span>
              </div>

              <div className="cart-summary-row">
                <span>Delivery fee</span>
                <span>Calculated at checkout</span>
              </div>

              <hr />

              <div className="cart-summary-total">
                <strong>Estimated total</strong>
                <h2>{formatPhpPrice(subtotal)}</h2>
              </div>

              {isGuest ? (
                <>
                  <button
                    type="button"
                    className="cart-checkout-button"
                    disabled={
                      !storageSyncSupported ||
                      selectedItems.length === 0 ||
                      exceedsMaxLines ||
                      hasStockIssue ||
                      Boolean(availabilityError)
                    }
                    onClick={handleCheckout}
                  >
                    Check out
                  </button>

                  <p className="cart-checkout-notice">
                    {!storageSyncSupported
                      ? UNSUPPORTED_BROWSER_STORAGE_MESSAGE
                      : exceedsMaxLines
                        ? `Please select at most ${MAX_CHECKOUT_LINES} items per order.`
                        : 'Sign in to your customer account to complete your checkout.'}
                  </p>
                </>
              ) : isSignedInReady ? (
                <>
                  <button
                    type="button"
                    className="cart-checkout-button"
                    disabled={
                      hasCleanupPending ||
                      (!hasActivePendingAttempt &&
                        (!storageSyncSupported ||
                          !isSupabaseConfigured ||
                          Boolean(loadError) ||
                          Boolean(availabilityError) ||
                          selectedItems.length === 0 ||
                          exceedsMaxLines ||
                          hasStockIssue))
                    }
                    onClick={handleCheckout}
                  >
                    {hasActivePendingAttempt
                      ? 'Resume pending checkout'
                      : 'Proceed to checkout'}
                  </button>

                  {!hasActivePendingAttempt && !storageSyncSupported && (
                    <p className="cart-checkout-notice" role="alert">
                      {UNSUPPORTED_BROWSER_STORAGE_MESSAGE}
                    </p>
                  )}

                  {exceedsMaxLines && (
                    <p className="cart-checkout-notice" role="alert">
                      Maximum {MAX_CHECKOUT_LINES} selected lines per order.
                    </p>
                  )}

                  {!isSupabaseConfigured && (
                    <p className="cart-checkout-notice" role="alert">
                      Ordering is unavailable until Supabase is configured.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="cart-checkout-button"
                    disabled
                  >
                    Checkout unavailable
                  </button>

                  <p className="cart-checkout-notice">
                    Please finish setting up your customer profile before
                    checking out.
                  </p>
                </>
              )}
            </aside>
          </div>
        )}
      </main>

      <footer className="shopping-cart-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>
    </div>
  )
}

export default ShoppingCart
