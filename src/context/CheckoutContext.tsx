import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  isRecord,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  sanitizeStoredProductItems,
} from '../utils/storage'
import type { ProductLineItem } from '../utils/storage'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import type { CustomerOrder } from '../utils/orderModel.ts'
import { useAuth } from './useAuth.ts'

export type CheckoutItem = ProductLineItem

export type Customer = {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string
}

export type CustomerResolution =
  | { status: 'ok'; customer: Customer }
  | { status: 'none' }
  | { status: 'denied' }
  | { status: 'error' }

export type AuthResult =
  | { ok: true; customer: Customer }
  | { ok: false; error: unknown; message: string }

export type SignOutResult = {
  ok: boolean
  message?: string
}

type CheckoutContextType = {
  customer: Customer | null
  checkoutItems: CheckoutItem[]
  lastPlacedOrder: CustomerOrder | null
  authLoading: boolean
  signIn: (email: string, password: string) => Promise<AuthResult>
  signOut: () => Promise<SignOutResult>
  refreshCustomer: () => Promise<CustomerResolution>
  prepareCheckout: (items: CheckoutItem[]) => void
  clearCheckoutItems: () => void
  recordPlacedOrder: (order: CustomerOrder) => void
}

const LEGACY_ORDER_STORAGE_KEY = 'gfh-demo-order'
const CHECKOUT_ITEMS_STORAGE_KEY = 'gfh-checkout-items'

const CheckoutContext =
  createContext<CheckoutContextType | undefined>(undefined)

function parseJsonFromSession(key: string): unknown {
  const saved = safeStorageGet('session', key)
  if (!saved) return null

  try {
    return JSON.parse(saved) as unknown
  } catch {
    safeStorageRemove('session', key)
    return null
  }
}

type StoredCheckoutItems = {
  ownerId: string | null
  items: CheckoutItem[]
}

function loadInitialCheckoutItems(): StoredCheckoutItems {
  const raw = parseJsonFromSession(CHECKOUT_ITEMS_STORAGE_KEY)
  if (raw === null) return { ownerId: null, items: [] }

  if (Array.isArray(raw)) {
    const validItems = sanitizeStoredProductItems(raw)
    if (validItems.length === 0) {
      safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
      return { ownerId: null, items: [] }
    }
    const envelope: StoredCheckoutItems = { ownerId: null, items: validItems }
    safeStorageSet(
      'session',
      CHECKOUT_ITEMS_STORAGE_KEY,
      JSON.stringify(envelope)
    )
    return envelope
  }

  if (isRecord(raw) && Array.isArray(raw.items)) {
    const validItems = sanitizeStoredProductItems(raw.items)
    const ownerId = isValidCustomerUuid(raw.ownerId)
      ? raw.ownerId.trim().toLowerCase()
      : null
    if (validItems.length === 0) {
      safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
      return { ownerId: null, items: [] }
    }
    if (validItems.length !== raw.items.length) {
      safeStorageSet(
        'session',
        CHECKOUT_ITEMS_STORAGE_KEY,
        JSON.stringify({ ownerId, items: validItems })
      )
    }
    return { ownerId, items: validItems }
  }

  safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
  return { ownerId: null, items: [] }
}

export function CheckoutProvider({
  children,
}: {
  children: ReactNode
}) {
  const {
    customer,
    authLoading,
    signInCustomer,
    signOut: authSignOut,
    refreshCustomer,
  } = useAuth()

  const [checkoutState, setCheckoutState] = useState<StoredCheckoutItems>(
    loadInitialCheckoutItems
  )
  const checkoutOwnerRef = useRef<string | null>(checkoutState.ownerId)
  const previousCustomerIdRef = useRef<string | null>(customer?.id ?? null)

  const [lastPlacedOrder, setLastPlacedOrder] = useState<CustomerOrder | null>(
    null
  )

  useEffect(() => {
    const prevId = previousCustomerIdRef.current
    const nextId = customer?.id ?? null
    previousCustomerIdRef.current = nextId

    const normalizedNextId = nextId ? nextId.trim().toLowerCase() : null
    const switchedOrSignedOut =
      (nextId === null && (prevId !== null || checkoutOwnerRef.current !== null)) ||
      (prevId !== null && nextId !== null && prevId !== nextId) ||
      (normalizedNextId !== null &&
        checkoutOwnerRef.current !== null &&
        checkoutOwnerRef.current !== normalizedNextId)

    if (!switchedOrSignedOut) return

    checkoutOwnerRef.current = null
    safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
    safeStorageRemove('session', LEGACY_ORDER_STORAGE_KEY)

    void Promise.resolve().then(() => {
      setCheckoutState({ ownerId: null, items: [] })
      setLastPlacedOrder(null)
    })
  }, [customer])

  async function signOut(): Promise<SignOutResult> {
    const res = await authSignOut()
    if (res.ok) {
      checkoutOwnerRef.current = null
      setCheckoutState({ ownerId: null, items: [] })
      setLastPlacedOrder(null)
      safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
      safeStorageRemove('session', LEGACY_ORDER_STORAGE_KEY)
    }
    return res
  }

  function prepareCheckout(items: CheckoutItem[]) {
    const validItems = sanitizeStoredProductItems(items)
    const ownerId =
      customer && isValidCustomerUuid(customer.id)
        ? customer.id.trim().toLowerCase()
        : null
    checkoutOwnerRef.current = validItems.length > 0 ? ownerId : null
    setCheckoutState({
      ownerId: checkoutOwnerRef.current,
      items: validItems,
    })

    if (validItems.length > 0) {
      safeStorageSet(
        'session',
        CHECKOUT_ITEMS_STORAGE_KEY,
        JSON.stringify({ ownerId, items: validItems })
      )
    } else {
      safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
    }
  }

  function clearCheckoutItems() {
    checkoutOwnerRef.current = null
    setCheckoutState({ ownerId: null, items: [] })
    safeStorageRemove('session', CHECKOUT_ITEMS_STORAGE_KEY)
  }

  function recordPlacedOrder(order: CustomerOrder) {
    if (!customer || order.customerId !== customer.id.trim().toLowerCase()) {
      return
    }
    setLastPlacedOrder(order)
  }

  const activeOrder =
    customer &&
    lastPlacedOrder &&
    lastPlacedOrder.customerId === customer.id.trim().toLowerCase()
      ? lastPlacedOrder
      : null

  return (
    <CheckoutContext.Provider
      value={{
        customer,
        authLoading,
        checkoutItems: checkoutState.items,
        lastPlacedOrder: activeOrder,
        signIn: signInCustomer,
        signOut,
        refreshCustomer,
        prepareCheckout,
        clearCheckoutItems,
        recordPlacedOrder,
      }}
    >
      {children}
    </CheckoutContext.Provider>
  )
}

export function useCheckout() {
  const context = useContext(CheckoutContext)

  if (!context) {
    throw new Error(
      'useCheckout must be used inside CheckoutProvider'
    )
  }

  return context
}
