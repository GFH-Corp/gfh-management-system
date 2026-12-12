import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  DEFAULT_ADMIN_ROUTE,
  buildAdminDisplayName,
  classifyRoleLookupError,
  evaluateAccountRoles,
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
  resolveAdminAuthRejection,
  sanitizeAdminDestination,
  shouldSignOutOnPassiveSession,
} from '../src/utils/adminAuth.ts'
import { classifyAdminCatalogInventoryError } from '../src/utils/adminCatalogModel.ts'
import {
  ADMIN_SIDEBAR_STORAGE_KEY,
  ADMIN_THEME_STORAGE_KEY,
  loadAdminSidebarCollapsed,
  loadAdminTheme,
  saveAdminSidebarCollapsed,
  saveAdminTheme,
} from '../src/utils/adminPreferences.ts'
import {
  computeMetricComparison,
  getManilaToday,
  resolveComparisonPeriod,
  resolveReportingPeriod,
  startOfManilaWeek,
  validateAnalyticsDateRange,
} from '../src/utils/businessDates.ts'
import {
  ADMIN_ORDER_WORKFLOW_ACTIONS,
  GROSS_PROFIT_UNAVAILABLE_TEXT,
  buildAdminSearchOrdersParams,
  classifyAdminError,
  computeChannelBreakdown,
  formatAdminPaymentState,
  formatNullablePhpCurrency,
  parseAdminDashboardResponse,
  parseAdminOrderDetailResponse,
  parseAdminSalesAnalyticsResponse,
  parseAdminSearchOrdersResponse,
} from '../src/utils/adminModel.ts'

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

const ADMIN_A = '11111111-1111-4111-8111-111111111111'
const ADMIN_B = '22222222-2222-4222-8222-222222222222'
const ORDER_1 = '33333333-3333-4333-8333-333333333333'
const ORDER_ITEM_1 = '44444444-4444-4444-8444-444444444444'
const VARIANT_1 = '55555555-5555-4555-8555-555555555555'
const UNIT_CASE = '66666666-6666-4666-8666-666666666666'
const CUST_1 = '77777777-7777-4777-8777-777777777777'
const HIST_1 = '88888888-8888-4888-8888-888888888888'

