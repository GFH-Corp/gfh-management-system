import {
  isRecord,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  sanitizeStoredProductItems,
} from './storage.ts'
import type { ProductLineItem } from './storage.ts'

export const LEGACY_SHARED_CART_KEY = 'gfh-shopping-cart'
export const GUEST_CART_STORAGE_KEY = 'gfh-shopping-cart-guest'
export const USER_CART_STORAGE_PREFIX = 'gfh-shopping-cart-user-'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_APPLIED_TRANSFER_IDS = 20
const MAX_CLEANED_ORDER_IDS = 50

export type VariantInventoryCheck = {
  availablePieces: number | null
  piecesByUnitId: Record<string, number>
}

export type GuestCartEnvelope = {
  version: 1
  transferId: string
  items: ProductLineItem[]
}

export type UserCartEnvelope = {
  version: 1
  items: ProductLineItem[]
  appliedTransferIds: string[]
  cleanedOrderIds: string[]
}

export type CartTransferResult = {
  status: 'noop' | 'already_applied' | 'transferred' | 'deferred' | 'error'
  items: ProductLineItem[]
  transferredCount: number
  message?: string
}

export const UNSUPPORTED_BROWSER_STORAGE_MESSAGE =
  'Cart and checkout updates are paused because this browser or connection does not support safe multi-tab syncing. Your saved orders and existing items are safe—please reopen this site in a supported modern browser over a secure (HTTPS) connection to continue.'

export function isValidCustomerUuid(id: unknown): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id.trim())
}

export function getCustomerCartKey(userId: string): string | null {
  if (!isValidCustomerUuid(userId)) return null
  return `${USER_CART_STORAGE_PREFIX}${userId.trim().toLowerCase()}`
}

function createTransferId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID()
  }
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function sanitizeTransferIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const cleaned = raw.filter(
    (entry): entry is string =>
      typeof entry === 'string' && entry.trim().length > 0
  )
  return cleaned.slice(-MAX_APPLIED_TRANSFER_IDS)
}

/**
 * Removes only the obsolete unscoped shared cart key so unowned legacy items
 * cannot leak into whichever account signs in next.
 */
export function purgeLegacySharedCart(): void {
  safeStorageRemove('local', LEGACY_SHARED_CART_KEY)
}

/**
 * Combines matching (productId, variantId, sellingUnitId) lines by summing
 * quantities while preserving existing line order.
 */
export function mergeCartItems(
  existing: ProductLineItem[],
  incoming: ProductLineItem[]
): ProductLineItem[] {
  const merged = sanitizeStoredProductItems(existing).map((item) => ({
    ...item,
  }))

  for (const line of sanitizeStoredProductItems(incoming)) {
    const match = merged.find(
      (entry) =>
        entry.productId === line.productId &&
        entry.variantId === line.variantId &&
        entry.sellingUnitId === line.sellingUnitId
    )
    if (match) {
      match.quantity += line.quantity
    } else {
      merged.push({ ...line })
    }
  }

  return merged
}

/**
 * Checks whether combined piece demand across all selling units of a variant
 * fits within live available stock.
 */
export function fitsVariantInventory(
  candidateCart: ProductLineItem[],
  variantId: string,
  sellingUnitId: string,
  inventoryCheck: VariantInventoryCheck
): boolean {
  const { availablePieces, piecesByUnitId } = inventoryCheck
  if (
    availablePieces === null ||
    !Number.isFinite(availablePieces) ||
    availablePieces < 0
  ) {
    return false
  }

  const targetUnitPieces = piecesByUnitId[sellingUnitId]
  if (!Number.isInteger(targetUnitPieces) || targetUnitPieces < 2) {
    return false
  }

  const combinedPieces = candidateCart
    .filter((item) => item.variantId === variantId)
    .reduce((sum, item) => {
      const unitPieces = piecesByUnitId[item.sellingUnitId]
      return sum + (unitPieces ? item.quantity * unitPieces : 0)
    }, 0)

  return combinedPieces <= availablePieces
}

