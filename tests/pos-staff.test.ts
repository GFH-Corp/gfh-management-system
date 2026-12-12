import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import {
  DEFAULT_STAFF_ROUTE,
  getAdminAuthErrorReason,
  parseEmployeeAccessResponse,
  resolveAdminAuthRejection,
  sanitizeAdminDestination,
  sanitizeStaffDestination,
  shouldSignOutOnPassiveSession,
} from '../src/utils/adminAuth.ts'
import {
  POS_ATTEMPT_STORAGE_PREFIX,
  clearPosAttemptLocked,
  getPosAttemptKey,
  loadPersistedPosAttempt,
  markPosAttemptUncertainLocked,
  persistPosAttemptLocked,
} from '../src/utils/posAttemptStorage.ts'
import {
  POS_STAFF_LIMITS,
  classifyPosStaffError,
  computePosCartTotals,
  createFrozenPosSaleSubmission,
  createFrozenStaffActionSubmission,
  createFrozenStaffInviteSubmission,
  formatStaffStatus,
  getAllowedStaffActions,
  parseAdminStaffListResponse,
  parseAdminStaffMutationResponse,
  parsePosCatalogResponse,
  parsePosCompleteSaleResponse,
  parsePosReceipt,
  parsePosSaleByRequestResponse,
  parsePosSalesListResponse,
  validatePosCartAndTender,
  validateStaffActionForm,
  validateStaffInviteForm,
  type AdminStaffRow,
  type PosCartLine,
} from '../src/utils/posStaffModel.ts'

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

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const STAFF_USER_1 = '22222222-2222-4222-8222-222222222222'
const STAFF_USER_2 = '33333333-3333-4333-8333-333333333333'
const STAFF_REC_1 = '44444444-4444-4444-8444-444444444444'
const PROD_1 = '55555555-5555-4555-8555-555555555555'
const VAR_1 = '66666666-6666-4666-8666-666666666666'
const UNIT_PACK = '77777777-7777-4777-8777-777777777777'
const UNIT_CASE = '88888888-8888-4888-8888-888888888888'
const CAT_1 = '99999999-9999-4999-8999-999999999999'
const BRAND_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SALE_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SALE_ITEM_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const PAY_1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const REQ_1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

function makeSampleStaffRow(overrides: Partial<AdminStaffRow> = {}): AdminStaffRow {
  return {
    id: STAFF_REC_1,
    email: 'cashier1@example.test',
    display_name: 'QA Cashier One',
    user_id: STAFF_USER_1,
    status: 'invited',
    row_version: 1,
    created_by: ADMIN_ID,
    created_at: '2026-12-08T07:00:00Z',
    updated_at: '2026-12-08T07:05:00Z',
    activated_at: null,
    access_since: null,
    status_reason: null,
    enrollment_ready: true,
    login_eligible: false,
    sales_count: 0,
    ...overrides,
  }
}

function makeSampleReceiptPayload() {
  return {
    sale: {
      id: SALE_1,
      sale_number: 'POS-2026-0001',
      order_id: null,
      sales_channel: 'walk_in',
      customer_name: 'Walk-in Buyer A',
      processed_by: STAFF_USER_1,
      subtotal: 670,
      delivery_fee: 0,
      total: 670,
      created_at: '2026-12-08T07:30:00Z',
    },
    items: [
      {
        id: SALE_ITEM_1,
        sale_id: SALE_1,
        order_item_id: null,
        variant_id: VAR_1,
        selling_unit_id: UNIT_PACK,
        product_name: 'QA 6.6 Beverage',
        brand_name: 'QA 6.6 Brand',
        variant_name: 'Original 500ml',
        size_label: '500 ml',
        unit_name: 'pack',
        pieces_per_unit: 6,
        quantity: 1,
        unit_price: 150,
        total_pieces: 6,
        line_total: 150,
        created_at: '2026-12-08T07:30:00Z',
      },
      {
        id: PAY_1,
        sale_id: SALE_1,
        order_item_id: null,
        variant_id: VAR_1,
        selling_unit_id: UNIT_CASE,
        product_name: 'QA 6.6 Beverage',
        brand_name: 'QA 6.6 Brand',
        variant_name: 'Original 500ml',
        size_label: '500 ml',
        unit_name: 'case',
        pieces_per_unit: 24,
        quantity: 1,
        unit_price: 520,
        total_pieces: 24,
        line_total: 520,
        created_at: '2026-12-08T07:30:00Z',
      },
    ],
    payment: {
      id: PAY_1,
      order_id: null,
      sale_id: SALE_1,
      sale_channel: 'walk_in',
      payment_method: 'cash',
      amount: 670,
      payment_status: 'confirmed',
      reference_number: 'CASH-POS-0001',
      confirmed_at: '2026-12-08T07:30:00Z',
      created_at: '2026-12-08T07:30:00Z',
    },
    cash_received: 700,
    change_given: 30,
    operator_name: 'Historical Cashier Snapshot',
    timezone: 'Asia/Manila',
  }
}