describe('Phase 6.1 Administrator Portal Core Logic', () => {
  beforeEach(() => {
    mockLocalStorage.clear()
    mockSessionStorage.clear()
  })

  it('enforces authoritative database role evaluation and customer/admin session separation', () => {
    assert.equal(evaluateAccountRoles([{ role: 'admin' }]), 'admin')
    assert.equal(evaluateAccountRoles([{ role: 'customer' }]), 'customer')
    assert.equal(evaluateAccountRoles([{ role: 'staff' }]), 'staff')
    assert.equal(evaluateAccountRoles([]), 'denied')
    assert.equal(
      evaluateAccountRoles([{ role: 'admin' }, { role: 'customer' }]),
      'denied'
    )
    assert.equal(evaluateAccountRoles([{ role: '' }]), 'denied')
    assert.equal(evaluateAccountRoles(null), 'error')

    // Neither valid portal role triggers passive cross-portal signOut
    assert.equal(shouldSignOutOnPassiveSession('admin'), false)
    assert.equal(shouldSignOutOnPassiveSession('customer'), false)
    assert.equal(shouldSignOutOnPassiveSession('staff'), false)
    assert.equal(shouldSignOutOnPassiveSession('denied'), true)

    assert.equal(
      buildAdminDisplayName('Elena', 'Reyes', 'elena@gfh.test'),
      'Elena Reyes'
    )
    assert.equal(
      buildAdminDisplayName('', '', 'admin@gfh.test'),
      'admin@gfh.test'
    )
  })

  it('sanitizes protected administrator routes and guards stale account-switch responses', () => {
    assert.equal(sanitizeAdminDestination('/admin'), DEFAULT_ADMIN_ROUTE)
    assert.equal(
      sanitizeAdminDestination('/admin/orders?status=pending_confirmation'),
      '/admin/orders?status=pending_confirmation'
    )
    assert.equal(
      sanitizeAdminDestination(`/admin/orders/${ORDER_1.toUpperCase()}`),
      `/admin/orders/${ORDER_1}`
    )

    // Blocks login loop, customer routes, external URLs, and control chars
    assert.equal(sanitizeAdminDestination('/admin/login'), DEFAULT_ADMIN_ROUTE)
    assert.equal(sanitizeAdminDestination('/checkout'), DEFAULT_ADMIN_ROUTE)
    assert.equal(
      sanitizeAdminDestination('https://evil.example/admin/dashboard'),
      DEFAULT_ADMIN_ROUTE
    )
    assert.equal(
      sanitizeAdminDestination('//evil.example'),
      DEFAULT_ADMIN_ROUTE
    )
    assert.equal(
      sanitizeAdminDestination('/admin/orders\n/evil'),
      DEFAULT_ADMIN_ROUTE
    )

    assert.equal(isCurrentAdminRequest(ADMIN_A, ADMIN_A, 4, 4), true)
    assert.equal(isCurrentAdminRequest(ADMIN_A, ADMIN_A, 5, 4), false)
    assert.equal(isCurrentAdminRequest(ADMIN_B, ADMIN_A, 4, 4), false)
    assert.equal(isCurrentAdminRequest(null, ADMIN_A, 4, 4), false)
  })

  it('parses admin_dashboard responses accurately and preserves null order totals', () => {
    const parsed = parseAdminDashboardResponse({
      timezone: 'Asia/Manila',
      as_of: '2026-12-07T14:30:00Z',
      today: '2026-12-07',
      month_start: '2026-12-01',
      orders: {
        pending: 3,
        awaiting_fulfillment: 5,
        completed: 42,
        cancelled: 2,
      },
      sales: {
        today_merchandise: 4500,
        month_merchandise: 125000,
        today_delivery_fees: 200,
        month_delivery_fees: 3800,
        today_confirmed_payments: 3200,
        month_confirmed_payments: 118500,
      },
      customers: 84,
      stock: {
        on_hand: 1200,
        reserved: 96,
        available_unexpired: 1080,
        expired_on_hand: 24,
        expiring_batches_30d: 2,
        low_stock_variants: 4,
        out_of_stock_variants: 1,
        low_stock_rule: '1 to 5 of the smallest active wholesale selling units',
      },
      sales_7_days: [
        { date: '2026-12-06', online: 3100, walk_in: 1900 },
        { date: '2026-12-07', online: 2900, walk_in: 1600 },
      ],
      stock_alerts: [
        {
          variant_id: VARIANT_1,
          product_name: 'Sparkling Soda',
          variant_name: 'Lemon',
          size_label: '330ml',
          smallest_unit_pieces: 12,
          available_pieces: 24,
          alert: 'low_stock',
        },
      ],
      recent_orders: [
        {
          id: ORDER_1,
          order_number: 'ORD-2026-0091',
          fulfillment_method: 'delivery',
          status: 'pending_confirmation',
          subtotal: 3600,
          total: null,
          created_at: '2026-12-07T14:00:00Z',
        },
      ],
    })

    assert.ok(parsed)
    assert.equal(parsed.orders.pending, 3)
    assert.equal(parsed.customers, 84)
    assert.equal(parsed.stock.expiring_batches_30d, 2)
    assert.equal(parsed.recent_orders[0].total, null)
    assert.equal(
      formatNullablePhpCurrency(parsed.recent_orders[0].total, 'To be confirmed'),
      'To be confirmed'
    )

    assert.equal(parseAdminDashboardResponse({ orders: {} }), null)
  })

  it('computes Manila calendar presets, Monday weeks, month clamping, and range limits', () => {
    // UTC 2026-12-07T17:30:00Z is already 2026-12-08 01:30 in Asia/Manila
    assert.equal(
      getManilaToday(new Date('2026-12-07T17:30:00Z')),
      '2026-12-08'
    )

    // 2026-12-07 is a Monday
    assert.equal(startOfManilaWeek('2026-12-09'), '2026-12-07')
    assert.equal(startOfManilaWeek('2026-12-13'), '2026-12-07') // Sunday belongs to same week

    const lastWeek = resolveReportingPeriod('last_week', '2026-12-09')
    assert.equal(lastWeek.start, '2026-11-30')
    assert.equal(lastWeek.end, '2026-12-06')

    const lastMonth = resolveReportingPeriod('last_month', '2026-03-15')
    assert.equal(lastMonth.start, '2026-02-01')
    assert.equal(lastMonth.end, '2026-02-28')

    // Equivalent elapsed days in March 31 -> February 28 (non-leap year 2026)
    const compMar31 = resolveComparisonPeriod(
      'this_month',
      '2026-03-01',
      '2026-03-31'
    )
    assert.equal(compMar31.start, '2026-02-01')
    assert.equal(compMar31.end, '2026-02-28')
    assert.equal(compMar31.isEquivalentElapsed, true)

    // Custom 5-day range -> immediately preceding 5 days
    const compCustom = resolveComparisonPeriod(
      'custom',
      '2026-12-03',
      '2026-12-07'
    )
    assert.equal(compCustom.start, '2026-11-28')
    assert.equal(compCustom.end, '2026-12-02')

    // Range validation (future dates and > 3660 calendar days rejected)
    assert.equal(
      validateAnalyticsDateRange('2026-12-01', '2026-12-08', '2026-12-07').ok,
      false
    )
    assert.equal(
      validateAnalyticsDateRange('2010-01-01', '2026-12-07', '2026-12-07').ok,
      false
    )
    assert.equal(
      validateAnalyticsDateRange('2026-12-01', '2026-12-07', '2026-12-07').ok,
      true
    )
  })

  it('handles zero previous-period baselines, null gross profit, channel breakdown, and empty charts cleanly', () => {
    const zeroPrev = computeMetricComparison(5000, 0)
    assert.equal(zeroPrev.percentChange, null)
    assert.equal(zeroPrev.direction, 'new')
    assert.match(zeroPrev.summaryText, /0/)

    const bothZero = computeMetricComparison(0, 0)
    assert.equal(bothZero.percentChange, null)
    assert.equal(bothZero.direction, 'flat')

    const positiveCompare = computeMetricComparison(150, 100)
    assert.equal(positiveCompare.percentChange, 50)
    assert.equal(positiveCompare.direction, 'up')

    const parsedAnalytics = parseAdminSalesAnalyticsResponse({
      start: '2026-12-01',
      end: '2026-12-07',
      channel: 'online',
      timezone: 'Asia/Manila',
      as_of: '2026-12-07T14:30:00Z',
      granularity: 'day',
      merchandise_sales: 0,
      delivery_fees: 0,
      completed_transactions: 0,
      confirmed_payments: 0,
      gross_profit: null,
      gross_profit_available: false,
      online_sales: 0,
      walk_in_sales: 0,
      series: [],
      top_by_revenue: [],
      top_by_pieces: [],
    })

    assert.ok(parsedAnalytics)
    assert.equal(parsedAnalytics.channel, 'online')
    assert.equal(parsedAnalytics.gross_profit, null)
    assert.equal(parsedAnalytics.gross_profit_available, false)
    assert.match(GROSS_PROFIT_UNAVAILABLE_TEXT, /product cost tracking/i)
    assert.equal(parsedAnalytics.series.length, 0)

    const emptyChannels = computeChannelBreakdown(0, 0)
    assert.equal(emptyChannels.hasSales, false)
    assert.equal(emptyChannels.onlinePct, null)

    const activeChannels = computeChannelBreakdown(7500, 2500)
    assert.equal(activeChannels.onlinePct, 75)
    assert.equal(activeChannels.walkInPct, 25)
  })

  it('validates order search parameters, payment states, null totals, order details, and disabled workflow actions', () => {
    const rpcParams = buildAdminSearchOrdersParams({
      search: '  ORD-2026  ',
      status: 'pending_confirmation',
      fulfillment: 'delivery',
      start: '2026-12-01',
      end: '2026-12-07',
      payment: 'review_required',
      limit: 250, // exceeds 100 -> must clamp to 100
      offset: -5, // must clamp to 0
    })

    assert.deepEqual(rpcParams, {
      p_search: 'ORD-2026',
      p_status: 'pending_confirmation',
      p_fulfillment: 'delivery',
      p_start: '2026-12-01',
      p_end: '2026-12-07',
      p_payment: 'review_required',
      p_limit: 100,
      p_offset: 0,
    })

    assert.deepEqual(buildAdminSearchOrdersParams({ search: '   ' }), {
      p_search: null,
      p_status: null,
      p_fulfillment: null,
      p_start: null,
      p_end: null,
      p_payment: null,
      p_limit: 25,
      p_offset: 0,
    })

    const searchRes = parseAdminSearchOrdersResponse({
      total_count: 1,
      limit: 25,
      offset: 0,
      orders: [
        {
          id: ORDER_1,
          order_number: 'ORD-2026-0091',
          customer_name: 'Maria Santos',
          fulfillment_method: 'delivery',
          payment_method: 'cash_on_delivery',
          status: 'delivered',
          subtotal: 3600,
          delivery_fee: null,
          total: null,
          created_at: '2026-12-07T10:00:00Z',
          updated_at: '2026-12-07T11:00:00Z',
          confirmed_payment_amount: 0,
          payment_state: 'review_required',
          line_count: 1,
        },
      ],
    })
    assert.ok(searchRes)
    assert.equal(searchRes.orders[0].delivery_fee, null)
    assert.equal(searchRes.orders[0].total, null)
    assert.equal(formatAdminPaymentState('unpaid'), 'Unpaid')
    assert.equal(formatAdminPaymentState('partial'), 'Partial')
    assert.equal(formatAdminPaymentState('paid'), 'Paid')
    assert.equal(formatAdminPaymentState('refunded'), 'Refunded')
    assert.equal(formatAdminPaymentState('review_required'), 'Review required')

    const detail = parseAdminOrderDetailResponse({
      order: {
        id: ORDER_1,
        order_number: 'ORD-2026-0091',
        customer_id: CUST_1,
        customer_name: 'Maria Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
        fulfillment_method: 'delivery',
        payment_method: 'cash_on_delivery',
        status: 'pending_confirmation',
        subtotal: 3600,
        delivery_fee: null,
        total: null,
        delivery_address: null,
        delivery_address_snapshot: {
          recipient_name: 'Maria Santos',
          phone: '+639171234567',
          province: 'Batangas',
          city: 'Lipa City',
          barangay: 'Sabang',
          street: '45 JP Laurel Hwy',
          zip_code: '4217',
          landmark: 'Near Plaza',
        },
        notes: 'Deliver before 4pm',
        created_at: '2026-12-07T10:00:00Z',
        updated_at: '2026-12-07T10:00:00Z',
      },
      items: [
        {
          id: ORDER_ITEM_1,
          order_id: ORDER_1,
          variant_id: VARIANT_1,
          selling_unit_id: UNIT_CASE,
          product_name: 'Sparkling Soda',
          brand_name: 'GFH',
          variant_name: 'Lemon',
          size_label: '330ml',
          unit_name: 'Case',
          pieces_per_unit: 24,
          quantity: 2,
          unit_price: 1800,
          total_pieces: 48,
          line_total: 3600,
          created_at: '2026-12-07T10:00:00Z',
        },
      ],
      status_history: [
        {
          id: HIST_1,
          order_id: ORDER_1,
          status: 'pending_confirmation',
          notes: null,
          created_at: '2026-12-07T10:00:00Z',
        },
      ],
      payments: [],
      sale: null,
      allocations: [
        {
          order_item_id: ORDER_ITEM_1,
          batch_number: 'BATCH-2026-11A',
          expiration_date: '2027-05-01',
          quantity_pieces: 48,
          allocation_status: 'reserved',
        },
      ],
    })

    assert.ok(detail)
    assert.equal(detail.order.total, null)
    assert.equal(detail.payments.length, 0)
    assert.equal(detail.sale, null)
    assert.equal(detail.allocations[0].batch_number, 'BATCH-2026-11A')

    assert.equal(ADMIN_ORDER_WORKFLOW_ACTIONS.length, 8)
    assert.equal(
      ADMIN_ORDER_WORKFLOW_ACTIONS.every((a) => a.enabled === false),
      true
    )

    assert.equal(
      classifyAdminError({ message: 'GFH_ADMIN_REQUIRED: secret sql detail' })
        .requiresAuthRecheck,
      true
    )
    assert.equal(
      classifyAdminError({
        message: 'GFH_ADMIN_REQUIRED: select * from user_roles',
      }).userMessage.includes('user_roles'),
      false
    )
  })

  it('persists only non-sensitive light/dark theme and sidebar state in localStorage', () => {
    assert.equal(loadAdminTheme(), 'light')
    assert.equal(saveAdminTheme('dark'), true)
    assert.equal(loadAdminTheme(), 'dark')

    assert.equal(loadAdminSidebarCollapsed(), false)
    assert.equal(saveAdminSidebarCollapsed(true), true)
    assert.equal(loadAdminSidebarCollapsed(), true)

    const keys: string[] = []
    for (let i = 0; i < mockLocalStorage.length; i += 1) {
      const k = mockLocalStorage.key(i)
      if (k) keys.push(k)
    }
    assert.deepEqual(keys.sort(), [
      ADMIN_SIDEBAR_STORAGE_KEY,
      ADMIN_THEME_STORAGE_KEY,
    ])
  })

  it('distinguishes invalidated sessions from transient network failures and prevents retry loops', () => {
    // 1. Server-rejected / invalid auth errors classify as auth_invalid
    assert.equal(
      classifyRoleLookupError({ status: 403, message: 'GFH_AUTH_REQUIRED' }),
      'auth_invalid'
    )
    assert.equal(
      classifyRoleLookupError({ status: 401, message: 'Invalid JWT' }),
      'auth_invalid'
    )
    assert.equal(
      classifyRoleLookupError({
        status: 403,
        message: 'Session from session_id claim in JWT does not exist',
      }),
      'auth_invalid'
    )
    assert.equal(
      classifyRoleLookupError({ code: 'PGRST301', message: 'JWT expired' }),
      'auth_invalid'
    )

    // 2. Temporary network / gateway outages classify strictly as transient
    assert.equal(
      classifyRoleLookupError({ status: 503, message: 'Service Unavailable' }),
      'transient'
    )
    assert.equal(
      classifyRoleLookupError(new TypeError('Failed to fetch')),
      'transient'
    )
    assert.equal(
      classifyRoleLookupError({ status: 504, message: 'Gateway Timeout' }),
      'transient'
    )

    // 3. Rejection state machine enforces single-refresh and never loops or preserves server-rejected sessions
    assert.equal(
      resolveAdminAuthRejection({
        reason: 'session_rejected',
        serverUserCheck: 'auth_invalid',
        refreshAlreadyAttempted: false,
      }),
      'force_reauth'
    )
    assert.equal(
      resolveAdminAuthRejection({
        reason: 'session_rejected',
        serverUserCheck: 'ok',
        refreshAlreadyAttempted: false,
      }),
      'refresh_once'
    )
    assert.equal(
      resolveAdminAuthRejection({
        reason: 'session_rejected',
        serverUserCheck: 'ok',
        refreshAlreadyAttempted: true,
      }),
      'force_reauth'
    )
    assert.equal(
      resolveAdminAuthRejection({
        reason: 'session_rejected',
        serverUserCheck: 'transient',
        refreshAlreadyAttempted: false,
      }),
      'force_reauth'
    )
    assert.equal(
      resolveAdminAuthRejection({
        reason: 'access_denied',
        serverUserCheck: 'ok',
        refreshAlreadyAttempted: false,
      }),
      'force_reauth'
    )
    // Passive check (window focus/visibility) preserves verified session during transient outage
    assert.equal(
      resolveAdminAuthRejection({
        serverUserCheck: 'transient',
        refreshAlreadyAttempted: false,
      }),
      'preserve_session'
    )

    // 4. Reason helper & catalog/purchasing error classification consistency
    assert.equal(getAdminAuthErrorReason('GFH_AUTH_REQUIRED'), 'session_rejected')
    assert.equal(getAdminAuthErrorReason('GFH_ADMIN_REQUIRED'), 'access_denied')
    assert.equal(
      getAdminAuthErrorReason('GFH_WORKFLOW_ACCESS_DENIED'),
      'access_denied'
    )

    const pgrst301 = classifyAdminCatalogInventoryError({
      status: 401,
      code: 'PGRST301',
      message: 'JWT expired',
    })
    assert.equal(pgrst301.code, 'GFH_AUTH_REQUIRED')
    assert.equal(pgrst301.requiresAuthRecheck, true)

    const rlsStorage = classifyAdminCatalogInventoryError({
      status: 403,
      message: 'new row violates row-level security policy',
    })
    assert.equal(rlsStorage.code, 'STORAGE_UPLOAD_DENIED')
    assert.equal(rlsStorage.requiresAuthRecheck, undefined)
  })
})