export function loadGuestCartEnvelope(): GuestCartEnvelope {
  const raw = safeStorageGet('local', GUEST_CART_STORAGE_KEY)
  if (!raw) {
    return { version: 1, transferId: '', items: [] }
  }

  try {
    const parsed: unknown = JSON.parse(raw)

    if (Array.isArray(parsed)) {
      const items = sanitizeStoredProductItems(parsed)
      if (items.length === 0) {
        safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
        return { version: 1, transferId: '', items: [] }
      }
      const envelope: GuestCartEnvelope = {
        version: 1,
        transferId: createTransferId(),
        items,
      }
      safeStorageSet('local', GUEST_CART_STORAGE_KEY, JSON.stringify(envelope))
      return envelope
    }

    if (isRecord(parsed) && Array.isArray(parsed.items)) {
      const items = sanitizeStoredProductItems(parsed.items)
      if (items.length === 0) {
        safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
        return { version: 1, transferId: '', items: [] }
      }
      const transferId =
        typeof parsed.transferId === 'string' && parsed.transferId.trim()
          ? parsed.transferId.trim()
          : createTransferId()
      const envelope: GuestCartEnvelope = { version: 1, transferId, items }
      if (
        items.length !== parsed.items.length ||
        transferId !== parsed.transferId
      ) {
        safeStorageSet('local', GUEST_CART_STORAGE_KEY, JSON.stringify(envelope))
      }
      return envelope
    }

    safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
    return { version: 1, transferId: '', items: [] }
  } catch {
    safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
    return { version: 1, transferId: '', items: [] }
  }
}

export function saveGuestCart(items: ProductLineItem[]): {
  ok: boolean
  envelope: GuestCartEnvelope
} {
  const validItems = sanitizeStoredProductItems(items)
  if (validItems.length === 0) {
    safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
    return {
      ok: true,
      envelope: { version: 1, transferId: '', items: [] },
    }
  }

  const envelope: GuestCartEnvelope = {
    version: 1,
    transferId: createTransferId(),
    items: validItems,
  }

  const ok = safeStorageSet(
    'local',
    GUEST_CART_STORAGE_KEY,
    JSON.stringify(envelope)
  )
  return { ok, envelope }
}

function sanitizeCleanedOrderIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const cleaned = raw
    .filter((entry): entry is string => isValidCustomerUuid(entry))
    .map((entry) => entry.trim().toLowerCase())
  return cleaned.slice(-MAX_CLEANED_ORDER_IDS)
}

export function loadUserCartEnvelope(userId: string): UserCartEnvelope {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey) {
    return { version: 1, items: [], appliedTransferIds: [], cleanedOrderIds: [] }
  }

  const raw = safeStorageGet('local', storageKey)
  if (!raw) {
    return { version: 1, items: [], appliedTransferIds: [], cleanedOrderIds: [] }
  }

  try {
    const parsed: unknown = JSON.parse(raw)

    if (Array.isArray(parsed)) {
      const items = sanitizeStoredProductItems(parsed)
      const envelope: UserCartEnvelope = {
        version: 1,
        items,
        appliedTransferIds: [],
        cleanedOrderIds: [],
      }
      if (items.length !== parsed.length) {
        safeStorageSet('local', storageKey, JSON.stringify(envelope))
      }
      return envelope
    }

    if (isRecord(parsed) && Array.isArray(parsed.items)) {
      const items = sanitizeStoredProductItems(parsed.items)
      const appliedTransferIds = sanitizeTransferIds(parsed.appliedTransferIds)
      const cleanedOrderIds = sanitizeCleanedOrderIds(parsed.cleanedOrderIds)
      const envelope: UserCartEnvelope = {
        version: 1,
        items,
        appliedTransferIds,
        cleanedOrderIds,
      }
      if (items.length !== parsed.items.length) {
        safeStorageSet('local', storageKey, JSON.stringify(envelope))
      }
      return envelope
    }

    safeStorageRemove('local', storageKey)
    return { version: 1, items: [], appliedTransferIds: [], cleanedOrderIds: [] }
  } catch {
    safeStorageRemove('local', storageKey)
    return { version: 1, items: [], appliedTransferIds: [], cleanedOrderIds: [] }
  }
}

export function saveUserCart(
  userId: string,
  items: ProductLineItem[],
  appliedTransferIds?: string[],
  cleanedOrderIds?: string[]
): boolean {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey) return false

  const needsExisting =
    appliedTransferIds === undefined || cleanedOrderIds === undefined
  const existing = needsExisting ? loadUserCartEnvelope(userId) : null

  const nextApplied =
    appliedTransferIds !== undefined
      ? sanitizeTransferIds(appliedTransferIds)
      : (existing?.appliedTransferIds ?? [])

  const nextCleaned =
    cleanedOrderIds !== undefined
      ? sanitizeCleanedOrderIds(cleanedOrderIds)
      : (existing?.cleanedOrderIds ?? [])

  const envelope: UserCartEnvelope = {
    version: 1,
    items: sanitizeStoredProductItems(items),
    appliedTransferIds: nextApplied,
    cleanedOrderIds: nextCleaned,
  }

  return safeStorageSet('local', storageKey, JSON.stringify(envelope))
}

