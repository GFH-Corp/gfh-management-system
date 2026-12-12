import { isCaseCartLine } from '../src/utils/storage.ts'
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  GUEST_CART_STORAGE_KEY,
  LEGACY_SHARED_CART_KEY,
  fitsVariantInventory,
  getCustomerCartKey,
  loadGuestCartEnvelope,
  loadUserCartEnvelope,
  mergeCartItems,
  purgeLegacySharedCart,
  saveGuestCart,
  saveUserCart,
  transferGuestCartToCustomer,
} from '../src/utils/cartStorage.ts'
import {
  DEFAULT_CUSTOMER_ROUTE,
  resolveCustomerPostAuthRoute,
  sanitizeCustomerDestination,
} from '../src/utils/customerRedirect.ts'
import { createSessionSyncCoordinator } from '../src/utils/sessionSync.ts'
import type { ProductLineItem } from '../src/utils/storage.ts'

function createMemoryStorage() {
  const store = new Map<string, string>()
  let failSetPrefix: string | null = null

  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      if (failSetPrefix && key.startsWith(failSetPrefix)) {
        throw new Error('QuotaExceededError')
      }
      store.set(key, String(value))
    },
    removeItem(key: string): void {
      store.delete(key)
    },
    clear(): void {
      store.clear()
    },
    setFailPrefix(prefix: string | null): void {
      failSetPrefix = prefix
    },
  }
}

const mockLocalStorage = createMemoryStorage()
const mockSessionStorage = createMemoryStorage()

Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: mockLocalStorage,
    sessionStorage: mockSessionStorage,
  },
  configurable: true,
})

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'
const PRODUCT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const VARIANT_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const UNIT_PACK = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const UNIT_BOX = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

function makeItem(
  overrides: Partial<ProductLineItem> = {}
): ProductLineItem {
  return {
    productId: PRODUCT_1,
    variantId: VARIANT_1,
    sellingUnitId: UNIT_PACK,
    unitName: 'case',
    quantity: 2,
    ...overrides,
  }
}

describe('cartStorage isolation and guest-to-customer transfer', () => {
  beforeEach(() => {
    mockLocalStorage.clear()
    mockSessionStorage.clear()
    mockLocalStorage.setFailPrefix(null)
  })

  it('transfers guest items into Customer A once and combines matching lines', () => {
    saveUserCart(USER_A, [makeItem({ quantity: 3 })], [])
    saveGuestCart([
      makeItem({ quantity: 2 }),
      makeItem({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 1 }),
    ])

    const first = transferGuestCartToCustomer(USER_A)
    assert.equal(first.status, 'transferred')
    assert.equal(first.transferredCount, 2)
    assert.deepEqual(
      first.items.map((item) => ({
        sellingUnitId: item.sellingUnitId,
        quantity: item.quantity,
      })),
      [
        { sellingUnitId: UNIT_PACK, quantity: 5 },
        { sellingUnitId: UNIT_BOX, quantity: 1 },
      ]
    )
    assert.equal(mockLocalStorage.getItem(GUEST_CART_STORAGE_KEY), null)

    const second = transferGuestCartToCustomer(USER_A)
    assert.equal(second.status, 'noop')
    assert.equal(second.items[0]?.quantity, 5)
  })

  it('prevents duplicate quantities when transfer runs repeatedly with the same transferId', () => {
    saveUserCart(USER_A, [makeItem({ quantity: 1 })], [])
    const { envelope } = saveGuestCart([makeItem({ quantity: 4 })])

    const first = transferGuestCartToCustomer(USER_A)
    assert.equal(first.status, 'transferred')
    assert.equal(first.items[0]?.quantity, 5)

    // Simulate a crash/re-mount where the guest key still holds the exact same envelope
    mockLocalStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(envelope))

    const replay = transferGuestCartToCustomer(USER_A)
    assert.equal(replay.status, 'already_applied')
    assert.equal(replay.items[0]?.quantity, 5)
    assert.equal(mockLocalStorage.getItem(GUEST_CART_STORAGE_KEY), null)
  })

  it('preserves guest items when saving the customer cart fails', () => {
    saveGuestCart([makeItem({ quantity: 3 })])
    mockLocalStorage.setFailPrefix('gfh-shopping-cart-user-')

    const result = transferGuestCartToCustomer(USER_A)
    assert.equal(result.status, 'error')
    assert.ok(result.message && result.message.length > 0)

    const guestAfterFailure = loadGuestCartEnvelope()
    assert.equal(guestAfterFailure.items.length, 1)
    assert.equal(guestAfterFailure.items[0]?.quantity, 3)

    // Retry succeeds once storage recovers
    mockLocalStorage.setFailPrefix(null)
    const retry = transferGuestCartToCustomer(USER_A)
    assert.equal(retry.status, 'transferred')
    assert.equal(retry.items[0]?.quantity, 3)
  })

  it('keeps Customer A, Customer B, and guest carts completely isolated by UUID', () => {
    saveUserCart(USER_A, [makeItem({ quantity: 4 })], [])
    saveUserCart(USER_B, [makeItem({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 2 })], [])

    assert.equal(loadGuestCartEnvelope().items.length, 0)
    assert.equal(loadUserCartEnvelope(USER_A).items[0]?.quantity, 4)
    assert.equal(loadUserCartEnvelope(USER_B).items.length, 1)
    assert.equal(loadUserCartEnvelope(USER_B).items[0]?.sellingUnitId, UNIT_BOX)
    assert.equal(getCustomerCartKey('not-a-uuid'), null)
  })

  it('purges legacy shared cart without assigning it to any account or touching unrelated keys', () => {
    mockLocalStorage.setItem(
      LEGACY_SHARED_CART_KEY,
      JSON.stringify([makeItem({ quantity: 7 })])
    )
    mockLocalStorage.setItem('unrelated-app-key', 'keep-me')

    purgeLegacySharedCart()

    assert.equal(mockLocalStorage.getItem(LEGACY_SHARED_CART_KEY), null)
    assert.equal(mockLocalStorage.getItem('unrelated-app-key'), 'keep-me')
    assert.equal(loadGuestCartEnvelope().items.length, 0)
    assert.equal(loadUserCartEnvelope(USER_A).items.length, 0)
  })

  it('validates combined piece demand across wholesale units of the same variant', () => {
    const combined = mergeCartItems(
      [makeItem({ sellingUnitId: UNIT_PACK, unitName: 'Pack', quantity: 2 })],
      [makeItem({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 1 })]
    )

    const piecesByUnitId = { [UNIT_PACK]: 6, [UNIT_BOX]: 12 }
    assert.equal(
      fitsVariantInventory(combined, VARIANT_1, UNIT_BOX, {
        availablePieces: 24,
        piecesByUnitId,
      }),
      true
    )
    assert.equal(
      fitsVariantInventory(combined, VARIANT_1, UNIT_BOX, {
        availablePieces: 20,
        piecesByUnitId,
      }),
      false
    )
    assert.equal(
      fitsVariantInventory(combined, VARIANT_1, UNIT_BOX, {
        availablePieces: null,
        piecesByUnitId,
      }),
      false
    )
  })
})

