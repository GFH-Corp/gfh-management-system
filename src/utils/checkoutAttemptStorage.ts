import {
  isCaseCartLine,
  isRecord,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  sanitizeStoredProductItems,
} from './storage.ts'
import type { ProductLineItem } from './storage.ts'
import {
  UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
  getCustomerCartKey,
  hasCrossTabLockSupport,
  isValidCustomerUuid,
  loadUserCartEnvelope,
  runOrderCartCleanupUnlocked,
  withCartStorageLock,
} from './cartStorage.ts'
import { parseDeliveryAddressSnapshot } from './orderModel.ts'
import type {
  FulfillmentMethod,
  PaymentMethod,
  PlaceOrderItemInput,
  PlaceOrderRpcPayload,
} from './orderModel.ts'

export const CHECKOUT_ATTEMPT_STORAGE_PREFIX = 'gfh-checkout-attempt-user-'

export type CheckoutAttemptState =
  | 'submitting'
  | 'uncertain'
  | 'cleanup_pending'

export type PersistedCheckoutAttempt = {
  version: 1
  ownerId: string
  requestId: string
  state: CheckoutAttemptState
  payload: PlaceOrderRpcPayload
  submittedCartLines: ProductLineItem[]
  savedOrderId: string | null
  savedOrderNumber: string | null
  createdAt: string
  updatedAt: string
}

export function getCheckoutAttemptKey(userId: string): string | null {
  if (!isValidCustomerUuid(userId)) return null
  return `${CHECKOUT_ATTEMPT_STORAGE_PREFIX}${userId.trim().toLowerCase()}`
}

function generateRequestUuid(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function parseRpcPayload(raw: unknown): PlaceOrderRpcPayload | null {
  if (!isRecord(raw)) return null
  if (!isValidCustomerUuid(raw.p_request_id)) return null
  if (!Array.isArray(raw.p_items) || raw.p_items.length === 0) return null

  const items: PlaceOrderItemInput[] = []
  for (const item of raw.p_items) {
    if (!isRecord(item)) return null
    if (
      !isValidCustomerUuid(item.selling_unit_id) ||
      typeof item.quantity !== 'number' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      typeof item.expected_unit_price !== 'string' ||
      !/^\d+(\.\d{1,2})?$/.test(item.expected_unit_price)
    ) {
      return null
    }
    items.push({
      selling_unit_id: item.selling_unit_id.trim().toLowerCase(),
      quantity: item.quantity,
      expected_unit_price: item.expected_unit_price,
    })
  }

  const fulfillment = raw.p_fulfillment_method
  const payment = raw.p_payment_method
  if (
    (fulfillment !== 'pickup' && fulfillment !== 'delivery') ||
    (payment !== 'cash_on_pickup' && payment !== 'cash_on_delivery')
  ) {
    return null
  }

  const addressId =
    raw.p_address_id === null || raw.p_address_id === undefined
      ? null
      : isValidCustomerUuid(raw.p_address_id)
        ? raw.p_address_id.trim().toLowerCase()
        : undefined
  if (addressId === undefined) return null

  const deliveryAddress =
    raw.p_delivery_address === null || raw.p_delivery_address === undefined
      ? null
      : parseDeliveryAddressSnapshot(raw.p_delivery_address)
  if (
    raw.p_delivery_address !== null &&
    raw.p_delivery_address !== undefined &&
    !deliveryAddress
  ) {
    return null
  }

  const notes =
    raw.p_notes === null || raw.p_notes === undefined
      ? null
      : typeof raw.p_notes === 'string'
        ? raw.p_notes
        : undefined
  if (notes === undefined) return null

  return {
    p_request_id: raw.p_request_id.trim().toLowerCase(),
    p_items: items,
    p_fulfillment_method: fulfillment as FulfillmentMethod,
    p_payment_method: payment as PaymentMethod,
    p_delivery_address: deliveryAddress && isRecord(raw.p_delivery_address) &&
      typeof raw.p_delivery_address.area_code === 'string' &&
      typeof raw.p_delivery_address.expected_delivery_fee === 'number'
      ? { ...deliveryAddress, area_code: raw.p_delivery_address.area_code,
          expected_delivery_fee: raw.p_delivery_address.expected_delivery_fee }
      : deliveryAddress,
    p_notes: notes,
    p_address_id: addressId,
  }
}

export function loadCheckoutAttempt(
  userId: string
): PersistedCheckoutAttempt | null {
  const storageKey = getCheckoutAttemptKey(userId)
  if (!storageKey) return null

  const raw = safeStorageGet('local', storageKey)
  if (!raw) return null

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== 1) {
      safeStorageRemove('local', storageKey)
      return null
    }

    const normalizedUserId = userId.trim().toLowerCase()
    if (
      !isValidCustomerUuid(parsed.ownerId) ||
      parsed.ownerId.trim().toLowerCase() !== normalizedUserId ||
      !isValidCustomerUuid(parsed.requestId)
    ) {
      safeStorageRemove('local', storageKey)
      return null
    }

    const state = parsed.state
    if (
      state !== 'submitting' &&
      state !== 'uncertain' &&
      state !== 'cleanup_pending'
    ) {
      safeStorageRemove('local', storageKey)
      return null
    }

    const payload = parseRpcPayload(parsed.payload)
    const submittedCartLines = sanitizeStoredProductItems(
      parsed.submittedCartLines
    )
    if (!payload || submittedCartLines.length === 0) {
      safeStorageRemove('local', storageKey)
      return null
    }

    const savedOrderId =
      parsed.savedOrderId === null || parsed.savedOrderId === undefined
        ? null
        : isValidCustomerUuid(parsed.savedOrderId)
          ? parsed.savedOrderId.trim().toLowerCase()
          : null

    const savedOrderNumber =
      typeof parsed.savedOrderNumber === 'string' &&
      parsed.savedOrderNumber.trim().length > 0
        ? parsed.savedOrderNumber.trim()
        : null

    if (state === 'cleanup_pending' && !savedOrderId) {
      safeStorageRemove('local', storageKey)
      return null
    }

    return {
      version: 1,
      ownerId: normalizedUserId,
      requestId: parsed.requestId.trim().toLowerCase(),
      state,
      payload,
      submittedCartLines,
      savedOrderId,
      savedOrderNumber,
      createdAt:
        typeof parsed.createdAt === 'string' && parsed.createdAt
          ? parsed.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
    }
  } catch {
    safeStorageRemove('local', storageKey)
    return null
  }
}