describe('Phase 6.6 POS & Staff Management', () => {
  beforeEach(() => {
    mockLocalStorage.clear()
    mockSessionStorage.clear()
  })

  it('parses all nine Phase 6.6 RPC responses accurately and rejects malformed payloads', () => {
    const adminAccess = parseEmployeeAccessResponse({
      user_id: ADMIN_ID,
      role: 'admin',
      display_name: 'Lorenil Vito',
      staff_id: null,
      permissions: ['admin_portal', 'pos_sell', 'pos_all_receipts', 'staff_manage'],
    })
    assert.ok(adminAccess)
    assert.equal(adminAccess.role, 'admin')
    assert.equal(adminAccess.staff_id, null)

    const staffAccess = parseEmployeeAccessResponse({
      user_id: STAFF_USER_1,
      role: 'staff',
      display_name: 'QA Cashier One',
      staff_id: STAFF_REC_1,
      permissions: ['pos_sell', 'pos_own_receipts'],
    })
    assert.ok(staffAccess)
    assert.equal(staffAccess.role, 'staff')
    assert.equal(staffAccess.staff_id, STAFF_REC_1)

    // Staff record missing staff_id is rejected strictly
    assert.equal(
      parseEmployeeAccessResponse({
        user_id: STAFF_USER_1,
        role: 'staff',
        display_name: 'Broken Staff',
        staff_id: null,
        permissions: ['pos_sell'],
      }),
      null
    )

    const staffList = parseAdminStaffListResponse({
      total_count: 1,
      limit: 25,
      offset: 0,
      counts: { total: 1, invited: 1, active: 0, suspended: 0, cancelled: 0 },
      staff: [makeSampleStaffRow()],
    })
    assert.ok(staffList)
    assert.equal(staffList.counts.invited, 1)

    const mutated = parseAdminStaffMutationResponse({
      staff: makeSampleStaffRow({ status: 'active', row_version: 2 }),
      replayed: true,
    })
    assert.ok(mutated)
    assert.equal(mutated.replayed, true)
    assert.equal(mutated.staff.status, 'active')

    const catalog = parsePosCatalogResponse({
      today: '2026-12-08',
      timezone: 'Asia/Manila',
      total_count: 2,
      limit: 25,
      offset: 0,
      categories: [{ id: CAT_1, name: 'QA 6.6 Category' }],
      brands: [{ id: BRAND_1, name: 'QA 6.6 Brand' }],
      units: [
        {
          selling_unit_id: UNIT_PACK,
          variant_id: VAR_1,
          unit_name: 'pack',
          pieces_per_unit: 6,
          unit_price: 150,
          is_online_enabled: true,
          sku: 'QA-66-001',
          variant_name: 'Original',
          size_label: '500ml',
          image_path: null,
          product_id: PROD_1,
          product_name: 'QA 6.6 Beverage',
          brand_id: BRAND_1,
          brand_name: 'QA 6.6 Brand',
          category_id: CAT_1,
          category_name: 'QA 6.6 Category',
          available_pieces: 72,
          available_units: 12,
        },
        {
          selling_unit_id: UNIT_CASE,
          variant_id: VAR_1,
          unit_name: 'case',
          pieces_per_unit: 24,
          unit_price: 520,
          is_online_enabled: false,
          sku: 'QA-66-001',
          variant_name: 'Original',
          size_label: '500ml',
          image_path: null,
          product_id: PROD_1,
          product_name: 'QA 6.6 Beverage',
          brand_id: BRAND_1,
          brand_name: 'QA 6.6 Brand',
          category_id: CAT_1,
          category_name: 'QA 6.6 Category',
          available_pieces: 72,
          available_units: 3,
        },
      ],
    })
    assert.ok(catalog)
    assert.deepEqual(catalog.units.map(u => u.unit_name), ['case'])
    assert.equal(catalog.units[0]?.is_online_enabled, false)

    const saleRes = parsePosCompleteSaleResponse({
      receipt: makeSampleReceiptPayload(),
      replayed: false,
    })
    assert.ok(saleRes)
    assert.equal(saleRes.receipt.sale.total, 670)
    assert.equal(saleRes.receipt.change_given, 30)
    assert.equal(saleRes.receipt.operator_name, 'Historical Cashier Snapshot')

    const foundCheck = parsePosSaleByRequestResponse({
      found: true,
      receipt: makeSampleReceiptPayload(),
    })
    assert.ok(foundCheck?.found)
    assert.equal(foundCheck.receipt?.sale.sale_number, 'POS-2026-0001')

    const notFoundCheck = parsePosSaleByRequestResponse({
      found: false,
      receipt: null,
    })
    assert.deepEqual(notFoundCheck, { found: false, receipt: null })

    const detail = parsePosReceipt(makeSampleReceiptPayload())
    assert.ok(detail)
    assert.equal(detail.items.length, 2)
    assert.equal(detail.items[0]?.unit_name, 'pack')

    const salesList = parsePosSalesListResponse({
      timezone: 'Asia/Manila',
      total_count: 1,
      total_sales: 670,
      limit: 25,
      offset: 0,
      sales: [
        {
          id: SALE_1,
          sale_number: 'POS-2026-0001',
          sales_channel: 'walk_in',
          customer_name: null,
          processed_by: STAFF_USER_1,
          subtotal: 670,
          delivery_fee: 0,
          total: 670,
          created_at: '2026-12-08T07:30:00Z',
          operator_name: 'QA Cashier One',
          cash_received: 700,
          change_given: 30,
          payment_reference: 'CASH-POS-0001',
          line_count: 2,
        },
      ],
    })
    assert.ok(salesList)
    assert.equal(salesList.total_sales, 670)

    assert.equal(parsePosCatalogResponse({}), null)
    assert.equal(parseAdminStaffListResponse(null), null)
    assert.equal(parsePosSalesListResponse({ sales: [] }), null)
  })

  it('validates staff enrollment, state transitions, and frozen submissions cleanly', () => {
    assert.equal(
      validateStaffInviteForm({ email: 'bad-email', displayName: 'Cashier' }).ok,
      false
    )
    assert.equal(
      validateStaffInviteForm({
        email: 'a'.repeat(250) + '@test.com',
        displayName: 'Cashier',
      }).ok,
      false
    )
    assert.equal(
      validateStaffInviteForm({
        email: 'cashier@example.test',
        displayName: '   ',
      }).ok,
      false
    )

    const validInvite = validateStaffInviteForm({
      email: ' Cashier.QA@Example.Test ',
      displayName: ' QA Cashier ',
    })
    assert.equal(validInvite.ok, true)
    if (validInvite.ok) {
      const frozenInvite = createFrozenStaffInviteSubmission({
        ownerId: ADMIN_ID,
        data: validInvite.data,
      })
      assert.equal(frozenInvite.payload.p_data.email, 'cashier.qa@example.test')
      assert.equal(frozenInvite.payload.p_data.display_name, 'QA Cashier')
      assert.equal(frozenInvite.payload.p_id, frozenInvite.staffId)
      assert.equal(frozenInvite.payload.p_request_id, frozenInvite.requestId)
    }

    const unreadyRow = makeSampleStaffRow({ enrollment_ready: false })
    assert.deepEqual(getAllowedStaffActions(unreadyRow), ['rename', 'cancel_invite'])
    assert.equal(
      validateStaffActionForm({
        row: unreadyRow,
        action: 'activate',
        reason: 'Activate early',
      }).ok,
      false
    )

    const readyRow = makeSampleStaffRow({ enrollment_ready: true })
    assert.deepEqual(getAllowedStaffActions(readyRow), [
      'rename',
      'activate',
      'cancel_invite',
    ])
    assert.equal(
      validateStaffActionForm({
        row: readyRow,
        action: 'activate',
        reason: '   ',
      }).ok,
      false
    )

    const validActivate = validateStaffActionForm({
      row: readyRow,
      action: 'activate',
      reason: 'Email verified by owner',
    })
    assert.equal(validActivate.ok, true)
    if (validActivate.ok) {
      const sub = createFrozenStaffActionSubmission({
        ownerId: ADMIN_ID,
        row: readyRow,
        action: 'activate',
        data: validActivate.data,
      })
      assert.equal(sub.payload.p_expected_version, 1)
      assert.equal(sub.payload.p_action, 'activate')
      assert.deepEqual(sub.payload.p_data, { reason: 'Email verified by owner' })
    }

    const activeRow = makeSampleStaffRow({ status: 'active', row_version: 2 })
    assert.deepEqual(getAllowedStaffActions(activeRow), ['rename', 'suspend'])

    const suspendedRow = makeSampleStaffRow({ status: 'suspended', row_version: 3 })
    assert.deepEqual(getAllowedStaffActions(suspendedRow), ['rename', 'reactivate'])
    assert.equal(formatStaffStatus('suspended').tone, 'danger')

    const cancelledRow = makeSampleStaffRow({ status: 'cancelled', row_version: 2 })
    assert.deepEqual(getAllowedStaffActions(cancelledRow), ['rename', 'reopen_invite'])
  })

  it('enforces staff & admin route isolation and suspended session rejections', () => {
    assert.equal(shouldSignOutOnPassiveSession('staff'), false)
    assert.equal(shouldSignOutOnPassiveSession('admin'), false)
    assert.equal(shouldSignOutOnPassiveSession('customer'), false)
    assert.equal(shouldSignOutOnPassiveSession('denied'), true)

    assert.equal(sanitizeStaffDestination('/staff'), DEFAULT_STAFF_ROUTE)
    assert.equal(sanitizeStaffDestination('/staff/pos'), '/staff/pos')
    assert.equal(
      sanitizeStaffDestination(`/staff/receipts/${SALE_1.toUpperCase()}`),
      `/staff/receipts/${SALE_1}`
    )
    assert.equal(sanitizeStaffDestination('/staff/login'), DEFAULT_STAFF_ROUTE)
    assert.equal(sanitizeStaffDestination('/staff/register'), DEFAULT_STAFF_ROUTE)
    assert.equal(sanitizeStaffDestination('/admin/dashboard'), DEFAULT_STAFF_ROUTE)
    assert.equal(sanitizeStaffDestination('/admin/staff'), DEFAULT_STAFF_ROUTE)
    assert.equal(sanitizeStaffDestination('https://evil.example/staff/pos'), DEFAULT_STAFF_ROUTE)

    assert.equal(sanitizeAdminDestination('/admin/pos'), '/admin/dashboard')
    assert.equal(
      sanitizeAdminDestination('/admin/pos/receipts'),
      '/admin/pos/receipts'
    )
    assert.equal(sanitizeAdminDestination('/admin/staff'), '/admin/staff')
    assert.equal(
      sanitizeAdminDestination(`/admin/pos/receipts/${SALE_1.toUpperCase()}`),
      `/admin/pos/receipts/${SALE_1}`
    )

    assert.equal(getAdminAuthErrorReason('GFH_STAFF_INACTIVE'), 'staff_inactive')
    assert.equal(getAdminAuthErrorReason('GFH_AUTH_REQUIRED'), 'session_rejected')
    assert.equal(getAdminAuthErrorReason('GFH_POS_ACCESS_DENIED'), 'access_denied')

    assert.equal(
      resolveAdminAuthRejection({
        reason: 'staff_inactive',
        serverUserCheck: 'ok',
        refreshAlreadyAttempted: false,
      }),
      'force_reauth'
    )
  })

  it('computes wholesale POS totals, combined variant stock limits, integer-cent cash change, and frozen sales', () => {
    const smallCase: PosCartLine = {
      selling_unit_id: UNIT_PACK,
      variant_id: VAR_1,
      unit_name: 'case',
      pieces_per_unit: 6,
      unit_price: 150,
      sku: 'QA-66-001',
      variant_name: 'Original',
      size_label: '500 ml',
      image_path: null,
      product_name: 'QA 6.6 Beverage',
      brand_name: 'QA 6.6 Brand',
      available_pieces: 72,
      quantity: 1,
    }
    const caseLine: PosCartLine = {
      selling_unit_id: UNIT_CASE,
      variant_id: VAR_1,
      unit_name: 'case',
      pieces_per_unit: 24,
      unit_price: 520,
      sku: 'QA-66-001',
      variant_name: 'Original',
      size_label: '500 ml',
      image_path: null,
      product_name: 'QA 6.6 Beverage',
      brand_name: 'QA 6.6 Brand',
      available_pieces: 72,
      quantity: 1,
    }

    for (const unit_name of ['pack', 'box'] as const) {
      assert.equal(validatePosCartAndTender({
        items: [{ ...smallCase, unit_name }], customerName: '', cashReceivedRaw: '999',
      }).ok, false)
    }
    const summary = computePosCartTotals([smallCase, caseLine])
    assert.equal(summary.totalPieces, 30)
    assert.equal(summary.subtotalCents, 67000)
    assert.equal(summary.subtotalPesos, 670)
    assert.equal(summary.hasStockConflict, false)

    // Combined demand across case sizes (9*6=54 pcs) + Case (1*24=24 pcs) = 78 pcs > 72 available!
    const combinedExceed = validatePosCartAndTender({
      items: [
        { ...smallCase, quantity: 9 },
        { ...caseLine, quantity: 1 },
      ],
      customerName: '',
      cashReceivedRaw: '2000',
    })
    assert.equal(combinedExceed.ok, false)
    if (!combinedExceed.ok) {
      assert.match(combinedExceed.message, /78 pcs.*72 sellable pcs/i)
    }

    // Insufficient cash rejected cleanly
    const underCash = validatePosCartAndTender({
      items: [smallCase, caseLine],
      customerName: '',
      cashReceivedRaw: '600',
    })
    assert.equal(underCash.ok, false)

    // Bad decimal or negative cash rejected
    assert.equal(
      validatePosCartAndTender({
        items: [smallCase],
        customerName: '',
        cashReceivedRaw: '150.123',
      }).ok,
      false
    )

    // Valid sale: one case of each size = ₱670, cash ₱700 -> change ₱30, null customer_name
    const validSale = validatePosCartAndTender({
      items: [smallCase, caseLine],
      customerName: '   ',
      cashReceivedRaw: '700',
    })
    assert.equal(validSale.ok, true)
    if (validSale.ok) {
      assert.equal(validSale.customerName, null)
      assert.equal(validSale.totalPesos, 670)
      assert.equal(validSale.changeGivenPesos, 30)

      const frozen = createFrozenPosSaleSubmission({
        ownerId: ADMIN_ID,
        customerName: validSale.customerName,
        cashReceivedPesos: validSale.cashReceivedPesos,
        items: [smallCase, caseLine],
      })
      assert.equal(frozen.payload.p_data.customer_name, null)
      assert.equal(frozen.payload.p_data.cash_received, 700)
      assert.deepEqual(frozen.payload.p_data.items, [
        { selling_unit_id: UNIT_PACK, quantity: 1, expected_unit_price: 150 },
        { selling_unit_id: UNIT_CASE, quantity: 1, expected_unit_price: 520 },
      ])
    }

    // Enforce max 50 distinct selling units
    const fiftyOne: PosCartLine[] = Array.from(
      { length: POS_STAFF_LIMITS.maxItemsPerSale + 1 },
      (_, idx) => ({
        ...smallCase,
        selling_unit_id: `77777777-7777-4777-8777-${String(idx).padStart(12, '0')}`,
      })
    )
    assert.equal(
      validatePosCartAndTender({
        items: fiftyOne,
        customerName: '',
        cashReceivedRaw: '99999',
      }).ok,
      false
    )
  })

  it('classifies all 26 Phase 6.6 & procurement/inventory error codes without SQL leakage', () => {
    const codes = [
      'GFH_POS_ACCESS_DENIED',
      'GFH_STAFF_INACTIVE',
      'GFH_INVALID_STAFF_EMAIL',
      'GFH_STAFF_EMAIL_ALREADY_REGISTERED',
      'GFH_STAFF_DUPLICATE',
      'GFH_STAFF_NOT_FOUND',
      'GFH_STAFF_ENROLLMENT_NOT_READY',
      'GFH_INVALID_STAFF_TRANSITION',
      'GFH_INVALID_POS_ITEMS',
      'GFH_INSUFFICIENT_CASH',
      'GFH_POS_SALE_NOT_FOUND',
      'GFH_AUTH_REQUIRED',
      'GFH_ADMIN_REQUIRED',
      'GFH_ADMIN_REQUEST_CONFLICT',
      'GFH_ADMIN_VERSION_CHANGED',
      'GFH_INVALID_ADMIN_DATA',
      'GFH_INVALID_ADMIN_REQUEST',
      'GFH_INVALID_ADMIN_FILTER',
      'GFH_DUPLICATE_SELLING_UNIT',
      'GFH_ITEM_UNAVAILABLE',
      'GFH_PRICE_CHANGED',
      'GFH_STOCK_LIMIT',
      'GFH_INSUFFICIENT_STOCK',
      'GFH_INVENTORY_CONFLICT',
      'GFH_INVENTORY_INCONSISTENT',
      'GFH_ORDER_AMOUNT_TOO_LARGE',
    ] as const

    for (const code of codes) {
      const classified = classifyPosStaffError({
        message: `${code}: internal sql select * from gfh_staff_members`,
      })
      assert.equal(classified.code, code)
      assert.equal(classified.userMessage.includes('gfh_staff_members'), false)
      assert.equal(classified.userMessage.includes('select *'), false)
    }

    assert.equal(
      classifyPosStaffError({ message: 'GFH_PRICE_CHANGED' }).shouldRefresh,
      true
    )
    assert.equal(
      classifyPosStaffError({ message: 'GFH_STAFF_INACTIVE' }).requiresAuthRecheck,
      true
    )
    assert.equal(
      classifyPosStaffError({ status: 401, code: 'PGRST301', message: 'JWT expired' }).code,
      'GFH_AUTH_REQUIRED'
    )
    assert.equal(
      classifyPosStaffError(new TypeError('Failed to fetch')).isUncertain,
      true
    )
  })

  it('persists uncertain POS attempts with identical UUID and isolates storage across account switches', async () => {
    const key1 = getPosAttemptKey(STAFF_USER_1)
    assert.equal(key1, `${POS_ATTEMPT_STORAGE_PREFIX}${STAFF_USER_1}`)

    const saved = await persistPosAttemptLocked({
      version: 1,
      ownerId: STAFF_USER_1,
      requestId: REQ_1,
      state: 'submitting',
      payload: {
        p_request_id: REQ_1,
        p_data: {
          customer_name: null,
          cash_received: 150,
          items: [
            { selling_unit_id: UNIT_PACK, quantity: 1, expected_unit_price: 150 },
          ],
        },
      },
      createdAt: '2026-12-08T07:35:00Z',
      updatedAt: '2026-12-08T07:35:00Z',
    })
    assert.equal(saved.ok, true)

    // Attempting to persist a second attempt while pending returns the original request UUID
    const second = await persistPosAttemptLocked({
      version: 1,
      ownerId: STAFF_USER_1,
      requestId: SALE_1,
      state: 'submitting',
      payload: {
        p_request_id: SALE_1,
        p_data: {
          customer_name: null,
          cash_received: 520,
          items: [
            { selling_unit_id: UNIT_CASE, quantity: 1, expected_unit_price: 520 },
          ],
        },
      },
      createdAt: '2026-12-08T07:35:05Z',
      updatedAt: '2026-12-08T07:35:05Z',
    })
    assert.equal(second.ok, true)
    if (second.ok) {
      assert.equal(second.attempt.requestId, REQ_1)
    }

    await markPosAttemptUncertainLocked(STAFF_USER_1, REQ_1)
    const loaded1 = loadPersistedPosAttempt(STAFF_USER_1)
    assert.equal(loaded1?.state, 'uncertain')
    assert.equal(loaded1?.requestId, REQ_1)

    // Different staff/admin account sees zero cross-account contamination
    assert.equal(loadPersistedPosAttempt(STAFF_USER_2), null)
    assert.equal(loadPersistedPosAttempt(null), null)

    // Clearing with mismatched request ID must NOT delete active uncertain attempt
    await clearPosAttemptLocked(STAFF_USER_1, SALE_1)
    assert.equal(loadPersistedPosAttempt(STAFF_USER_1)?.requestId, REQ_1)

    await clearPosAttemptLocked(STAFF_USER_1, REQ_1)
    assert.equal(loadPersistedPosAttempt(STAFF_USER_1), null)
  })

  it('enforces Admin vs Cashier POS separation across routes, sidebar, shortcuts, and staff portal', () => {
    const root = process.cwd()
    const sidebarSrc = readFileSync(
      resolve(root, 'src/admin/components/AdminSidebar.tsx'),
      'utf8'
    )
    const headerSrc = readFileSync(
      resolve(root, 'src/admin/components/AdminHeader.tsx'),
      'utf8'
    )
    const appSrc = readFileSync(resolve(root, 'src/App.tsx'), 'utf8')
    const adminReceiptsSrc = readFileSync(
      resolve(root, 'src/admin/AdminPosReceipts.tsx'),
      'utf8'
    )
    const adminReceiptDetailSrc = readFileSync(
      resolve(root, 'src/admin/AdminPosReceiptDetail.tsx'),
      'utf8'
    )
    const staffLoginSrc = readFileSync(
      resolve(root, 'src/auth/StaffLogin.tsx'),
      'utf8'
    )
    const staffReceiptsSrc = readFileSync(
      resolve(root, 'src/staff/StaffReceipts.tsx'),
      'utf8'
    )

    // Admin sidebar removes POS Cashier and renames POS Receipts -> POS Transactions
    assert.ok(!sidebarSrc.includes("to: '/admin/pos'"))
    assert.ok(!sidebarSrc.includes('POS Cashier'))
    assert.ok(sidebarSrc.includes("to: '/admin/pos/receipts'"))
    assert.ok(sidebarSrc.includes("label: 'POS Transactions'"))

    // Admin header title & breadcrumbs reflect POS Transactions without /admin/pos
    assert.ok(!headerSrc.includes("'/admin/pos':"))
    assert.ok(headerSrc.includes("'/admin/pos/receipts': 'POS Transactions'"))

    // App redirects /admin/pos to /admin/pos/receipts and retains /staff/pos
    assert.ok(!appSrc.includes('AdminPos.tsx'))
    assert.ok(appSrc.includes('to="/admin/pos/receipts" replace'))
    assert.ok(appSrc.includes('path="pos/receipts"'))
    assert.ok(appSrc.includes('path="pos/receipts/:saleId"'))
    assert.ok(appSrc.includes('StaffPos'))

    // Admin POS transaction views have no cashier shortcut; Staff portal keeps /staff/pos
    assert.ok(!adminReceiptsSrc.includes('posRoute'))
    assert.ok(!adminReceiptDetailSrc.includes('posRoute'))
    assert.ok(!staffLoginSrc.includes('/admin/pos'))
    assert.ok(staffReceiptsSrc.includes('posRoute="/staff/pos"'))
  })
})
