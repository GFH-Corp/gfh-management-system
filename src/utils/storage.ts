import { runtimeAppEnvironment } from './appEnvironment.ts'

export type ProductLineItem = {
  productId: string
  variantId: string
  sellingUnitId: string
  unitName: string
  quantity: number
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_UNIT_NAMES = new Set(['pack', 'box', 'case'])

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export type StorageKind = 'local' | 'session'

function resolveStorage(kind: StorageKind): Storage | null {
  if (typeof window === 'undefined') return null
  return kind === 'local' ? window.localStorage : window.sessionStorage
}

function scopeStorageKey(key: string): string {
  const prefix = runtimeAppEnvironment.storagePrefix
  if (!prefix || key.startsWith(prefix)) return key
  return `${prefix}${key}`
}

export function safeStorageGet(kind: StorageKind, key: string): string | null {
  try {
    return resolveStorage(kind)?.getItem(scopeStorageKey(key)) ?? null
  } catch {
    return null
  }
}

export function safeStorageSet(
  kind: StorageKind,
  key: string,
  value: string
): boolean {
  try {
    const storage = resolveStorage(kind)
    if (!storage) return false
    storage.setItem(scopeStorageKey(key), value)
    return true
  } catch {
    console.warn(`Unable to save "${key}" to browser storage.`)
    return false
  }
}

export function safeStorageRemove(kind: StorageKind, key: string): void {
  try {
    resolveStorage(kind)?.removeItem(scopeStorageKey(key))
  } catch {
    console.warn(`Unable to remove "${key}" from browser storage.`)
  }
}

export function isCaseCartLine(item: ProductLineItem): boolean {
  return item.unitName.trim().toLowerCase() === 'case' &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0
}

// Saved carts and unresolved attempts may still contain historical units.
export function isValidProductItemList(items: ProductLineItem[]): boolean {
  for (const item of items) {
    if (
      !UUID_REGEX.test(item.productId) ||
      !UUID_REGEX.test(item.variantId) ||
      !UUID_REGEX.test(item.sellingUnitId) ||
      !ALLOWED_UNIT_NAMES.has(item.unitName.trim().toLowerCase()) ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1
    ) {
      return false
    }
  }

  return true
}

/**
 * Filters untrusted parsed storage data down to valid, non-duplicate
 * UUID-backed product line items. Obsolete numeric demo IDs are discarded.
 */
export function sanitizeStoredProductItems(raw: unknown): ProductLineItem[] {
  if (!Array.isArray(raw)) return []

  const validItems: ProductLineItem[] = []

  for (const item of raw) {
    if (!isRecord(item)) continue

    if (
      typeof item.productId !== 'string' ||
      typeof item.variantId !== 'string' ||
      typeof item.sellingUnitId !== 'string' ||
      typeof item.unitName !== 'string' ||
      typeof item.quantity !== 'number'
    ) {
      continue
    }

    const candidate: ProductLineItem = {
      productId: item.productId.trim(),
      variantId: item.variantId.trim(),
      sellingUnitId: item.sellingUnitId.trim(),
      unitName: item.unitName.trim(),
      quantity: item.quantity,
    }

    const duplicate = validItems.some(
      (existing) =>
        existing.productId === candidate.productId &&
        existing.variantId === candidate.variantId &&
        existing.sellingUnitId === candidate.sellingUnitId
    )

    if (!duplicate && isValidProductItemList([candidate])) {
      validItems.push(candidate)
    }
  }

  return validItems
}