function writeCheckoutAttempt(
  userId: string,
  attempt: PersistedCheckoutAttempt
): boolean {
  const storageKey = getCheckoutAttemptKey(userId)
  if (!storageKey) return false
  return safeStorageSet('local', storageKey, JSON.stringify(attempt))
}

/**
 * Persists a new checkout attempt BEFORE calling place_customer_order.
 * If an unresolved attempt already exists for this customer, returns it
 * without generating a new requestId.
 */
export function createAndPersistCheckoutAttempt(
  userId: string,
  buildPayload: (requestId: string) => PlaceOrderRpcPayload,
  submittedCartLines: ProductLineItem[]
):
  | { ok: true; attempt: PersistedCheckoutAttempt; reused: boolean }
  | { ok: false; message: string } {
  const storageKey = getCheckoutAttemptKey(userId)
  const validLines = sanitizeStoredProductItems(submittedCartLines)
  if (!storageKey || validLines.length === 0) {
    return {
      ok: false,
      message: 'Unable to prepare checkout attempt for these items.',
    }
  }

  const existing = loadCheckoutAttempt(userId)
  if (existing) {
    return { ok: true, attempt: existing, reused: true }
  }

  if (!submittedCartLines.every(isCaseCartLine) || validLines.length !== submittedCartLines.length) {
    return { ok: false, message: 'Select current cases in your cart before starting a new checkout.' }
  }

  const now = new Date().toISOString()
  const requestId = generateRequestUuid()
  const payload = buildPayload(requestId)
  const attempt: PersistedCheckoutAttempt = {
    version: 1,
    ownerId: userId.trim().toLowerCase(),
    requestId,
    state: 'submitting',
    payload,
    submittedCartLines: validLines,
    savedOrderId: null,
    savedOrderNumber: null,
    createdAt: now,
    updatedAt: now,
  }

  if (!writeCheckoutAttempt(userId, attempt)) {
    return {
      ok: false,
      message:
        'Unable to save your checkout request right now. Please check your browser settings and try again.',
    }
  }

  return { ok: true, attempt, reused: false }
}

