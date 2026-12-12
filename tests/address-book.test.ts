import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { isValidCustomerUuid, saveUserCart } from '../src/utils/cartStorage.ts'
import {
  clearCheckoutAttempt,
  createAndPersistCheckoutAttemptLocked,
  loadCheckoutAttempt,
} from '../src/utils/checkoutAttemptStorage.ts'
import type { PlaceOrderRpcPayload } from '../src/utils/orderModel.ts'
import {
  ADDRESS_FIELD_LIMITS,
  ADDRESS_SELECT_COLUMNS,
  buildCheckoutDeliveryPayload,
  buildSaveAddressRpcPayload,
  classifyAddressError,
  createDraftFromLegacyAddress,
  doesAddressMatchDraft,
  formatCustomerAddressLine,
  generateAddressUuid,
  hasControlCharacters,
  isCheckoutFormEditedFromSaved,
  isCurrentAddressRequest,
  parseCustomerAddressList,
  parseCustomerAddressRow,
  parseDeleteAddressResponse,
  reconcileCheckoutAddressesOnRefresh,
  resolveCreateAddressSubmission,
  sortCustomerAddresses,
  toAddressPhoneDigits,
  validateAddressFormInput,
  validateDeliverySnapshotInput,
} from '../src/utils/addressModel.ts'
import type {
  AddressFormValues,
  SaveCustomerAddressRpcPayload,
} from '../src/utils/addressModel.ts'

function createMemoryStorage() {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null
    },
    getItem(key: string): string | null {
      return store.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value))
    },
    removeItem(key: string): void {
      store.delete(key)
    },
    clear(): void {
      store.clear()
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
const ADDR_1 = '66666666-6666-4666-8666-666666666661'
const ADDR_2 = '66666666-6666-4666-8666-666666666662'
const ADDR_3 = '66666666-6666-4666-8666-666666666663'
const UNIT_PACK = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const PRODUCT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const VARIANT_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const lockQueues = new Map<string, Promise<unknown>>()
const defaultNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator'
)

function installMockWebLocks() {
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      locks: {
        async request<T>(
          name: string,
          cb: () => Promise<T>
        ): Promise<T> {
          const prev = lockQueues.get(name) ?? Promise.resolve()
          const next = prev.then(() => cb(), () => cb())
          lockQueues.set(name, next)
          try {
            return await next
          } finally {
            if (lockQueues.get(name) === next) {
              lockQueues.delete(name)
            }
          }
        },
      },
    },
    configurable: true,
  })
}

function restoreNavigator() {
  if (defaultNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', defaultNavigatorDescriptor)
  } else {
    delete (globalThis as Record<string, unknown>).navigator
  }
}

function makeServerAddressRow(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: ADDR_1,
    user_id: USER_A,
    label: 'Warehouse',
    recipient_name: 'Maria Santos',
    phone: '+639171234567',
    province: 'Batangas',
    city: 'Lipa City',
    barangay: 'Mataas na Lupa',
    street: '123 Mabini St',
    zip_code: '4217',
    landmark: 'Near Blue Gate',
    is_default: false,
    created_at: '2026-12-01T08:00:00.000Z',
    ...overrides,
  }
}

function makeFormValues(
  overrides: Partial<AddressFormValues> = {}
): AddressFormValues {
  return {
    label: '  Storefront  ',
    recipientName: '  Maria Santos  ',
    phoneDigits: '9171234567',
    province: '  Batangas ',
    city: ' Lipa City ',
    barangay: ' Sabang ',
    street: ' 45 JP Laurel Hwy ',
    zipCode: ' 4217 ',
    landmark: '  Across Plaza ',
    ...overrides,
  }
}