const storageLockQueues = new Map<string, Promise<void>>()

/**
 * Returns true when the browser exposes the Web Locks API (secure contexts such
 * as HTTPS or localhost). Only Web Locks coordinates across separate tabs; the
 * in-process FIFO queue below serializes concurrent calls within one tab only.
 */
export function hasCrossTabLockSupport(): boolean {
  const nav = globalThis.navigator as
    | { locks?: { request?: unknown } }
    | undefined
  return Boolean(nav?.locks && typeof nav.locks.request === 'function')
}

/**
 * Serializes cart/checkout read/modify/write cycles. Uses browser Web Locks
 * across tabs when available, paired with an in-process single-tab FIFO queue.
 * Callers must never acquire the same lockName nested inside `fn`.
 */
export async function withCartStorageLock<T>(
  lockName: string,
  fn: () => Promise<T> | T
): Promise<T> {
  const runTask = async (): Promise<T> => {
    const nav = globalThis.navigator as
      | {
          locks?: {
            request?: (
              name: string,
              callback: () => Promise<T>
            ) => Promise<T>
          }
        }
      | undefined

    if (nav?.locks && typeof nav.locks.request === 'function') {
      return nav.locks.request(`gfh-cart-lock-${lockName}`, async () => fn())
    }
    return fn()
  }

  const previous = storageLockQueues.get(lockName) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(runTask)
  const tail = next.then(
    () => undefined,
    () => undefined
  )
  storageLockQueues.set(lockName, tail)

  try {
    return await next
  } finally {
    if (storageLockQueues.get(lockName) === tail) {
      storageLockQueues.delete(lockName)
    }
  }
}

export async function mutateGuestCartLocked(
  mutator: (items: ProductLineItem[]) => ProductLineItem[]
): Promise<{
  ok: boolean
  unsupportedConcurrency?: boolean
  items: ProductLineItem[]
}> {
  if (!hasCrossTabLockSupport()) {
    return {
      ok: false,
      unsupportedConcurrency: true,
      items: loadGuestCartEnvelope().items,
    }
  }

  return withCartStorageLock(GUEST_CART_STORAGE_KEY, () => {
    const current = loadGuestCartEnvelope().items
    const nextItems = sanitizeStoredProductItems(mutator(current))
    const saved = saveGuestCart(nextItems)
    return { ok: saved.ok, items: nextItems }
  })
}

export async function mutateUserCartLocked(
  userId: string,
  mutator: (envelope: UserCartEnvelope) => {
    items: ProductLineItem[]
    appliedTransferIds?: string[]
    cleanedOrderIds?: string[]
  }
): Promise<{
  ok: boolean
  unsupportedConcurrency?: boolean
  items: ProductLineItem[]
}> {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey) {
    return { ok: false, items: [] }
  }

  if (!hasCrossTabLockSupport()) {
    return {
      ok: false,
      unsupportedConcurrency: true,
      items: loadUserCartEnvelope(userId).items,
    }
  }

  return withCartStorageLock(storageKey, () => {
    const current = loadUserCartEnvelope(userId)
    const next = mutator(current)
    const sanitized = sanitizeStoredProductItems(next.items)
    const ok = saveUserCart(
      userId,
      sanitized,
      next.appliedTransferIds ?? current.appliedTransferIds,
      next.cleanedOrderIds ?? current.cleanedOrderIds
    )
    return { ok, items: sanitized }
  })
}

/**
 * Synchronous inner cleanup helper; callers holding the user cart lock must
 * call this directly to avoid re-entering the same lock.
 */
export function runOrderCartCleanupUnlocked(
  userId: string,
  orderId: string,
  submittedLines: ProductLineItem[]
): { ok: boolean; alreadyCleaned: boolean; items: ProductLineItem[] } {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey || !isValidCustomerUuid(orderId)) {
    return { ok: false, alreadyCleaned: false, items: [] }
  }

  const normalizedOrderId = orderId.trim().toLowerCase()
  const normalizedSubmitted = sanitizeStoredProductItems(submittedLines)
  const current = loadUserCartEnvelope(userId)

  if (current.cleanedOrderIds.includes(normalizedOrderId)) {
    return { ok: true, alreadyCleaned: true, items: current.items }
  }

  const remainingByLine = new Map<string, number>()
  for (const line of normalizedSubmitted) {
    const k = `${line.productId}|${line.variantId}|${line.sellingUnitId}`
    remainingByLine.set(k, (remainingByLine.get(k) ?? 0) + line.quantity)
  }

  const nextItems: ProductLineItem[] = []
  for (const item of current.items) {
    const k = `${item.productId}|${item.variantId}|${item.sellingUnitId}`
    const subtractQty = remainingByLine.get(k) ?? 0
    if (subtractQty <= 0) {
      nextItems.push(item)
      continue
    }
    const leftover = item.quantity - subtractQty
    if (leftover > 0) {
      nextItems.push({ ...item, quantity: leftover })
    }
  }

  const nextCleaned = [
    ...current.cleanedOrderIds.slice(-(MAX_CLEANED_ORDER_IDS - 1)),
    normalizedOrderId,
  ]

  const ok = saveUserCart(
    userId,
    nextItems,
    current.appliedTransferIds,
    nextCleaned
  )
  return {
    ok,
    alreadyCleaned: false,
    items: ok ? nextItems : current.items,
  }
}

