import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useCheckout } from './CheckoutContext'
import { isProfileComplete } from '../utils/customerProfile'
import { isValidProductItemList } from '../utils/storage'
import type { ProductLineItem } from '../utils/storage'
import {
  GUEST_CART_STORAGE_KEY,
  UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
  fitsVariantInventory,
  getCustomerCartKey,
  hasCrossTabLockSupport,
  loadGuestCartEnvelope,
  loadUserCartEnvelope,
  mutateGuestCartLocked,
  mutateUserCartLocked,
  purgeLegacySharedCart,
  transferGuestCartToCustomerLocked,
} from '../utils/cartStorage.ts'
import type { VariantInventoryCheck } from '../utils/cartStorage.ts'
import {
  cartLineKey,
  completeOrderCartCleanupLocked,
  getCheckoutAttemptKey,
  getProtectedCartLines,
  loadCheckoutAttempt,
  retryPendingOrderCartCleanupLocked,
} from '../utils/checkoutAttemptStorage.ts'
import type { PersistedCheckoutAttempt } from '../utils/checkoutAttemptStorage.ts'

export type CartItem = ProductLineItem
export type { VariantInventoryCheck }

type CartContextType = {
  cartItems: CartItem[]
  cartCount: number
  cartLoading: boolean
  cartError: string
  storageSyncSupported: boolean
  pendingAttempt: PersistedCheckoutAttempt | null
  getProtectedQuantity: (
    productId: string,
    variantId: string,
    sellingUnitId: string
  ) => number
  refreshCartFromStorage: () => void
  completeOrderCartCleanup: (
    userId: string,
    orderId: string,
    requestId: string,
    submittedLines: ProductLineItem[]
  ) => Promise<{ ok: boolean; message?: string }>
  retryPendingCartCleanup: () => Promise<{
    ok: boolean
    orderId?: string
    message?: string
  }>
  addToCart: (
    productId: string,
    variantId: string,
    sellingUnitId: string,
    unitName: string,
    quantity: number,
    inventoryCheck: VariantInventoryCheck
  ) => boolean
  updateQuantity: (
    productId: string,
    variantId: string,
    sellingUnitId: string,
    quantity: number,
    inventoryCheck: VariantInventoryCheck
  ) => boolean
  removeFromCart: (
    productId: string,
    variantId: string,
    sellingUnitId: string
  ) => void
  clearCart: () => void
}

const CartContext = createContext<CartContextType | undefined>(undefined)

type CartOwnerType = 'loading' | 'incomplete' | 'guest' | 'customer'

type CartState = {
  ownerKey: string | null
  items: CartItem[]
  error: string
  pendingAttempt: PersistedCheckoutAttempt | null
}

const STORAGE_FAILURE_MESSAGE =
  'Unable to save your cart right now. Your items are preserved in this session.'

