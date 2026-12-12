import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import {
  UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
  applyOrderCartCleanup,
  loadGuestCartEnvelope,
  loadUserCartEnvelope,
  mutateGuestCartLocked,
  mutateUserCartLocked,
  saveGuestCart,
  saveUserCart,
  transferGuestCartToCustomerLocked,
  withCartStorageLock,
} from '../src/utils/cartStorage.ts'
import {
  cartLineKey,
  clearCheckoutAttempt,
  clearCheckoutAttemptLocked,
  completeOrderCartCleanupLocked,
  createAndPersistCheckoutAttempt,
  createAndPersistCheckoutAttemptLocked,
  getProtectedCartLines,
  loadCheckoutAttempt,
  markCheckoutAttemptCleanupPending,
  markCheckoutAttemptCleanupPendingLocked,
  markCheckoutAttemptUncertain,
  markCheckoutAttemptUncertainLocked,
  retryPendingOrderCartCleanupLocked,
} from '../src/utils/checkoutAttemptStorage.ts'
import { sanitizeCustomerDestination } from '../src/utils/customerRedirect.ts'
import {
  classifyOrderError,
  isSavedAddressEdited,
  parseCustomerOrderResponse,
  parseOrderByRequestResponse,
} from '../src/utils/orderModel.ts'
import type {
  PlaceOrderRpcPayload,
  SupabaseSavedAddress,
} from '../src/utils/orderModel.ts'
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
const ORDER_1 = '33333333-3333-4333-8333-333333333333'
const ORDER_ITEM_1 = '44444444-4444-4444-8444-444444444444'
const HISTORY_1 = '55555555-5555-4555-8555-555555555555'
const ADDRESS_1 = '66666666-6666-4666-8666-666666666666'
const PRODUCT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const VARIANT_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const UNIT_CASE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const UNIT_BOX = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

function makeLine(overrides: Partial<ProductLineItem> = {}): ProductLineItem {
  return {
    productId: PRODUCT_1,
    variantId: VARIANT_1,
    sellingUnitId: UNIT_CASE,
    unitName: 'case',
    quantity: 2,
    ...overrides,
  }
}

function makeRpcPayload(requestId: string): PlaceOrderRpcPayload {
  return {
    p_request_id: requestId,
    p_items: [
      {
        selling_unit_id: UNIT_CASE,
        quantity: 2,
        expected_unit_price: '150.00',
      },
    ],
    p_fulfillment_method: 'pickup',
    p_payment_method: 'cash_on_pickup',
    p_delivery_address: null,
    p_notes: null,
    p_address_id: null,
  }
}