/**
 * Subtracts purchased quantities from the owning customer's cart exactly once
 * per orderId, preserving unselected items and newer additions.
 */
export async function applyOrderCartCleanup(
  userId: string,
  orderId: string,
  submittedLines: ProductLineItem[],
  options?: { onPersisted?: () => void }
): Promise<{
  ok: boolean
  alreadyCleaned: boolean
  unsupportedConcurrency?: boolean
  items: ProductLineItem[]
}> {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey || !isValidCustomerUuid(orderId)) {
    return { ok: false, alreadyCleaned: false, items: [] }
  }

  if (!hasCrossTabLockSupport()) {
    return {
      ok: false,
      alreadyCleaned: false,
      unsupportedConcurrency: true,
      items: loadUserCartEnvelope(userId).items,
    }
  }

  return withCartStorageLock(storageKey, () => {
    const result = runOrderCartCleanupUnlocked(
      userId,
      orderId,
      submittedLines
    )
    if (result.ok) {
      options?.onPersisted?.()
    }
    return result
  })
}

/**
 * Transfers guest cart items into the validated customer's cart at most once.
 * Saves the destination user cart with the guest transferId before removing
 * the guest cart so failures never drop items and retries never double-count.
 */
export function transferGuestCartToCustomer(
  userId: string
): CartTransferResult {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey) {
    return {
      status: 'error',
      items: [],
      transferredCount: 0,
      message: 'Unable to identify customer cart.',
    }
  }

  const user = loadUserCartEnvelope(userId)
  const guest = loadGuestCartEnvelope()

  if (guest.items.length === 0) {
    return {
      status: 'noop',
      items: user.items,
      transferredCount: 0,
    }
  }

  if (user.appliedTransferIds.includes(guest.transferId)) {
    safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
    return {
      status: 'already_applied',
      items: user.items,
      transferredCount: 0,
    }
  }

  const merged = mergeCartItems(user.items, guest.items)
  const nextApplied = [
    ...user.appliedTransferIds.slice(-(MAX_APPLIED_TRANSFER_IDS - 1)),
    guest.transferId,
  ]

  const saved = saveUserCart(
    userId,
    merged,
    nextApplied,
    user.cleanedOrderIds
  )
  if (!saved) {
    return {
      status: 'error',
      items: merged,
      transferredCount: 0,
      message:
        'Unable to save your cart to browser storage. Your items are preserved in this session.',
    }
  }

  safeStorageRemove('local', GUEST_CART_STORAGE_KEY)
  return {
    status: 'transferred',
    items: merged,
    transferredCount: guest.items.length,
  }
}

/**
 * Coordinates guest-to-customer cart transfer across tabs using canonical lock
 * order (guest cart lock -> customer cart lock) to prevent deadlock.
 * Defers transfer without modifying storage when cross-tab locking is unavailable.
 */
export async function transferGuestCartToCustomerLocked(
  userId: string
): Promise<CartTransferResult> {
  const storageKey = getCustomerCartKey(userId)
  if (!storageKey) {
    return {
      status: 'error',
      items: [],
      transferredCount: 0,
      message: 'Unable to identify customer cart.',
    }
  }

  if (!hasCrossTabLockSupport()) {
    const user = loadUserCartEnvelope(userId)
    const guest = loadGuestCartEnvelope()
    if (guest.items.length === 0) {
      return {
        status: 'noop',
        items: user.items,
        transferredCount: 0,
      }
    }
    return {
      status: 'deferred',
      items: user.items,
      transferredCount: 0,
      message: UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
    }
  }

  return withCartStorageLock(GUEST_CART_STORAGE_KEY, () =>
    withCartStorageLock(storageKey, () => transferGuestCartToCustomer(userId))
  )
}