export function CartProvider({ children }: { children: ReactNode }) {
  const { customer, authLoading } = useCheckout()
  const storageSyncSupported = hasCrossTabLockSupport()

  useEffect(() => {
    purgeLegacySharedCart()
  }, [])

  let ownerType: CartOwnerType
  let ownerKey: string | null = null

  if (authLoading) {
    ownerType = 'loading'
  } else if (!customer) {
    ownerType = 'guest'
    ownerKey = GUEST_CART_STORAGE_KEY
  } else if (!isProfileComplete(customer)) {
    ownerType = 'incomplete'
  } else {
    ownerKey = getCustomerCartKey(customer.id)
    ownerType = ownerKey ? 'customer' : 'loading'
  }

  const [cartState, setCartState] = useState<CartState>({
    ownerKey: null,
    items: [],
    error: '',
    pendingAttempt: null,
  })

  const customerId = customer?.id ?? null

  useEffect(() => {
    if (ownerType === 'loading' || ownerType === 'incomplete' || !ownerKey) {
      return
    }

    let active = true

    if (ownerType === 'guest') {
      void Promise.resolve().then(() => {
        if (!active) return
        const guest = loadGuestCartEnvelope()
        setCartState({
          ownerKey,
          items: guest.items,
          error: '',
          pendingAttempt: null,
        })
      })
      return () => {
        active = false
      }
    }

    if (!customerId) return
    void transferGuestCartToCustomerLocked(customerId).then((result) => {
      if (!active) return
      const attempt = loadCheckoutAttempt(customerId)
      setCartState({
        ownerKey,
        items: result.items,
        error:
          result.status === 'error' || result.status === 'deferred'
            ? result.message || 'Unable to save your cart.'
            : '',
        pendingAttempt: attempt,
      })
    })

    return () => {
      active = false
    }
  }, [ownerType, ownerKey, customerId])

  useEffect(() => {
    if (!ownerKey || (ownerType !== 'guest' && ownerType !== 'customer')) {
      return
    }

    const attemptKey =
      ownerType === 'customer' && customerId
        ? getCheckoutAttemptKey(customerId)
        : null

    function handleStorage(event: StorageEvent) {
      if (event.storageArea !== window.localStorage) return
      if (event.key !== null && event.key !== ownerKey && event.key !== attemptKey) {
        return
      }

      if (ownerType === 'guest') {
        const guest = loadGuestCartEnvelope()
        setCartState((prev) =>
          prev.ownerKey === ownerKey
            ? { ...prev, items: guest.items }
            : prev
        )
        return
      }

      if (ownerType === 'customer' && customerId) {
        const userCart = loadUserCartEnvelope(customerId)
        const attempt = loadCheckoutAttempt(customerId)
        setCartState((prev) =>
          prev.ownerKey === ownerKey
            ? { ...prev, items: userCart.items, pendingAttempt: attempt }
            : prev
        )
      }
    }

    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener('storage', handleStorage)
    }
  }, [ownerType, ownerKey, customerId])

  const cartItems =
    ownerKey !== null && cartState.ownerKey === ownerKey ? cartState.items : []
  const cartError =
    ownerKey !== null && cartState.ownerKey === ownerKey ? cartState.error : ''
  const pendingAttempt =
    ownerKey !== null && cartState.ownerKey === ownerKey
      ? cartState.pendingAttempt
      : null
  const cartLoading =
    authLoading || (ownerKey !== null && cartState.ownerKey !== ownerKey)

  function refreshCartFromStorage() {
    if (!ownerKey) return
    if (ownerType === 'guest') {
      const guest = loadGuestCartEnvelope()
      setCartState({
        ownerKey,
        items: guest.items,
        error: '',
        pendingAttempt: null,
      })
      return
    }

    if (ownerType === 'customer' && customerId) {
      const userCart = loadUserCartEnvelope(customerId)
      const attempt = loadCheckoutAttempt(customerId)
      setCartState((prev) => ({
        ownerKey,
        items: userCart.items,
        error: prev.ownerKey === ownerKey ? prev.error : '',
        pendingAttempt: attempt,
      }))
    }
  }

  function getProtectedQuantity(
    productId: string,
    variantId: string,
    sellingUnitId: string
  ): number {
    if (ownerType !== 'customer' || !customerId) return 0
    const { minQuantityByLineKey } = getProtectedCartLines(customerId)
    return (
      minQuantityByLineKey.get(
        cartLineKey({ productId, variantId, sellingUnitId })
      ) ?? 0
    )
  }

  async function completeOrderCartCleanup(
    targetUserId: string,
    orderId: string,
    requestId: string,
    submittedLines: ProductLineItem[]
  ): Promise<{ ok: boolean; message?: string }> {
    const result = await completeOrderCartCleanupLocked(
      targetUserId,
      orderId,
      requestId,
      submittedLines
    )

    if (!result.ok) {
      const message = result.unsupportedConcurrency
        ? result.message || UNSUPPORTED_BROWSER_STORAGE_MESSAGE
        : 'Your order was saved, but we could not finish updating your cart right now. Please retry cart cleanup.'
      if (
        ownerType === 'customer' &&
        customerId &&
        customerId.trim().toLowerCase() === targetUserId.trim().toLowerCase() &&
        ownerKey
      ) {
        const attempt = loadCheckoutAttempt(customerId)
        setCartState((prev) => ({
          ownerKey,
          items: prev.ownerKey === ownerKey ? prev.items : result.items,
          error: message,
          pendingAttempt: attempt,
        }))
      }
      return { ok: false, message }
    }

    if (
      ownerType === 'customer' &&
      customerId &&
      customerId.trim().toLowerCase() === targetUserId.trim().toLowerCase() &&
      ownerKey
    ) {
      setCartState({
        ownerKey,
        items: result.items,
        error: '',
        pendingAttempt: null,
      })
    }

    return { ok: true }
  }

  async function retryPendingCartCleanup(): Promise<{
    ok: boolean
    orderId?: string
    message?: string
  }> {
    if (ownerType !== 'customer' || !customerId) {
      return { ok: false, message: 'No customer cart is active.' }
    }

    const res = await retryPendingOrderCartCleanupLocked(customerId)
    if (res.ok && ownerKey) {
      setCartState({
        ownerKey,
        items: res.items ?? [],
        error: '',
        pendingAttempt: null,
      })
    } else if (!res.ok && ownerKey) {
      const attempt = loadCheckoutAttempt(customerId)
      setCartState((prev) => ({
        ownerKey,
        items: prev.ownerKey === ownerKey ? prev.items : (res.items ?? []),
        error: res.message || prev.error,
        pendingAttempt: attempt,
      }))
    }

    return {
      ok: res.ok,
      orderId: res.orderId,
      message: res.message,
    }
  }

  function addToCart(
    productId: string,
    variantId: string,
    sellingUnitId: string,
    unitName: string,
    quantity: number,
    inventoryCheck: VariantInventoryCheck
  ): boolean {
    if (unitName !== 'case' || !ownerKey || cartLoading || !Number.isSafeInteger(quantity) || quantity < 1) {
      return false
    }

    if (!hasCrossTabLockSupport()) {
      setCartState((prev) => ({
        ...prev,
        error: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
      }))
      return false
    }

    const existingItem = cartItems.find(
      (item) =>
        item.productId === productId &&
        item.variantId === variantId &&
        item.sellingUnitId === sellingUnitId
    )

    const updatedCart = existingItem
      ? cartItems.map((item) =>
          item.productId === productId &&
          item.variantId === variantId &&
          item.sellingUnitId === sellingUnitId
            ? { ...item, quantity: item.quantity + quantity }
            : item
        )
      : [
          ...cartItems,
          { productId, variantId, sellingUnitId, unitName, quantity },
        ]

    if (
      !isValidProductItemList(updatedCart) ||
      !fitsVariantInventory(updatedCart, variantId, sellingUnitId, inventoryCheck)
    ) {
      return false
    }

    const currentOwnerKey = ownerKey
    setCartState((prev) => ({
      ownerKey: currentOwnerKey,
      items: updatedCart,
      error: '',
      pendingAttempt: prev.ownerKey === currentOwnerKey ? prev.pendingAttempt : null,
    }))

    if (ownerType === 'guest') {
      void mutateGuestCartLocked((latest) => {
        const match = latest.find(
          (entry) =>
            entry.productId === productId &&
            entry.variantId === variantId &&
            entry.sellingUnitId === sellingUnitId
        )
        return match
          ? latest.map((entry) =>
              entry.productId === productId &&
              entry.variantId === variantId &&
              entry.sellingUnitId === sellingUnitId
                ? { ...entry, quantity: entry.quantity + quantity }
                : entry
            )
          : [...latest, { productId, variantId, sellingUnitId, unitName, quantity }]
      }).then((res) => {
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                error: res.unsupportedConcurrency
                  ? UNSUPPORTED_BROWSER_STORAGE_MESSAGE
                  : res.ok
                    ? ''
                    : STORAGE_FAILURE_MESSAGE,
              }
            : prev
        )
      })
    } else if (ownerType === 'customer' && customerId) {
      let stockBlockedMessage = ''
      void mutateUserCartLocked(customerId, (envelope) => {
        const match = envelope.items.find(
          (entry) =>
            entry.productId === productId &&
            entry.variantId === variantId &&
            entry.sellingUnitId === sellingUnitId
        )
        const items = match
          ? envelope.items.map((entry) =>
              entry.productId === productId &&
              entry.variantId === variantId &&
              entry.sellingUnitId === sellingUnitId
                ? { ...entry, quantity: entry.quantity + quantity }
                : entry
            )
          : [
              ...envelope.items,
              { productId, variantId, sellingUnitId, unitName, quantity },
            ]
        if (
          !isValidProductItemList(items) ||
          !fitsVariantInventory(items, variantId, sellingUnitId, inventoryCheck)
        ) {
          stockBlockedMessage =
            'Adding that quantity exceeds available stock when combined with your current cart.'
          return envelope
        }
        return { ...envelope, items }
      }).then((res) => {
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                error: res.unsupportedConcurrency
                  ? UNSUPPORTED_BROWSER_STORAGE_MESSAGE
                  : !res.ok
                    ? STORAGE_FAILURE_MESSAGE
                    : stockBlockedMessage,
              }
            : prev
        )
      })
    }

    return true
  }

  function updateQuantity(
    productId: string,
    variantId: string,
    sellingUnitId: string,
    quantity: number,
    inventoryCheck: VariantInventoryCheck
  ): boolean {
    if (!ownerKey || cartLoading || !Number.isSafeInteger(quantity) || quantity < 1) {
      return false
    }

    if (!hasCrossTabLockSupport()) {
      setCartState((prev) => ({
        ...prev,
        error: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
      }))
      return false
    }

    const existingItem = cartItems.find(
      (item) =>
        item.productId === productId &&
        item.variantId === variantId &&
        item.sellingUnitId === sellingUnitId
    )
    if (!existingItem) return false

    const protectedQty = getProtectedQuantity(
      productId,
      variantId,
      sellingUnitId
    )
    if (protectedQty > 0 && quantity < protectedQty) {
      const currentAttempt =
        ownerType === 'customer' && customerId
          ? loadCheckoutAttempt(customerId)
          : null
      setCartState((prev) => ({
        ...prev,
        pendingAttempt: currentAttempt,
        error: `Quantity cannot be reduced below ${protectedQty} while a pending order for this item is unresolved.`,
      }))
      return false
    }

    const updatedCart = cartItems.map((item) =>
      item.productId === productId &&
      item.variantId === variantId &&
      item.sellingUnitId === sellingUnitId
        ? { ...item, quantity }
        : item
    )

    if (!isValidProductItemList(updatedCart)) {
      return false
    }

    if (
      quantity > existingItem.quantity &&
      !fitsVariantInventory(updatedCart, variantId, sellingUnitId, inventoryCheck)
    ) {
      return false
    }

    const currentOwnerKey = ownerKey
    setCartState((prev) => ({
      ownerKey: currentOwnerKey,
      items: updatedCart,
      error: '',
      pendingAttempt: prev.ownerKey === currentOwnerKey ? prev.pendingAttempt : null,
    }))

    if (ownerType === 'guest') {
      void mutateGuestCartLocked((latest) =>
        latest.map((entry) =>
          entry.productId === productId &&
          entry.variantId === variantId &&
          entry.sellingUnitId === sellingUnitId
            ? { ...entry, quantity }
            : entry
        )
      ).then((res) => {
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                error: res.ok ? '' : STORAGE_FAILURE_MESSAGE,
              }
            : prev
        )
      })
    } else if (ownerType === 'customer' && customerId) {
      let lockedErrorMessage = ''
      void mutateUserCartLocked(customerId, (envelope) => {
        const minProtected =
          getProtectedCartLines(customerId).minQuantityByLineKey.get(
            cartLineKey({ productId, variantId, sellingUnitId })
          ) ?? 0
        if (minProtected > 0 && quantity < minProtected) {
          lockedErrorMessage = `Quantity cannot be reduced below ${minProtected} while a pending order for this item is unresolved.`
        }
        const safeQuantity = Math.max(minProtected, quantity)
        const existingLocked = envelope.items.find(
          (entry) =>
            entry.productId === productId &&
            entry.variantId === variantId &&
            entry.sellingUnitId === sellingUnitId
        )
        const items = envelope.items.map((entry) =>
          entry.productId === productId &&
          entry.variantId === variantId &&
          entry.sellingUnitId === sellingUnitId
            ? { ...entry, quantity: safeQuantity }
            : entry
        )
        if (
          existingLocked &&
          safeQuantity > existingLocked.quantity &&
          !fitsVariantInventory(items, variantId, sellingUnitId, inventoryCheck)
        ) {
          lockedErrorMessage =
            'Requested quantity exceeds available stock for this variant.'
          return envelope
        }
        return { ...envelope, items }
      }).then((res) => {
        const latestAttempt = loadCheckoutAttempt(customerId)
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                pendingAttempt: latestAttempt,
                error: !res.ok ? STORAGE_FAILURE_MESSAGE : lockedErrorMessage,
              }
            : prev
        )
      })
    }

    return true
  }

  function removeFromCart(
    productId: string,
    variantId: string,
    sellingUnitId: string
  ) {
    if (!ownerKey || cartLoading) return

    if (!hasCrossTabLockSupport()) {
      setCartState((prev) => ({
        ...prev,
        error: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
      }))
      return
    }

    const protectedQty = getProtectedQuantity(
      productId,
      variantId,
      sellingUnitId
    )
    if (protectedQty > 0) {
      const latestAttempt =
        ownerType === 'customer' && customerId
          ? loadCheckoutAttempt(customerId)
          : null
      setCartState((prev) => ({
        ...prev,
        pendingAttempt: latestAttempt,
        error:
          'Items included in an unresolved or pending-cleanup order cannot be removed until that order attempt finishes.',
      }))
      return
    }

    const updatedCart = cartItems.filter(
      (item) =>
        !(
          item.productId === productId &&
          item.variantId === variantId &&
          item.sellingUnitId === sellingUnitId
        )
    )

    const currentOwnerKey = ownerKey
    setCartState((prev) => ({
      ownerKey: currentOwnerKey,
      items: updatedCart,
      error: '',
      pendingAttempt: prev.ownerKey === currentOwnerKey ? prev.pendingAttempt : null,
    }))

    if (ownerType === 'guest') {
      void mutateGuestCartLocked((latest) =>
        latest.filter(
          (entry) =>
            !(
              entry.productId === productId &&
              entry.variantId === variantId &&
              entry.sellingUnitId === sellingUnitId
            )
        )
      ).then((res) => {
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                error: res.ok ? '' : STORAGE_FAILURE_MESSAGE,
              }
            : prev
        )
      })
    } else if (ownerType === 'customer' && customerId) {
      let lockedErrorMessage = ''
      void mutateUserCartLocked(customerId, (envelope) => {
        const minProtected =
          getProtectedCartLines(customerId).minQuantityByLineKey.get(
            cartLineKey({ productId, variantId, sellingUnitId })
          ) ?? 0
        if (minProtected > 0) {
          lockedErrorMessage =
            'Items included in an unresolved or pending-cleanup order cannot be removed until that order attempt finishes.'
          return envelope
        }
        return {
          ...envelope,
          items: envelope.items.filter(
            (entry) =>
              !(
                entry.productId === productId &&
                entry.variantId === variantId &&
                entry.sellingUnitId === sellingUnitId
              )
          ),
        }
      }).then((res) => {
        const latestAttempt = loadCheckoutAttempt(customerId)
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                pendingAttempt: latestAttempt,
                error: !res.ok ? STORAGE_FAILURE_MESSAGE : lockedErrorMessage,
              }
            : prev
        )
      })
    }
  }

  function clearCart() {
    if (!ownerKey || cartLoading) return

    if (!hasCrossTabLockSupport()) {
      setCartState((prev) => ({
        ...prev,
        error: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
      }))
      return
    }

    if (ownerType === 'customer' && customerId) {
      const protection = getProtectedCartLines(customerId)
      if (protection.hasPendingAttempt) {
        setCartState((prev) => ({
          ...prev,
          pendingAttempt: protection.attempt,
          error:
            'The cart cannot be cleared while a pending order or cart cleanup is unresolved.',
        }))
        return
      }
    }

    const currentOwnerKey = ownerKey
    setCartState((prev) => ({
      ownerKey: currentOwnerKey,
      items: [],
      error: '',
      pendingAttempt: prev.ownerKey === currentOwnerKey ? prev.pendingAttempt : null,
    }))

    if (ownerType === 'guest') {
      void mutateGuestCartLocked(() => []).then((res) => {
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                error: res.ok ? '' : STORAGE_FAILURE_MESSAGE,
              }
            : prev
        )
      })
    } else if (ownerType === 'customer' && customerId) {
      let lockedErrorMessage = ''
      void mutateUserCartLocked(customerId, (envelope) => {
        if (getProtectedCartLines(customerId).hasPendingAttempt) {
          lockedErrorMessage =
            'The cart cannot be cleared while a pending order or cart cleanup is unresolved.'
          return envelope
        }
        return { ...envelope, items: [] }
      }).then((res) => {
        const latestAttempt = loadCheckoutAttempt(customerId)
        setCartState((prev) =>
          prev.ownerKey === currentOwnerKey
            ? {
                ...prev,
                items: res.ok ? res.items : prev.items,
                pendingAttempt: latestAttempt,
                error: !res.ok ? STORAGE_FAILURE_MESSAGE : lockedErrorMessage,
              }
            : prev
        )
      })
    }
  }

  const cartCount = cartItems.length

  return (
    <CartContext.Provider
      value={{
        cartItems,
        cartCount,
        cartLoading,
        cartError,
        storageSyncSupported,
        pendingAttempt,
        getProtectedQuantity,
        refreshCartFromStorage,
        completeOrderCartCleanup,
        retryPendingCartCleanup,
        addToCart,
        updateQuantity,
        removeFromCart,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const context = useContext(CartContext)

  if (!context) {
    throw new Error('useCart must be used inside CartProvider')
  }

  return context
}