function makeBackendOrderResponse(
  overrides: {
    customerId?: string
    fulfillmentMethod?: 'pickup' | 'delivery'
    paymentMethod?: 'cash_on_pickup' | 'cash_on_delivery'
    deliveryFee?: string | number | null
    total?: string | number | null
    replayed?: boolean
  } = {}
) {
  const fulfillment = overrides.fulfillmentMethod ?? 'pickup'
  const payment =
    overrides.paymentMethod ??
    (fulfillment === 'pickup' ? 'cash_on_pickup' : 'cash_on_delivery')
  const deliveryFee =
    'deliveryFee' in overrides
      ? overrides.deliveryFee
      : fulfillment === 'pickup'
        ? '0.00'
        : null
  const total =
    'total' in overrides
      ? overrides.total
      : fulfillment === 'pickup'
        ? '300.00'
        : null

  return {
    order: {
      id: ORDER_1,
      order_number: `GFH-${ORDER_1}`,
      customer_id: overrides.customerId ?? USER_A,
      customer_name: 'Juan Dela Cruz',
      email: 'juan@example.com',
      phone: '+639171234567',
      fulfillment_method: fulfillment,
      delivery_address:
        fulfillment === 'delivery'
          ? '123 Rizal St, Brgy 1, Makati, Metro Manila, 1200'
          : null,
      delivery_address_snapshot:
        fulfillment === 'delivery'
          ? {
              recipient_name: 'Juan Dela Cruz',
              phone: '+639171234567',
              province: 'Metro Manila',
              city: 'Makati',
              barangay: 'Brgy 1',
              street: '123 Rizal St',
              zip_code: '1200',
              landmark: 'Near plaza',
            }
          : null,
      payment_method: payment,
      status: 'pending_confirmation',
      subtotal: '300.00',
      delivery_fee: deliveryFee,
      total,
      notes: null,
      created_at: '2026-12-07T12:00:00Z',
      updated_at: '2026-12-07T12:00:00Z',
    },
    items: [
      {
        id: ORDER_ITEM_1,
        order_id: ORDER_1,
        variant_id: VARIANT_1,
        selling_unit_id: UNIT_CASE,
        product_name: 'Juice',
        brand_name: 'GFH',
        variant_name: 'Mango',
        size_label: '250ml',
        unit_name: 'Pack',
        pieces_per_unit: 6,
        quantity: 2,
        unit_price: '150.00',
        total_pieces: 12,
        line_total: '300.00',
        created_at: '2026-12-07T12:00:00Z',
      },
    ],
    status_history: [
      {
        id: HISTORY_1,
        order_id: ORDER_1,
        status: 'pending_confirmation',
        created_at: '2026-12-07T12:00:00Z',
      },
    ],
    replayed: overrides.replayed ?? false,
  }
}

describe('orderModel response validation, nullable totals, and error classification', () => {
  it('parses pickup orders with zero delivery fee and delivery orders with null fee/total intact', () => {
    const pickup = parseCustomerOrderResponse(
      makeBackendOrderResponse({ fulfillmentMethod: 'pickup' }),
      USER_A
    )
    assert.ok(pickup)
    assert.equal(pickup.deliveryFee, 0)
    assert.equal(pickup.total, 300)

    const delivery = parseCustomerOrderResponse(
      makeBackendOrderResponse({
        fulfillmentMethod: 'delivery',
        deliveryFee: null,
        total: null,
      }),
      USER_A
    )
    assert.ok(delivery)
    assert.equal(delivery.subtotal, 300)
    assert.equal(delivery.deliveryFee, null)
    assert.equal(delivery.total, null)
    assert.equal(
      delivery.deliveryAddressSnapshot?.recipient_name,
      'Juan Dela Cruz'
    )
  })

  it('rejects foreign customer orders and distinguishes found:false vs found:true', () => {
    const foreign = parseCustomerOrderResponse(
      makeBackendOrderResponse({ customerId: USER_B }),
      USER_A
    )
    assert.equal(foreign, null)

    const notFoundYet = parseOrderByRequestResponse({ found: false }, USER_A)
    assert.deepEqual(notFoundYet, { found: false })

    const foundOrder = parseOrderByRequestResponse(
      { found: true, ...makeBackendOrderResponse({ replayed: true }) },
      USER_A
    )
    assert.ok(foundOrder && foundOrder.found === true)
    assert.equal(foundOrder.order.replayed, true)
  })

  it('detects unsaved edits to a selected Supabase saved address', () => {
    const saved: SupabaseSavedAddress = {
      id: ADDRESS_1,
      customerId: USER_A,
      label: 'Warehouse',
      recipientName: 'Juan Dela Cruz',
      phone: '+639171234567',
      province: 'Metro Manila',
      city: 'Makati',
      barangay: 'Poblacion',
      street: '123 Rizal St',
      zipCode: '1200',
      landmark: 'Near plaza',
      isDefault: true,
    }

    assert.equal(
      isSavedAddressEdited(saved, {
        recipientName: 'Juan Dela Cruz',
        phoneDigits: '9171234567',
        province: 'Metro Manila',
        city: 'Makati',
        barangay: 'Poblacion',
        street: '123 Rizal St',
        zipCode: '1200',
        landmark: 'Near plaza',
      }),
      false
    )

    assert.equal(
      isSavedAddressEdited(saved, {
        recipientName: 'Juan Dela Cruz',
        phoneDigits: '9171234567',
        province: 'Metro Manila',
        city: 'Makati',
        barangay: 'Poblacion',
        street: '456 Ayala Ave',
        zipCode: '1200',
        landmark: 'Near plaza',
      }),
      true
    )
  })

  it('classifies GFH contract errors, lock conflicts, and idempotency conflicts properly', () => {
    const priceChanged = classifyOrderError({ message: 'GFH_PRICE_CHANGED' })
    assert.equal(priceChanged.disposition, 'definitive_reject')
    assert.equal(priceChanged.refreshCatalog, true)

    const conflict = classifyOrderError({ message: 'GFH_IDEMPOTENCY_CONFLICT' })
    assert.equal(conflict.disposition, 'idempotency_conflict')

    const lock = classifyOrderError({ code: '40P01', message: 'deadlock detected' })
    assert.equal(lock.disposition, 'preserve_retry')

    const network = classifyOrderError(new Error('Failed to fetch'))
    assert.equal(network.disposition, 'preserve_retry')

    const auth = classifyOrderError({ message: 'GFH_AUTH_REQUIRED' })
    assert.equal(auth.disposition, 'preserve_retry')
    assert.equal(auth.requiresAuthRecheck, true)
  })

  it('allows /order-confirmation?order=<uuid> in sanitizeCustomerDestination', () => {
    assert.equal(
      sanitizeCustomerDestination(`/order-confirmation?order=${ORDER_1}`),
      `/order-confirmation?order=${ORDER_1}`
    )
  })
})

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator'
)

