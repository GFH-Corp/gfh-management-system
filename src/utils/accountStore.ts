import {
  isNonEmptyString,
  isRecord,
  safeStorageGet,
  safeStorageSet,
} from './storage'

export type OrderItem = {
  name: string
  unitName: string
  quantity: number
  price: number
  subtotal: number
}

export type Order = {
  orderNumber: string
  ownerId?: string
  ownerEmail: string
  customerName: string
  email: string
  phone: string
  fulfillment: 'pickup' | 'delivery'
  payment: string
  address: string
  notes: string
  subtotal: number
  deliveryFee: number | null
  total: number | null
  createdAt: string
  items: OrderItem[]
}

// Local account data (profile/addresses/order history), stored per Supabase user id.
// Keys are scoped to the authenticated user id, never to an email, so legacy demo
// data (keyed by email) can never attach to a real account.

export type Profile = {
  fullName: string
  phone: string
}

export type SavedAddress = {
  id: string
  label: string
  recipient: string
  phone: string
  province: string
  city: string
  barangay: string
  street: string
  zipCode: string
  landmark: string
}

export type OrderRecord = Order & {
  status: string
}

const PREFIX = 'gfh-account-v2-'
const LEGACY_PREFIX = 'gfh-account-'

function key(userId: string, part: 'profile' | 'addresses' | 'orders') {
  return `${PREFIX}${part}-${userId.trim().toLowerCase()}`
}

/** Removes demo-era account data left in localStorage by the simulated auth. */
export function purgeLegacyDemoAccountData(): void {
  try {
    if (typeof window === 'undefined') return
    const stale: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k && k.startsWith(LEGACY_PREFIX) && !k.startsWith(PREFIX)) stale.push(k)
    }
    stale.forEach((k) => window.localStorage.removeItem(k))
  } catch {
    /* storage unavailable */
  }
}

function readJson(storageKey: string): unknown {
  const raw = safeStorageGet('local', storageKey)
  if (!raw) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

export function loadProfile(
  userId: string,
  fallback: Profile = { fullName: '', phone: '' }
): Profile {
  const raw = readJson(key(userId, 'profile'))
  if (isRecord(raw)) {
    return {
      fullName: typeof raw.fullName === 'string' ? raw.fullName : '',
      phone: typeof raw.phone === 'string' ? raw.phone : '',
    }
  }
  return fallback
}

export function saveProfile(userId: string, profile: Profile): boolean {
  return safeStorageSet('local', key(userId, 'profile'), JSON.stringify(profile))
}

export function loadAddresses(userId: string): SavedAddress[] {
  const raw = readJson(key(userId, 'addresses'))
  if (!Array.isArray(raw)) return []

  return raw.filter(
    (item): item is SavedAddress =>
      isRecord(item) &&
      isNonEmptyString(item.id) &&
      isNonEmptyString(item.street) &&
      isNonEmptyString(item.city)
  )
}

export function saveAddresses(
  userId: string,
  addresses: SavedAddress[]
): boolean {
  return safeStorageSet(
    'local',
    key(userId, 'addresses'),
    JSON.stringify(addresses)
  )
}

export function loadOrders(userId: string): OrderRecord[] {
  const raw = readJson(key(userId, 'orders'))
  if (!Array.isArray(raw)) return []

  return raw
    .filter(
      (item): item is OrderRecord =>
        isRecord(item) &&
        isNonEmptyString(item.orderNumber) &&
        isNonEmptyString(item.createdAt) &&
        Array.isArray(item.items)
    )
    .map((order) => ({
      ...order,
      status: isNonEmptyString(order.status)
        ? order.status
        : 'Pending confirmation',
    }))
    .sort(
      (a, b) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt)
    )
}

// Called whenever an order is completed; keeps a permanent history.
export function addOrderToHistory(userId: string, order: Order): void {
  const existing = loadOrders(userId)
  if (existing.some((item) => item.orderNumber === order.orderNumber)) {
    return
  }

  const record: OrderRecord = {
    ...order,
    status: 'Pending confirmation',
  }

  safeStorageSet(
    'local',
    key(userId, 'orders'),
    JSON.stringify([record, ...existing])
  )
}