describe('customerRedirect safety and post-auth routing', () => {
  it('allows internal customer routes and rejects external, admin, and auth loop routes', () => {
    assert.equal(sanitizeCustomerDestination('/products'), '/products')
    assert.equal(
      sanitizeCustomerDestination(`/products/${PRODUCT_1}?variant=1`),
      `/products/${PRODUCT_1}?variant=1`
    )
    assert.equal(sanitizeCustomerDestination('/account?tab=orders'), '/account?tab=orders')
    assert.equal(sanitizeCustomerDestination('/cart'), '/cart')
    assert.equal(sanitizeCustomerDestination('/checkout'), '/checkout')

    assert.equal(sanitizeCustomerDestination('https://evil.com'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('//evil.com/products'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('/\\evil.com'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('/admin/login'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('/login'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('/reset-password'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('/auth/complete-profile'), DEFAULT_CUSTOMER_ROUTE)
    assert.equal(sanitizeCustomerDestination('/'), DEFAULT_CUSTOMER_ROUTE)
  })

  it('preserves intended destination through complete-profile when profile is incomplete', () => {
    assert.deepEqual(resolveCustomerPostAuthRoute(false, '/checkout'), {
      to: '/auth/complete-profile',
      state: { from: '/checkout' },
    })
    assert.deepEqual(resolveCustomerPostAuthRoute(true, '/account?tab=orders'), {
      to: '/account?tab=orders',
    })
  })
})

describe('createSessionSyncCoordinator race and stale-response protection', () => {
  it('deduplicates concurrent same-token syncs and ignores stale responses after invalidation or switch', async () => {
    let applied: string[] = []
    let resolveCalls = 0
    let releaseFirst: ((value: string) => void) | null = null

    const coordinator = createSessionSyncCoordinator<string, string>({
      resolve: (session) => {
        resolveCalls += 1
        if (session === 'session-a-slow') {
          return new Promise<string>((resolve) => {
            releaseFirst = resolve
          })
        }
        return Promise.resolve(session)
      },
      apply: (result) => {
        applied.push(result)
      },
    })

    // Concurrent calls for the same token share one lookup
    const p1 = coordinator.run('session-a', 'token-a')
    const p2 = coordinator.run('session-a', 'token-a')
    assert.equal(p1, p2)
    assert.equal(resolveCalls, 1)
    await p1
    assert.deepEqual(applied, ['session-a'])

    // Delayed response from previous account A must not overwrite after logout or switch to B
    applied = []
    const slowA = coordinator.run('session-a-slow', 'token-a-slow')
    coordinator.invalidate()
    await coordinator.run('session-b', 'token-b')
    releaseFirst?.('session-a-slow')
    await slowA

    assert.deepEqual(applied, ['session-b'])
  })
})

describe('Phase 9 cart eligibility', () => {
  it('preserves legacy units in storage and excludes them from new checkout', () => {
    for (const unitName of ['Pack', 'Box']) {
      const line = makeItem({ unitName, quantity: 3 })
      assert.equal(isCaseCartLine(line), false)
      assert.equal(line.quantity, 3)
    }
    assert.ok(isCaseCartLine(makeItem({ unitName: 'case', quantity: 1 })))
    for (const quantity of [0, -1, 1.5, Infinity]) {
      assert.equal(isCaseCartLine(makeItem({ unitName: 'case', quantity })), false)
    }
  })
})