export function markCheckoutAttemptUncertain(
  userId: string,
  requestId: string
): PersistedCheckoutAttempt | null {
  if (!isValidCustomerUuid(requestId)) return null
  const existing = loadCheckoutAttempt(userId)
  if (!existing || existing.requestId !== requestId.trim().toLowerCase()) {
    return null
  }
  // Never downgrade a confirmed cleanup_pending attempt back to uncertain.
  if (existing.state === 'cleanup_pending') {
    return existing
  }
  const updated: PersistedCheckoutAttempt = {
    ...existing,
    state: 'uncertain',
    updatedAt: new Date().toISOString(),
  }
  return writeCheckoutAttempt(userId, updated) ? updated : existing
}

export function markCheckoutAttemptCleanupPending(
  userId: string,
  requestId: string,
  orderId: string,
  orderNumber: string
): PersistedCheckoutAttempt | null {
  if (!isValidCustomerUuid(requestId) || !isValidCustomerUuid(orderId)) {
    return null
  }
  const existing = loadCheckoutAttempt(userId)
  if (!existing || existing.requestId !== requestId.trim().toLowerCase()) {
    return null
  }
  const updated: PersistedCheckoutAttempt = {
    ...existing,
    state: 'cleanup_pending',
    savedOrderId: orderId.trim().toLowerCase(),
    savedOrderNumber: orderNumber.trim(),
    updatedAt: new Date().toISOString(),
  }
  return writeCheckoutAttempt(userId, updated) ? updated : null
}

export function clearCheckoutAttempt(
  userId: string,
  requestId: string,
  options?: { allowCleanupPending?: boolean }
): boolean {
  const storageKey = getCheckoutAttemptKey(userId)
  if (!storageKey || !isValidCustomerUuid(requestId)) return false

  const existing = loadCheckoutAttempt(userId)
  if (!existing || existing.requestId !== requestId.trim().toLowerCase()) {
    return false
  }

  if (existing.state === 'cleanup_pending' && !options?.allowCleanupPending) {
    return false
  }

  safeStorageRemove('local', storageKey)
  return true
}

export function cartLineKey(
  item: Pick<ProductLineItem, 'productId' | 'variantId' | 'sellingUnitId'>
): string {
  return `${item.productId}|${item.variantId}|${item.sellingUnitId}`
}

export function getProtectedCartLines(userId: string): {
  hasPendingAttempt: boolean
  attempt: PersistedCheckoutAttempt | null
  minQuantityByLineKey: Map<string, number>
} {
  const attempt = loadCheckoutAttempt(userId)
  const minQuantityByLineKey = new Map<string, number>()

  if (!attempt) {
    return { hasPendingAttempt: false, attempt: null, minQuantityByLineKey }
  }

  for (const line of attempt.submittedCartLines) {
    const k = cartLineKey(line)
    minQuantityByLineKey.set(k, (minQuantityByLineKey.get(k) ?? 0) + line.quantity)
  }

  return { hasPendingAttempt: true, attempt, minQuantityByLineKey }
}

/**
 * Coordinates attempt creation with the customer's cart lock so two tabs cannot
 * both read "no pending attempt" and issue separate request UUIDs, and so a
 * concurrent cart edit cannot desynchronize submitted lines.
 */
export async function createAndPersistCheckoutAttemptLocked(
  userId: string,
  buildPayload: (requestId: string) => PlaceOrderRpcPayload,
  submittedCartLines: ProductLineItem[]
): Promise<
  | { ok: true; attempt: PersistedCheckoutAttempt; reused: boolean }
  | {
      ok: false
      message: string
      unsupportedConcurrency?: boolean
      cartChanged?: boolean
    }
> {
  const userCartKey = getCustomerCartKey(userId)
  const validLines = sanitizeStoredProductItems(submittedCartLines)
  if (!userCartKey || validLines.length === 0) {
    return {
      ok: false,
      message: 'Unable to prepare checkout attempt for these items.',
    }
  }

  return withCartStorageLock(userCartKey, () => {
    const existing = loadCheckoutAttempt(userId)
    if (existing) {
      return { ok: true, attempt: existing, reused: true }
    }

    if (!hasCrossTabLockSupport()) {
      return {
        ok: false,
        unsupportedConcurrency: true,
        message: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
      }
    }

    const userCart = loadUserCartEnvelope(userId)
    const cartQtyByLine = new Map<string, number>()
    for (const item of userCart.items) {
      if (!isCaseCartLine(item)) continue
      const k = cartLineKey(item)
      cartQtyByLine.set(k, (cartQtyByLine.get(k) ?? 0) + item.quantity)
    }

    for (const line of validLines) {
      const currentQty = cartQtyByLine.get(cartLineKey(line)) ?? 0
      if (currentQty < line.quantity) {
        return {
          ok: false,
          cartChanged: true,
          message:
            'Your cart was updated in another tab. Please review your cart before placing this order.',
        }
      }
    }

    return createAndPersistCheckoutAttempt(userId, buildPayload, submittedCartLines)
  })
}