describe('Customer Address Book Model & Checkout Integration', () => {
  beforeEach(() => {
    mockLocalStorage.clear()
    mockSessionStorage.clear()
    lockQueues.clear()
    installMockWebLocks()
  })

  afterEach(() => {
    restoreNavigator()
  })

  it('selects explicit public.addresses columns, enforces ownership, and sorts deterministically', () => {
    assert.equal(
      ADDRESS_SELECT_COLUMNS,
      'id, user_id, label, recipient_name, phone, province, city, barangay, street, zip_code, landmark, is_default, created_at'
    )

    const parsed = parseCustomerAddressList(
      [
        makeServerAddressRow({
          id: ADDR_3,
          user_id: USER_A,
          label: 'Third Non-default',
          is_default: false,
          created_at: '2026-12-02T09:00:00.000Z',
        }),
        makeServerAddressRow({
          id: ADDR_2,
          user_id: USER_B, // foreign user row must be filtered out
          label: 'User B Address',
          is_default: true,
        }),
        makeServerAddressRow({
          id: ADDR_1,
          user_id: USER_A,
          label: 'Oldest Non-default',
          is_default: false,
          created_at: '2026-12-01T08:00:00.000Z',
        }),
        makeServerAddressRow({
          id: ADDR_2,
          user_id: USER_A,
          label: 'Default Warehouse',
          is_default: true,
          created_at: '2026-12-03T10:00:00.000Z',
        }),
      ],
      USER_A
    )

    assert.equal(parsed.length, 3)
    assert.deepEqual(
      parsed.map((a) => a.id),
      [ADDR_2, ADDR_1, ADDR_3]
    )
    assert.equal(parsed[0].isDefault, true)

    // Verify deterministic id tie-breaker when timestamps match
    const tied = sortCustomerAddresses([
      { ...parsed[1], id: ADDR_3, createdAt: '2026-12-01T08:00:00.000Z' },
      { ...parsed[1], id: ADDR_1, createdAt: '2026-12-01T08:00:00.000Z' },
    ])
    assert.deepEqual(
      tied.map((a) => a.id),
      [ADDR_1, ADDR_3]
    )
  })

  it('validates form fields, rejects control characters & blanks, and sends only the 8 p_address fields', () => {
    const valid = validateAddressFormInput(makeFormValues())
    assert.equal(valid.ok, true)
    if (!valid.ok) return

    assert.equal(valid.label, 'Storefront')
    assert.deepEqual(valid.address, {
      recipient_name: 'Maria Santos',
      phone: '+639171234567',
      province: 'Batangas',
      city: 'Lipa City',
      barangay: 'Sabang',
      street: '45 JP Laurel Hwy',
      zip_code: '4217',
      landmark: 'Across Plaza',
    })

    const payload = buildSaveAddressRpcPayload({
      addressId: ADDR_1.toUpperCase(),
      label: valid.label,
      address: {
        ...valid.address,
        // Simulate stray fields that must never enter p_address
        ...({ user_id: USER_B, is_default: true } as Record<string, unknown>),
      },
      makeDefault: false,
      create: true,
    })

    assert.equal(payload.p_address_id, ADDR_1)
    assert.equal(payload.p_make_default, false)
    assert.equal(payload.p_create, true)
    assert.deepEqual(Object.keys(payload.p_address).sort(), [
      'barangay',
      'city',
      'landmark',
      'phone',
      'province',
      'recipient_name',
      'street',
      'zip_code',
    ])

    // Blank required & control character rejections
    assert.equal(
      validateAddressFormInput(makeFormValues({ label: '   ' })).ok,
      false
    )
    assert.equal(hasControlCharacters('Line1\nLine2'), true)
    assert.equal(
      validateAddressFormInput(makeFormValues({ street: '123 Main\nUnit 2' })).ok,
      false
    )
    assert.equal(
      validateAddressFormInput(makeFormValues({ landmark: 'Near\x00Gate' })).ok,
      false
    )
    assert.equal(
      validateAddressFormInput(
        makeFormValues({ label: 'x'.repeat(ADDRESS_FIELD_LIMITS.label + 1) })
      ).ok,
      false
    )
    assert.equal(
      validateAddressFormInput(
        makeFormValues({
          zipCode: 'x'.repeat(ADDRESS_FIELD_LIMITS.zipCode + 1),
        })
      ).ok,
      false
    )
    assert.equal(
      validateAddressFormInput(makeFormValues({ phoneDigits: '09171234567' })).ok,
      false
    )

    // Optional landmark clears to null
    const noLandmark = validateDeliverySnapshotInput(
      makeFormValues({ landmark: '   ' })
    )
    assert.equal(noLandmark.ok, true)
    if (noLandmark.ok) {
      assert.equal(noLandmark.address.landmark, null)
    }

    // Legacy non-UUID IDs are rejected by RPC payload builder
    assert.throws(() =>
      buildSaveAddressRpcPayload({
        addressId: 'addr-1712345678901',
        label: valid.label,
        address: valid.address,
      })
    )
  })

  it('parses RPC responses and classifies GFH error codes cleanly without raw SQL leakage', () => {
    const completeRow = parseCustomerAddressRow(makeServerAddressRow(), USER_A)
    assert.ok(completeRow)
    assert.equal(
      formatCustomerAddressLine(completeRow),
      '123 Mabini St, Mataas na Lupa, Lipa City, Batangas, 4217'
    )

    // Wrapped object or wrong owner must be rejected
    assert.equal(
      parseCustomerAddressRow({ address: makeServerAddressRow() }, USER_A),
      null
    )
    assert.equal(
      parseCustomerAddressRow(makeServerAddressRow({ user_id: USER_B }), USER_A),
      null
    )

    assert.deepEqual(
      parseDeleteAddressResponse({ address_id: ADDR_1, deleted: true }),
      { addressId: ADDR_1, deleted: true }
    )
    assert.deepEqual(
      parseDeleteAddressResponse({ address_id: ADDR_1, deleted: false }),
      { addressId: ADDR_1, deleted: false }
    )
    assert.equal(
      parseDeleteAddressResponse({ address_id: 'not-a-uuid', deleted: true }),
      null
    )

    const conflict = classifyAddressError({
      message: 'GFH_ADDRESS_CONFLICT: row differs from request for user 123',
    })
    assert.equal(conflict.kind, 'conflict')
    assert.equal(conflict.preserveDraft, true)
    assert.equal(conflict.userMessage.includes('123 Mabini'), false)

    const notFound = classifyAddressError({ code: 'GFH_ADDRESS_NOT_FOUND' })
    assert.equal(notFound.kind, 'not_found')
    assert.equal(notFound.shouldRefresh, true)

    const authErr = classifyAddressError({ message: 'GFH_AUTH_REQUIRED' })
    assert.equal(authErr.requiresAuthRecheck, true)

    const profErr = classifyAddressError({ message: 'GFH_PROFILE_INCOMPLETE' })
    assert.equal(profErr.requiresProfileCompletion, true)

    const missingRpc = classifyAddressError({
      code: 'PGRST202',
      message: 'Could not find the function public.save_customer_address',
    })
    assert.equal(missingRpc.kind, 'rpc_unavailable')
  })

  it('ignores stale or cross-owner async address responses', () => {
    assert.equal(isCurrentAddressRequest(USER_A, USER_A, 3, 3), true)
    assert.equal(isCurrentAddressRequest(USER_A, USER_A, 4, 3), false)
    assert.equal(isCurrentAddressRequest(USER_B, USER_A, 3, 3), false)
    assert.equal(isCurrentAddressRequest(null, USER_A, 3, 3), false)
  })

  it('recovers uncertain creates using the same retained UUID without duplicate inserts or silent overwrites', async () => {
    const validated = validateAddressFormInput(makeFormValues({ landmark: '' }))
    assert.equal(validated.ok, true)
    if (!validated.ok) return

    const draftUuid = generateAddressUuid()
    assert.equal(isValidCustomerUuid(draftUuid), true)

    const payload: SaveCustomerAddressRpcPayload = buildSaveAddressRpcPayload({
      addressId: draftUuid,
      label: validated.label,
      address: validated.address,
      makeDefault: true,
      create: true,
    })

    // 1. Timeout happens -> retry checks owned row by same UUID -> row already persisted with identical data
    let saveCalls = 0
    const matchingRow = parseCustomerAddressRow(
      makeServerAddressRow({
        id: draftUuid,
        label: validated.label,
        recipient_name: validated.address.recipient_name,
        phone: validated.address.phone,
        province: validated.address.province,
        city: validated.address.city,
        barangay: validated.address.barangay,
        street: validated.address.street,
        zip_code: validated.address.zip_code,
        landmark: validated.address.landmark,
        is_default: true,
      }),
      USER_A
    )!

    assert.equal(
      doesAddressMatchDraft(matchingRow, validated.label, validated.address),
      true
    )

    const recoveredResult = await resolveCreateAddressSubmission({
      userId: USER_A,
      payload,
      checkExistingFirst: true,
      fetchById: async (_uid, id) => {
        assert.equal(id, draftUuid)
        return { ok: true, address: matchingRow }
      },
      saveRpc: async () => {
        saveCalls += 1
        return { ok: true, address: matchingRow }
      },
    })
    assert.equal(recoveredResult.status, 'saved')
    if (recoveredResult.status === 'saved') {
      assert.equal(recoveredResult.recovered, true)
      assert.equal(recoveredResult.address.id, draftUuid)
    }
    assert.equal(saveCalls, 0)

    // 2. Retry finds different row content at same UUID -> GFH_ADDRESS_CONFLICT without overwriting
    const differentRow = parseCustomerAddressRow(
      makeServerAddressRow({ id: draftUuid, street: '999 Different Blvd' }),
      USER_A
    )!
    const conflictResult = await resolveCreateAddressSubmission({
      userId: USER_A,
      payload,
      checkExistingFirst: true,
      fetchById: async () => ({ ok: true, address: differentRow }),
      saveRpc: async () => {
        saveCalls += 1
        return { ok: true, address: differentRow }
      },
    })
    assert.equal(conflictResult.status, 'conflict')
    assert.equal(saveCalls, 0)

    // 3. Retry finds null row -> replays saveRpc with the exact same UUID and p_create: true
    let seenRetryPayload: SaveCustomerAddressRpcPayload | null = null
    const replayedResult = await resolveCreateAddressSubmission({
      userId: USER_A,
      payload,
      checkExistingFirst: true,
      fetchById: async () => ({ ok: true, address: null }),
      saveRpc: async (_uid, submitted) => {
        seenRetryPayload = submitted
        return { ok: true, address: matchingRow }
      },
    })
    assert.equal(replayedResult.status, 'saved')
    assert.ok(seenRetryPayload)
    assert.equal(seenRetryPayload!.p_address_id, draftUuid)
    assert.equal(seenRetryPayload!.p_create, true)
  })

  it('prepares legacy browser-only drafts with fresh UUIDs and leaves browser storage untouched', () => {
    const legacyKeyA = `gfh-account-v2-addresses-${USER_A}`
    const legacyPayload = JSON.stringify([
      {
        id: 'addr-1700000000000',
        label: 'Old Office',
        recipient: 'Maria Santos',
        phone: '9171234567',
        province: 'Batangas',
        city: 'Lipa City',
        barangay: 'Marawoy',
        street: '10 Rizal Ave',
        zipCode: '4217',
        landmark: 'Near School',
      },
    ])
    mockLocalStorage.setItem(legacyKeyA, legacyPayload)

    const draft = createDraftFromLegacyAddress(
      JSON.parse(mockLocalStorage.getItem(legacyKeyA)!)[0],
      true
    )

    assert.notEqual(draft.addressId, 'addr-1700000000000')
    assert.equal(isValidCustomerUuid(draft.addressId), true)
    assert.equal(draft.phoneDigits, '9171234567')
    assert.equal(draft.makeDefault, true)
    assert.equal(toAddressPhoneDigits('09171234567'), '9171234567')
    assert.equal(mockLocalStorage.getItem(legacyKeyA), legacyPayload)
  })

  it('preselects only an actual saved default and detects saved-address edits or disappearance on refresh', () => {
    const nonDefault1 = parseCustomerAddressRow(
      makeServerAddressRow({ id: ADDR_1, is_default: false }),
      USER_A
    )!
    const nonDefault2 = parseCustomerAddressRow(
      makeServerAddressRow({
        id: ADDR_2,
        label: 'Second',
        is_default: false,
      }),
      USER_A
    )!
    const explicitDefault = parseCustomerAddressRow(
      makeServerAddressRow({
        id: ADDR_2,
        label: 'Main Warehouse',
        is_default: true,
      }),
      USER_A
    )!

    // Must NOT blindly preselect list[0] when no address is marked default
    const noDefaultRes = reconcileCheckoutAddressesOnRefresh({
      selectedAddressId: '',
      selectedSavedSnapshot: null,
      addressTouched: false,
      hasPendingAttempt: false,
      refreshedList: [nonDefault1, nonDefault2],
    })
    assert.equal(noDefaultRes.action, 'require_selection')

    // Preselects explicit default when untouched
    const withDefaultRes = reconcileCheckoutAddressesOnRefresh({
      selectedAddressId: '',
      selectedSavedSnapshot: null,
      addressTouched: false,
      hasPendingAttempt: false,
      refreshedList: [nonDefault1, explicitDefault],
    })
    assert.equal(withDefaultRes.action, 'preselect_default')
    if (withDefaultRes.action === 'preselect_default') {
      assert.equal(withDefaultRes.defaultAddress.id, explicitDefault.id)
    }

    // Never overwrites manual entry when addressTouched is true
    const manualRes = reconcileCheckoutAddressesOnRefresh({
      selectedAddressId: 'new',
      selectedSavedSnapshot: null,
      addressTouched: true,
      hasPendingAttempt: false,
      refreshedList: [explicitDefault],
    })
    assert.equal(manualRes.action, 'keep')

    // Flags server edit of selected address so customer must review
    const updatedServerCopy = {
      ...explicitDefault,
      street: '789 Updated Highway',
    }
    const changedRes = reconcileCheckoutAddressesOnRefresh({
      selectedAddressId: explicitDefault.id,
      selectedSavedSnapshot: explicitDefault,
      addressTouched: false,
      hasPendingAttempt: false,
      refreshedList: [nonDefault1, updatedServerCopy],
    })
    assert.equal(changedRes.action, 'selected_changed')

    // Flags deletion of selected address
    const missingRes = reconcileCheckoutAddressesOnRefresh({
      selectedAddressId: explicitDefault.id,
      selectedSavedSnapshot: explicitDefault,
      addressTouched: false,
      hasPendingAttempt: false,
      refreshedList: [nonDefault1],
    })
    assert.equal(missingRes.action, 'selected_missing')

    // Tracks form edits against selected saved snapshot accurately
    assert.equal(
      isCheckoutFormEditedFromSaved(explicitDefault, {
        recipientName: explicitDefault.recipientName,
        phoneDigits: toAddressPhoneDigits(explicitDefault.phone),
        province: explicitDefault.province,
        city: explicitDefault.city,
        barangay: explicitDefault.barangay,
        street: explicitDefault.street,
        zipCode: explicitDefault.zipCode,
        landmark: explicitDefault.landmark ?? '',
      }),
      false
    )
  })

  it('freezes saved addresses into new checkout payloads and keeps persisted pending attempts immutable', async () => {
    const validated = validateDeliverySnapshotInput(makeFormValues())
    assert.equal(validated.ok, true)
    if (!validated.ok) return

    const frozen = buildCheckoutDeliveryPayload(validated.address)
    assert.equal(frozen.p_address_id, null)
    assert.deepEqual(frozen.p_delivery_address, validated.address)

    const cartLines = [
      {
        productId: PRODUCT_1,
        variantId: VARIANT_1,
        sellingUnitId: UNIT_PACK,
        unitName: 'case',
        quantity: 2,
      },
    ]
    assert.equal(saveUserCart(USER_A, cartLines), true)

    // Persist a new delivery attempt with frozen snapshot
    const created = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      (requestId): PlaceOrderRpcPayload => ({
        p_request_id: requestId,
        p_items: [
          {
            selling_unit_id: UNIT_PACK,
            quantity: 2,
            expected_unit_price: '150.00',
          },
        ],
        p_fulfillment_method: 'delivery',
        p_payment_method: 'cash_on_delivery',
        p_delivery_address: frozen.p_delivery_address,
        p_notes: null,
        p_address_id: frozen.p_address_id,
      }),
      cartLines
    )

    assert.equal(created.ok, true)
    if (!created.ok) return

    // Even when saved addresses change or disappear on refresh, pendingAttempt is never altered
    const reconcileLocked = reconcileCheckoutAddressesOnRefresh({
      selectedAddressId: ADDR_1,
      selectedSavedSnapshot: parseCustomerAddressRow(makeServerAddressRow(), USER_A),
      addressTouched: false,
      hasPendingAttempt: true,
      refreshedList: [],
    })
    assert.equal(reconcileLocked.action, 'keep')

    const reloaded = loadCheckoutAttempt(USER_A)
    assert.ok(reloaded)
    assert.equal(reloaded.requestId, created.attempt.requestId)
    assert.equal(reloaded.payload.p_address_id, null)
    assert.deepEqual(reloaded.payload.p_delivery_address, validated.address)

    // Older pre-existing attempt with p_address_id must also remain untouched if present
    assert.equal(clearCheckoutAttempt(USER_A, created.attempt.requestId), true)
    const olderAttempt = await createAndPersistCheckoutAttemptLocked(
      USER_A,
      (requestId): PlaceOrderRpcPayload => ({
        p_request_id: requestId,
        p_items: [
          {
            selling_unit_id: UNIT_PACK,
            quantity: 2,
            expected_unit_price: '150.00',
          },
        ],
        p_fulfillment_method: 'delivery',
        p_payment_method: 'cash_on_delivery',
        p_delivery_address: null,
        p_notes: null,
        p_address_id: ADDR_1,
      }),
      cartLines
    )
    assert.equal(olderAttempt.ok, true)
    if (!olderAttempt.ok) return
    const reloadedOlder = loadCheckoutAttempt(USER_A)
    assert.ok(reloadedOlder)
    assert.equal(reloadedOlder.payload.p_address_id, ADDR_1)
    assert.equal(reloadedOlder.payload.p_delivery_address, null)
  })
})