function createStrictMockWebLocks() {
  const held = new Set<string>()
  const queues = new Map<string, Promise<void>>()

  return {
    request<T>(name: string, callback: () => Promise<T> | T): Promise<T> {
      // Detect nested/re-entrant acquisition of the same lock within the same task
      if (held.has(name)) {
        return Promise.reject(
          new Error(`Re-entrant Web Lock acquisition detected for "${name}"`)
        )
      }

      const prev = queues.get(name) ?? Promise.resolve()
      const next = prev
        .catch(() => undefined)
        .then(async () => {
          if (held.has(name)) {
            throw new Error(`Overlapping Web Lock critical section for "${name}"`)
          }
          held.add(name)
          try {
            return await callback()
          } finally {
            held.delete(name)
          }
        })

      const tail = next.then(
        () => undefined,
        () => undefined
      )
      queues.set(name, tail)
      return next
    },
  }
}

function setNavigatorLocks(locks: ReturnType<typeof createStrictMockWebLocks> | null) {
  Object.defineProperty(globalThis, 'navigator', {
    value: locks ? { locks } : {},
    configurable: true,
  })
}

function restoreNavigator() {
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor)
  } else {
    Object.defineProperty(globalThis, 'navigator', {
      value: undefined,
      configurable: true,
    })
  }
}