export async function markCheckoutAttemptUncertainLocked(
  userId: string,
  requestId: string
): Promise<PersistedCheckoutAttempt | null> {
  const userCartKey = getCustomerCartKey(userId)
  if (!userCartKey || !hasCrossTabLockSupport()) return null
  return withCartStorageLock(userCartKey, () =>
    markCheckoutAttemptUncertain(userId, requestId)
  )
}

export async function markCheckoutAttemptCleanupPendingLocked(
  userId: string,
  requestId: string,
  orderId: string,
  orderNumber: string
): Promise<PersistedCheckoutAttempt | null> {
  const userCartKey = getCustomerCartKey(userId)
  if (!userCartKey || !hasCrossTabLockSupport()) return null
  return withCartStorageLock(userCartKey, () =>
    markCheckoutAttemptCleanupPending(userId, requestId, orderId, orderNumber)
  )
}

export async function clearCheckoutAttemptLocked(
  userId: string,
  requestId: string
): Promise<boolean> {
  const userCartKey = getCustomerCartKey(userId)
  if (!userCartKey || !hasCrossTabLockSupport()) return false
  return withCartStorageLock(userCartKey, () =>
    clearCheckoutAttempt(userId, requestId, { allowCleanupPending: false })
  )
}

export async function completeOrderCartCleanupLocked(
  userId: string,
  orderId: string,
  requestId: string,
  submittedLines: ProductLineItem[]
): Promise<{
  ok: boolean
  alreadyCleaned: boolean
  unsupportedConcurrency?: boolean
  items: ProductLineItem[]
  message?: string
}> {
  const userCartKey = getCustomerCartKey(userId)
  if (!userCartKey || !isValidCustomerUuid(orderId)) {
    return { ok: false, alreadyCleaned: false, items: [] }
  }

  if (!hasCrossTabLockSupport()) {
    return {
      ok: false,
      alreadyCleaned: false,
      unsupportedConcurrency: true,
      items: loadUserCartEnvelope(userId).items,
      message: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
    }
  }

  return withCartStorageLock(userCartKey, () => {
    const result = runOrderCartCleanupUnlocked(
      userId,
      orderId,
      submittedLines
    )
    if (result.ok) {
      clearCheckoutAttempt(userId, requestId, { allowCleanupPending: true })
    }
    return result
  })
}

export async function retryPendingOrderCartCleanupLocked(userId: string): Promise<{
  ok: boolean
  unsupportedConcurrency?: boolean
  orderId?: string
  items?: ProductLineItem[]
  message?: string
}> {
  const userCartKey = getCustomerCartKey(userId)
  if (!userCartKey) {
    return { ok: false, message: 'No customer cart is active.' }
  }

  if (!hasCrossTabLockSupport()) {
    const existingAttempt = loadCheckoutAttempt(userId)
    return {
      ok: false,
      unsupportedConcurrency: true,
      orderId: existingAttempt?.savedOrderId ?? undefined,
      items: loadUserCartEnvelope(userId).items,
      message: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
    }
  }

  return withCartStorageLock(userCartKey, () => {
    const attempt = loadCheckoutAttempt(userId)
    if (
      !attempt ||
      attempt.state !== 'cleanup_pending' ||
      !attempt.savedOrderId
    ) {
      return { ok: false, message: 'No pending cart cleanup was found.' }
    }

    const result = runOrderCartCleanupUnlocked(
      userId,
      attempt.savedOrderId,
      attempt.submittedCartLines
    )
    if (!result.ok) {
      return {
        ok: false,
        orderId: attempt.savedOrderId,
        items: result.items,
        message:
          'Your order was saved, but we could not finish updating your cart right now. Please retry cart cleanup.',
      }
    }

    clearCheckoutAttempt(userId, attempt.requestId, {
      allowCleanupPending: true,
    })
    return {
      ok: true,
      orderId: attempt.savedOrderId,
      items: result.items,
    }
  })
}