describe('checkoutAttemptStorage and protected cart cleanup', () => {
  beforeEach(() => {
    mockLocalStorage.clear()
    mockSessionStorage.clear()
    mockLocalStorage.setFailPrefix(null)
    setNavigatorLocks(createStrictMockWebLocks())
  })

  afterEach(() => {
    restoreNavigator()
  })

  it('rejects new checkouts containing a legacy line without placing the case subset', async () => {
    for (const unitName of ['pack', 'box']) {
      const lines = [makeLine(), makeLine({ sellingUnitId: UNIT_BOX, unitName })]
      saveUserCart(USER_A, lines)
      const result = await createAndPersistCheckoutAttemptLocked(USER_A, makeRpcPayload, lines)
      assert.equal(result.ok, false)
      assert.equal(loadCheckoutAttempt(USER_A), null)
      assert.deepEqual(loadUserCartEnvelope(USER_A).items, lines)
    }
  })

  it('refuses attempt creation when storage fails and reuses the same requestId on retry', () => {
    mockLocalStorage.setFailPrefix('gfh-checkout-attempt-user-')
    const failed = createAndPersistCheckoutAttempt(
      USER_A,
      makeRpcPayload,
      [makeLine({ quantity: 2 })]
    )
    assert.equal(failed.ok, false)
    assert.equal(loadCheckoutAttempt(USER_A), null)

    mockLocalStorage.setFailPrefix(null)
    const created = createAndPersistCheckoutAttempt(
      USER_A,
      makeRpcPayload,
      [makeLine({ quantity: 2 })]
    )
    assert.equal(created.ok, true)

    const reused = createAndPersistCheckoutAttempt(
      USER_A,
      makeRpcPayload,
      [makeLine({ quantity: 2 })]
    )
    assert.equal(reused.ok, true)
    assert.equal(reused.reused, true)
    assert.equal(reused.attempt.requestId, created.attempt.requestId)
  })

  it('preserves uncertain attempts across logout and isolates protected lines by owner', () => {
    const created = createAndPersistCheckoutAttempt(
      USER_A,
      makeRpcPayload,
      [makeLine({ quantity: 2 })]
    )
    assert.equal(created.ok, true)
    markCheckoutAttemptUncertain(USER_A, created.attempt.requestId)

    const protectionA = getProtectedCartLines(USER_A)
    assert.equal(protectionA.hasPendingAttempt, true)
    assert.equal(
      protectionA.minQuantityByLineKey.get(cartLineKey(makeLine())),
      2
    )

    // Account B is completely unaffected by Account A's pending attempt
    const protectionB = getProtectedCartLines(USER_B)
    assert.equal(protectionB.hasPendingAttempt, false)
    assert.equal(protectionB.minQuantityByLineKey.size, 0)
  })

  it('cleans only purchased quantities once, preserves unselected/new additions and appliedTransferIds, and retries cleanly on storage failure', async () => {
    saveUserCart(
      USER_A,
      [
        makeLine({ sellingUnitId: UNIT_CASE, quantity: 3 }),
        makeLine({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 1 }),
      ],
      ['transfer-1']
    )

    const created = createAndPersistCheckoutAttempt(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
    )
    assert.equal(created.ok, true)

    markCheckoutAttemptCleanupPending(
      USER_A,
      created.attempt.requestId,
      ORDER_1,
      `GFH-${ORDER_1}`
    )

    // Cleanup failure retains cleanup_pending attempt and leaves cart intact
    mockLocalStorage.setFailPrefix('gfh-shopping-cart-user-')
    const failedCleanup = await applyOrderCartCleanup(
      USER_A,
      ORDER_1,
      created.attempt.submittedCartLines
    )
    assert.equal(failedCleanup.ok, false)
    assert.equal(loadCheckoutAttempt(USER_A)?.state, 'cleanup_pending')

    // Retry succeeds: 3 - 2 = 1 case left, Box preserved, appliedTransferIds preserved
    mockLocalStorage.setFailPrefix(null)
    const cleanup = await applyOrderCartCleanup(
      USER_A,
      ORDER_1,
      created.attempt.submittedCartLines
    )
    assert.equal(cleanup.ok, true)
    assert.equal(cleanup.alreadyCleaned, false)
    assert.deepEqual(
      cleanup.items.map((item) => ({
        unit: item.sellingUnitId,
        qty: item.quantity,
      })),
      [
        { unit: UNIT_CASE, qty: 1 },
        { unit: UNIT_BOX, qty: 1 },
      ]
    )

    const envelope = loadUserCartEnvelope(USER_A)
    assert.deepEqual(envelope.appliedTransferIds, ['transfer-1'])
    assert.deepEqual(envelope.cleanedOrderIds, [ORDER_1])

    // Replay of cleanup for same orderId is an idempotent no-op
    const replayCleanup = await applyOrderCartCleanup(
      USER_A,
      ORDER_1,
      created.attempt.submittedCartLines
    )
    assert.equal(replayCleanup.ok, true)
    assert.equal(replayCleanup.alreadyCleaned, true)
    assert.equal(replayCleanup.items[0]?.quantity, 1)

    assert.equal(
      clearCheckoutAttempt(USER_A, created.attempt.requestId),
      false
    )
    assert.equal(
      clearCheckoutAttempt(USER_A, created.attempt.requestId, {
        allowCleanupPending: true,
      }),
      true
    )
    assert.equal(loadCheckoutAttempt(USER_A), null)
  })

  it('serializes concurrent cart cleanup and addition operations under lock', async () => {
    saveUserCart(USER_A, [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })], [])

    await Promise.all([
      applyOrderCartCleanup(USER_A, ORDER_1, [
        makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 }),
      ]),
      mutateUserCartLocked(USER_A, (env) => ({
        ...env,
        items: [
          ...env.items,
          makeLine({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 4 }),
        ],
      })),
      withCartStorageLock('probe', () => 'done'),
    ])

    const finalEnvelope = loadUserCartEnvelope(USER_A)
    assert.deepEqual(
      finalEnvelope.items.map((item) => ({
        unit: item.sellingUnitId,
        qty: item.quantity,
      })),
      [{ unit: UNIT_BOX, qty: 4 }]
    )
    assert.deepEqual(finalEnvelope.cleanedOrderIds, [ORDER_1])
  })

  it('serializes concurrent createAndPersistCheckoutAttemptLocked calls and reuses the single requestId without overwriting', async () => {
    saveUserCart(USER_A, [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })], [])

    const [first, second] = await Promise.all([
      createAndPersistCheckoutAttemptLocked(
        USER_A,
        makeRpcPayload,
        [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
      ),
      createAndPersistCheckoutAttemptLocked(
        USER_A,
        (requestId) => ({
          ...makeRpcPayload(requestId),
          p_notes: 'second-tab-notes-must-not-overwrite',
        }),
        [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
      ),
    ])

    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.equal(first.reused, false)
    assert.equal(second.reused, true)
    assert.equal(second.attempt.requestId, first.attempt.requestId)
    assert.equal(second.attempt.payload.p_notes, null)
  })

  it('rejects new attempt creation if a concurrent cart mutation removed or reduced submitted lines', async () => {
    saveUserCart(USER_A, [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })], [])

    const [, attemptResult] = await Promise.all([
      mutateUserCartLocked(USER_A, (env) => ({
        ...env,
        items: [],
      })),
      createAndPersistCheckoutAttemptLocked(
        USER_A,
        makeRpcPayload,
        [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
      ),
    ])

    assert.equal(attemptResult.ok, false)
    assert.equal(attemptResult.cartChanged, true)
    assert.equal(loadCheckoutAttempt(USER_A), null)
  })

  it('defers unsafe cart/attempt/cleanup writes when Web Locks is unavailable while keeping read-only recovery and recovering once supported again', async () => {
    saveUserCart(USER_A, [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })], [])
    saveGuestCart([makeLine({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 1 })])

    const seeded = createAndPersistCheckoutAttempt(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
    )
    assert.equal(seeded.ok, true)

    setNavigatorLocks(null)

    // Cart writes and guest transfer are refused/deferred without touching storage
    const guestMutation = await mutateGuestCartLocked((items) => [
      ...items,
      makeLine({ sellingUnitId: UNIT_CASE, quantity: 9 }),
    ])
    assert.equal(guestMutation.ok, false)
    assert.equal(guestMutation.unsupportedConcurrency, true)
    assert.equal(loadGuestCartEnvelope().items.length, 1)

    const userMutation = await mutateUserCartLocked(USER_A, (env) => ({
      ...env,
      items: [],
    }))
    assert.equal(userMutation.ok, false)
    assert.equal(userMutation.unsupportedConcurrency, true)
    assert.equal(loadUserCartEnvelope(USER_A).items.length, 1)

    const deferredTransfer = await transferGuestCartToCustomerLocked(USER_A)
    assert.equal(deferredTransfer.status, 'deferred')
    assert.equal(deferredTransfer.items.length, 1)
    assert.equal(loadGuestCartEnvelope().items.length, 1)

    // Attempt state mutations and clearing are refused without touching persisted attempt
    assert.equal(
      await markCheckoutAttemptUncertainLocked(USER_A, seeded.attempt.requestId),
      null
    )
    assert.equal(
      await markCheckoutAttemptCleanupPendingLocked(
        USER_A,
        seeded.attempt.requestId,
        ORDER_1,
        `GFH-${ORDER_1}`
      ),
      null
    )
    assert.equal(
      await clearCheckoutAttemptLocked(USER_A, seeded.attempt.requestId),
      false
    )
    assert.equal(loadCheckoutAttempt(USER_A)?.state, 'submitting')

    // Read-only reuse of the existing attempt remains accessible
    const recovered = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
    )
    assert.equal(recovered.ok, true)
    assert.equal(recovered.reused, true)
    assert.equal(recovered.attempt.requestId, seeded.attempt.requestId)

    // Cleanup is also refused without Web Locks and preserves both attempt and cart
    const blockedCleanup = await completeOrderCartCleanupLocked(
      USER_A,
      ORDER_1,
      seeded.attempt.requestId,
      seeded.attempt.submittedCartLines
    )
    assert.equal(blockedCleanup.ok, false)
    assert.equal(blockedCleanup.unsupportedConcurrency, true)
    assert.equal(loadCheckoutAttempt(USER_A)?.requestId, seeded.attempt.requestId)
    assert.equal(loadUserCartEnvelope(USER_A).items.length, 1)

    // Reopen in a supported browser: transfer and original-attempt cleanup succeed once
    setNavigatorLocks(createStrictMockWebLocks())

    const resumedTransfer = await transferGuestCartToCustomerLocked(USER_A)
    assert.equal(resumedTransfer.status, 'transferred')
    assert.equal(loadGuestCartEnvelope().items.length, 0)

    const blockedNewOverExisting = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
    )
    assert.equal(blockedNewOverExisting.ok, true)
    assert.equal(blockedNewOverExisting.reused, true)
    assert.equal(
      blockedNewOverExisting.attempt.requestId,
      seeded.attempt.requestId
    )

    markCheckoutAttemptCleanupPending(
      USER_A,
      seeded.attempt.requestId,
      ORDER_1,
      `GFH-${ORDER_1}`
    )
    const retried = await retryPendingOrderCartCleanupLocked(USER_A)
    assert.equal(retried.ok, true)
    assert.equal(retried.orderId, ORDER_1)
    assert.equal(loadCheckoutAttempt(USER_A), null)
    assert.deepEqual(
      loadUserCartEnvelope(USER_A).items.map((item) => ({
        unit: item.sellingUnitId,
        qty: item.quantity,
      })),
      [{ unit: UNIT_BOX, qty: 1 }]
    )
  })

  it('prevents new attempt creation without Web Locks when no attempt exists', async () => {
    saveUserCart(USER_A, [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })], [])
    setNavigatorLocks(null)

    const blockedNew = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
    )
    assert.equal(blockedNew.ok, false)
    assert.equal(blockedNew.unsupportedConcurrency, true)
    assert.equal(loadCheckoutAttempt(USER_A), null)
  })

  it('ignores late transitions or clears from an older attempt, another customer, or regressions after cleanup_pending', async () => {
    saveUserCart(USER_A, [makeLine({ sellingUnitId: UNIT_CASE, quantity: 3 })], [])

    const attemptA = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 2 })]
    )
    assert.equal(attemptA.ok, true)
    assert.equal(
      await clearCheckoutAttemptLocked(USER_A, attemptA.attempt.requestId),
      true
    )

    const attemptB = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 3 })]
    )
    assert.equal(attemptB.ok, true)
    assert.notEqual(attemptB.attempt.requestId, attemptA.attempt.requestId)

    // Delayed responses from attempt A or another customer must not affect attempt B
    assert.equal(
      await markCheckoutAttemptUncertainLocked(USER_A, attemptA.attempt.requestId),
      null
    )
    assert.equal(
      await markCheckoutAttemptCleanupPendingLocked(
        USER_A,
        attemptA.attempt.requestId,
        ORDER_1,
        `GFH-${ORDER_1}`
      ),
      null
    )
    assert.equal(
      await clearCheckoutAttemptLocked(USER_A, attemptA.attempt.requestId),
      false
    )
    assert.equal(
      await clearCheckoutAttemptLocked(USER_B, attemptB.attempt.requestId),
      false
    )
    assert.equal(loadCheckoutAttempt(USER_A)?.state, 'submitting')

    // Once attempt B is cleanup_pending, late uncertain/clear for attempt B cannot downgrade or delete it
    const pendingB = await markCheckoutAttemptCleanupPendingLocked(
      USER_A,
      attemptB.attempt.requestId,
      ORDER_1,
      `GFH-${ORDER_1}`
    )
    assert.equal(pendingB?.state, 'cleanup_pending')

    const afterLateUncertain = await markCheckoutAttemptUncertainLocked(
      USER_A,
      attemptB.attempt.requestId
    )
    assert.equal(afterLateUncertain?.state, 'cleanup_pending')
    assert.equal(
      await clearCheckoutAttemptLocked(USER_A, attemptB.attempt.requestId),
      false
    )
    assert.equal(loadCheckoutAttempt(USER_A)?.requestId, attemptB.attempt.requestId)
  })

  it('keeps customer-facing unsupported-sync messaging free of technical implementation terms', () => {
    const lower = UNSUPPORTED_BROWSER_STORAGE_MESSAGE.toLowerCase()
    assert.equal(lower.includes('navigator.locks'), false)
    assert.equal(lower.includes('web locks'), false)
    assert.equal(lower.includes('localstorage'), false)
    assert.equal(lower.includes('gfh-'), false)
  })

  it('coordinates transferGuestCartToCustomerLocked and completeOrderCartCleanupLocked without re-entrant lock acquisition', async () => {
    saveUserCart(
      USER_A,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 1 })],
      [],
      [ORDER_1]
    )
    saveGuestCart([makeLine({ sellingUnitId: UNIT_BOX, unitName: 'Box', quantity: 2 })])

    const transfer = await transferGuestCartToCustomerLocked(USER_A)
    assert.equal(transfer.status, 'transferred')
    const afterTransfer = loadUserCartEnvelope(USER_A)
    assert.equal(afterTransfer.items.length, 2)
    assert.deepEqual(afterTransfer.cleanedOrderIds, [ORDER_1])
    assert.equal(afterTransfer.appliedTransferIds.length, 1)

    const ORDER_2 = '77777777-7777-4777-8777-777777777777'
    const attempt = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      makeRpcPayload,
      [makeLine({ sellingUnitId: UNIT_CASE, quantity: 1 })]
    )
    assert.equal(attempt.ok, true)

    const cleanup = await completeOrderCartCleanupLocked(
      USER_A,
      ORDER_2,
      attempt.attempt.requestId,
      attempt.attempt.submittedCartLines
    )
    assert.equal(cleanup.ok, true)
    assert.equal(loadCheckoutAttempt(USER_A), null)
    const afterCleanup = loadUserCartEnvelope(USER_A)
    assert.deepEqual(
      afterCleanup.items.map((item) => ({
        unit: item.sellingUnitId,
        qty: item.quantity,
      })),
      [{ unit: UNIT_BOX, qty: 2 }]
    )
    assert.deepEqual(afterCleanup.cleanedOrderIds, [ORDER_1, ORDER_2])
  })
})
