import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  evaluateAccountRoles,
  isCurrentAdminRequest,
} from '../src/utils/adminAuth.ts'
import {
  formatAllocationStatus,
  formatOrderTotalForStatus,
  parseAdminOrderDetailResponse,
} from '../src/utils/adminModel.ts'
import { isSafeWorkflowContext } from '../src/utils/orderWorkflowModel.ts'
import type { OrderWorkflowState } from '../src/utils/orderWorkflowModel.ts'
import { formatPaymentMethod } from '../src/utils/orderModel.ts'
import {
  areWorkflowAndFulfillmentConsistent,
  classifyFulfillmentError,
  createFrozenFulfillmentSubmission,
  deriveOrderDisplayStatus,
  derivePaymentSummaryDisplay,
  evaluateCashTendered,
  formatDeliveryStateLabel,
  getAdminCombinedActionPlan,
  hasAllowedFulfillmentAction,
  parseAdminFulfillmentOverview,
  parseAdvanceOrderFulfillmentResponse,
  parseOrderFulfillmentState,
  selectOrdersForFulfillmentPreview,
  validateFulfillmentReason,
} from '../src/utils/orderFulfillmentModel.ts'
import type {
  AdvanceOrderFulfillmentParams,
  AdvanceOrderFulfillmentResponse,
  OrderFulfillmentState,
} from '../src/utils/orderFulfillmentModel.ts'

const ORDER_1 = '33333333-3333-4333-8333-333333333331'
const ORDER_2 = '33333333-3333-4333-8333-333333333332'
const ORDER_3 = '33333333-3333-4333-8333-333333333333'
const CUST_1 = '22222222-2222-4222-8222-222222222221'
const CUST_2 = '22222222-2222-4222-8222-222222222222'
const ADMIN_1 = '11111111-1111-4111-8111-111111111111'
const ADMIN_2 = '11111111-1111-4111-8111-111111111112'
const REQ_1 = '55555555-5555-4555-8555-555555555551'
const EVT_1 = '66666666-6666-4666-8666-666666666661'
const SALE_1 = '77777777-7777-4777-8777-777777777771'
const PAY_1 = '88888888-8888-4888-8888-888888888881'
const ITEM_1 = '99999999-9999-4999-8999-999999999991'
const HIST_1 = 'eeeeeee1-eeee-4eee-8eee-eeeeeeeeeee1'
const VARIANT_1 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
const UNIT_CASE = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'

function makeWorkflow(
  overrides: Partial<OrderWorkflowState> = {}
): OrderWorkflowState {
  return {
    order_id: ORDER_1,
    version: 3,
    status: 'preparing',
    fulfillment_method: 'delivery',
    subtotal: 3600,
    delivery_fee: 150,
    total: 3750,
    updated_at: '2026-12-08T00:15:00Z',
    quote: {
      id: '44444444-4444-4444-8444-444444444441',
      fee: 150,
      quoted_total: 3750,
      quoted_at: '2026-12-08T00:05:00Z',
      expires_at: '2026-12-10T00:05:00Z',
      state: 'accepted',
    },
    cancellation_reason: null,
    reservation_expired: false,
    payment_review_required: false,
    allowed_actions: ['cancel'],
    ...overrides,
  }
}

function makeFulfillment(
  overrides: Partial<OrderFulfillmentState> = {}
): OrderFulfillmentState {
  return {
    order_id: ORDER_1,
    version: 3,
    status: 'preparing',
    fulfillment_method: 'delivery',
    payment_method: 'cash_on_delivery',
    subtotal: 3600,
    delivery_fee: 150,
    total: 3750,
    updated_at: '2026-12-08T00:15:00Z',
    delivery_state: 'not_dispatched',
    dispatched_at: null,
    returned_at: null,
    last_delivery_failure: null,
    in_transit_pieces: 0,
    transit_expired: false,
    reservation_expired: false,
    inventory_review_required: false,
    payment_review_required: false,
    sale: null,
    payments: [],
    allowed_actions: ['dispatch_delivery'],
    ...overrides,
  }
}

describe('Phase 6.3 Cash Payments, Order Fulfillment & In-Transit Inventory', () => {
  it('parses get_order_fulfillment, advance_order_fulfillment, admin_fulfillment_overview, and get_order_detail cleanly', () => {
    const rawFulfillment = makeFulfillment({
      version: 5,
      status: 'completed',
      delivery_state: 'delivered',
      dispatched_at: '2026-12-08T01:00:00Z',
      sale: {
        id: SALE_1,
        sale_number: 'SALE-2026-0042',
        subtotal: 3600,
        delivery_fee: 150,
        total: 3750,
        sales_channel: 'online',
        created_at: '2026-12-08T02:00:00Z',
      },
      payments: [
        {
          id: PAY_1,
          payment_method: 'cash_on_delivery',
          amount: 3750,
          payment_status: 'confirmed',
          reference_number: 'CASH-COD-0042',
          confirmed_at: '2026-12-08T02:00:00Z',
          created_at: '2026-12-08T02:00:00Z',
        },
      ],
      allowed_actions: [],
    })

    const parsedState = parseOrderFulfillmentState(rawFulfillment)
    assert.ok(parsedState)
    assert.equal(parsedState.version, 5)
    assert.equal(parsedState.sale?.sale_number, 'SALE-2026-0042')
    assert.equal(parsedState.payments[0]?.payment_status, 'confirmed')

    const parsedAdvance = parseAdvanceOrderFulfillmentResponse({
      replayed: false,
      event_id: EVT_1,
      applied_version: 5,
      action: 'complete_delivery',
      fulfillment: rawFulfillment,
    })
    assert.ok(parsedAdvance)
    assert.equal(parsedAdvance.applied_version, 5)
    assert.equal(parsedAdvance.fulfillment.delivery_state, 'delivered')

    const overview = parseAdminFulfillmentOverview({
      as_of: '2026-12-08T01:00:00Z',
      timezone: 'Asia/Manila',
      in_transit_pieces: 48,
      expired_in_transit_pieces: 24,
      out_for_delivery_orders: 2,
      failed_delivery_orders: 1,
    })
    assert.ok(overview)
    assert.equal(overview.in_transit_pieces, 48)
    assert.equal(overview.expired_in_transit_pieces, 24)
    assert.equal(overview.out_for_delivery_orders, 2)
    assert.equal(overview.failed_delivery_orders, 1)

    assert.equal(parseOrderFulfillmentState({ order_id: 'bad' }), null)
    assert.equal(parseAdminFulfillmentOverview({ in_transit_pieces: -1 }), null)

    const detail = parseAdminOrderDetailResponse({
      order: {
        id: ORDER_1,
        order_number: 'ORD-2026-0099',
        customer_id: CUST_1,
        customer_name: 'Maria Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
        fulfillment_method: 'delivery',
        payment_method: 'cash_on_delivery',
        status: 'out_for_delivery',
        subtotal: 3600,
        delivery_fee: 150,
        total: 3750,
        delivery_address: null,
        delivery_address_snapshot: null,
        notes: null,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T01:00:00Z',
      },
      items: [
        {
          id: ITEM_1,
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
          created_at: '2026-12-08T00:00:00Z',
        },
      ],
      status_history: [
        {
          id: HIST_1,
          order_id: ORDER_1,
          status: 'out_for_delivery',
          notes: null,
          created_at: '2026-12-08T01:00:00Z',
        },
      ],
      payments: [
        {
          id: PAY_1,
          payment_method: 'cash_on_delivery',
          amount: 3750,
          payment_status: 'confirmed',
          reference_number: 'CASH-COD-0042',
          confirmed_at: '2026-12-08T02:00:00Z',
          created_at: '2026-12-08T02:00:00Z',
        },
      ],
      allocations: [
        {
          order_item_id: ITEM_1,
          batch_number: 'B-2026-01',
          expiration_date: '2027-01-01',
          quantity_pieces: 48,
          allocation_status: 'dispatched',
        },
        {
          order_item_id: ITEM_1,
          batch_number: 'B-2026-01',
          expiration_date: '2027-01-01',
          quantity_pieces: 24,
          allocation_status: 'returned',
        },
      ],
      sale: {
        id: SALE_1,
        sale_number: 'SALE-2026-0042',
        subtotal: 3600,
        delivery_fee: 150,
        total_amount: 3750,
        channel: 'online',
        created_at: '2026-12-08T02:00:00Z',
      },
    })

    assert.ok(detail)
    assert.equal(detail.allocations[0]?.allocation_status, 'dispatched')
    assert.equal(detail.allocations[1]?.allocation_status, 'returned')
    assert.equal(detail.payments[0]?.status, 'confirmed')
    assert.equal(detail.payments[0]?.paid_at, '2026-12-08T02:00:00Z')
    assert.equal(detail.sale?.channel, 'online')
    assert.equal(formatAllocationStatus('dispatched'), 'Dispatched (In transit)')
    assert.equal(formatAllocationStatus('returned'), 'Returned')
  })

  it('derives strictly contextual pickup/delivery actions with no standalone Record Cash Payment button', () => {
    const pickupReadyPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({
        version: 4,
        status: 'ready_for_pickup',
        fulfillment_method: 'pickup',
        delivery_fee: 0,
        total: 3600,
        quote: null,
        allowed_actions: ['cancel'],
      }),
      makeFulfillment({
        version: 4,
        status: 'ready_for_pickup',
        fulfillment_method: 'pickup',
        payment_method: 'cash_on_pickup',
        delivery_fee: 0,
        total: 3600,
        delivery_state: 'not_applicable',
        allowed_actions: ['complete_pickup'],
      })
    )
    assert.equal(pickupReadyPlan.phase63Actions.length, 1)
    assert.equal(pickupReadyPlan.phase63Actions[0]?.action, 'complete_pickup')
    assert.equal(pickupReadyPlan.canCancel, true)

    const deliveryPreparingPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({ version: 3, status: 'preparing', allowed_actions: ['cancel'] }),
      makeFulfillment({ version: 3, status: 'preparing', allowed_actions: ['dispatch_delivery'] })
    )
    assert.deepEqual(
      deliveryPreparingPlan.phase63Actions.map((item) => item.action),
      ['dispatch_delivery']
    )

    const outForDeliveryPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({ version: 4, status: 'out_for_delivery', allowed_actions: [] }),
      makeFulfillment({
        version: 4,
        status: 'out_for_delivery',
        delivery_state: 'in_transit',
        dispatched_at: '2026-12-08T01:00:00Z',
        in_transit_pieces: 48,
        allowed_actions: ['complete_delivery', 'record_delivery_failure'],
      })
    )
    assert.deepEqual(
      outForDeliveryPlan.phase63Actions.map((item) => item.action),
      ['complete_delivery', 'record_delivery_failure']
    )
    assert.equal(outForDeliveryPlan.canCancel, false)

    const failedDeliveryPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({ version: 5, status: 'out_for_delivery', allowed_actions: [] }),
      makeFulfillment({
        version: 5,
        status: 'out_for_delivery',
        delivery_state: 'attempt_failed',
        dispatched_at: '2026-12-08T01:00:00Z',
        last_delivery_failure: {
          at: '2026-12-08T01:30:00Z',
          reason: 'Customer store closed',
        },
        in_transit_pieces: 48,
        allowed_actions: ['retry_delivery', 'return_delivery'],
      })
    )
    assert.deepEqual(
      failedDeliveryPlan.phase63Actions.map((item) => item.action),
      ['retry_delivery', 'return_delivery']
    )

    // No action label anywhere should offer a standalone Record Cash Payment mutation
    for (const plan of [
      pickupReadyPlan,
      deliveryPreparingPlan,
      outForDeliveryPlan,
      failedDeliveryPlan,
    ]) {
      for (const action of plan.phase63Actions) {
        assert.doesNotMatch(action.label, /record cash payment/i)
      }
    }
  })

  it('validates cash tendered accurately in cents, submits exact payable total on over-tender, and rejects bad decimals', () => {
    // Classic binary floating-point edge case (19.99 + 0.01 == 20.00)
    const exactFloat = evaluateCashTendered('20.00', 19.99 + 0.01)
    assert.equal(exactFloat.ok, true)
    if (exactFloat.ok) {
      assert.equal(exactFloat.exactCashReceived, 20)
      assert.equal(exactFloat.change, 0)
      assert.equal(exactFloat.insufficient, false)
    }

    // Over-tendered cash yields change and freezes exact payable total for backend RPC
    const overTender = evaluateCashTendered('4000.00', 3750.25)
    assert.equal(overTender.ok, true)
    if (overTender.ok) {
      assert.equal(overTender.tendered, 4000)
      assert.equal(overTender.exactCashReceived, 3750.25)
      assert.equal(overTender.change, 249.75)
      assert.equal(overTender.remainingBalance, 0)
      assert.equal(overTender.insufficient, false)
    }

    // Insufficient cash tendered computes positive remaining balance and blocks submit
    const underTender = evaluateCashTendered('3000.50', 3750.75)
    assert.equal(underTender.ok, true)
    if (underTender.ok) {
      assert.equal(underTender.insufficient, true)
      assert.equal(underTender.remainingBalance, 750.25)
      assert.equal(underTender.change, 0)
    }

    // Reject more than 2 decimals, negatives, NaN, blank
    assert.equal(evaluateCashTendered('100.123', 100).ok, false)
    assert.equal(evaluateCashTendered('-50', 100).ok, false)
    assert.equal(evaluateCashTendered('', 100).ok, false)
    assert.equal(evaluateCashTendered('100', null).ok, false)

    // Reason validation (trim + single line + max length)
    assert.equal(validateFulfillmentReason('   ').ok, false)
    assert.equal(validateFulfillmentReason('Line1\nLine2').ok, false)
    assert.equal(validateFulfillmentReason('x'.repeat(501)).ok, false)
    const okReason = validateFulfillmentReason('  Gate was locked  ')
    assert.equal(okReason.ok, true)
    if (okReason.ok) {
      assert.equal(okReason.reason, 'Gate was locked')
    }
  })

  it('freezes fulfillment submission cleanly with p_return_verified strictly reserved for return_delivery', () => {
    const returnSub = createFrozenFulfillmentSubmission({
      orderId: ORDER_1,
      ownerId: ADMIN_1,
      expectedVersion: 5,
      action: 'return_delivery',
      reason: 'Customer refused unopened cases',
      returnVerified: true,
      requestId: REQ_1,
    })

    assert.equal(returnSub.requestId, REQ_1)
    assert.equal(returnSub.payload.p_order_id, ORDER_1)
    assert.equal(returnSub.payload.p_request_id, REQ_1)
    assert.equal(returnSub.payload.p_expected_version, 5)
    assert.equal(returnSub.payload.p_action, 'return_delivery')
    assert.equal(returnSub.payload.p_cash_received, null)
    assert.equal(returnSub.payload.p_reason, 'Customer refused unopened cases')
    assert.equal(returnSub.payload.p_return_verified, true)
    // Never pass client price/role/stock override fields
    assert.deepEqual(Object.keys(returnSub.payload).sort(), [
      'p_action',
      'p_cash_received',
      'p_expected_version',
      'p_order_id',
      'p_reason',
      'p_request_id',
      'p_return_verified',
    ])

    const cashSub = createFrozenFulfillmentSubmission({
      orderId: ORDER_1,
      ownerId: ADMIN_1,
      expectedVersion: 4,
      action: 'complete_delivery',
      cashReceived: 3750,
      returnVerified: true, // must coerce false for non-return action
      requestId: REQ_1,
    })
    assert.equal(cashSub.payload.p_cash_received, 3750)
    assert.equal(cashSub.payload.p_return_verified, false)
  })

  it('reuses identical requestId on mocked uncertain timeout retry and preserves newer replay state without duplicate payment', async () => {
    const sub = createFrozenFulfillmentSubmission({
      orderId: ORDER_1,
      ownerId: ADMIN_1,
      expectedVersion: 4,
      action: 'complete_delivery',
      cashReceived: 3750,
    })

    const sentRequestIds: string[] = []
    let paymentCount = 0

    const mockRpc = async (
      payload: AdvanceOrderFulfillmentParams
    ): Promise<AdvanceOrderFulfillmentResponse> => {
      sentRequestIds.push(payload.p_request_id)
      if (sentRequestIds.length === 1) {
        // Payment succeeded in DB on attempt 1, but client saw network timeout
        paymentCount = 1
        throw new TypeError('Failed to fetch')
      }

      // Retry with same requestId replays idempotently; returns even newer version (v6)
      return {
        replayed: true,
        event_id: EVT_1,
        applied_version: 5,
        action: payload.p_action,
        fulfillment: makeFulfillment({
          version: 6,
          status: 'completed',
          delivery_state: 'delivered',
          dispatched_at: '2026-12-08T01:00:00Z',
          payments: [
            {
              id: PAY_1,
              payment_method: 'cash_on_delivery',
              amount: 3750,
              payment_status: 'confirmed',
              reference_number: 'CASH-COD-0042',
              confirmed_at: '2026-12-08T02:00:00Z',
              created_at: '2026-12-08T02:00:00Z',
            },
          ],
          allowed_actions: [],
        }),
      }
    }

    await assert.rejects(() => mockRpc(sub.payload), TypeError)
    const classified = classifyFulfillmentError(new TypeError('Failed to fetch'))
    assert.equal(classified.code, 'NETWORK_UNCERTAIN')
    assert.equal(classified.isUncertain, true)

    // Retry with frozen submission uses the exact same requestId and version
    const replay = await mockRpc(sub.payload)
    assert.equal(sentRequestIds.length, 2)
    assert.equal(sentRequestIds[0], sentRequestIds[1])
    assert.equal(paymentCount, 1)
    assert.equal(replay.replayed, true)
    assert.equal(replay.fulfillment.version, 6)
    assert.equal(replay.fulfillment.status, 'completed')
  })

  it('blocks actions on workflow/fulfillment version mismatch and handles reservation/transit expiration and review locks', () => {
    // Version mismatch blocks all Phase 6.2 & Phase 6.3 mutations
    const mismatchedWorkflow = makeWorkflow({ version: 3, allowed_actions: ['cancel'] })
    const mismatchedFulfillment = makeFulfillment({
      version: 4,
      allowed_actions: ['dispatch_delivery'],
    })
    assert.equal(
      areWorkflowAndFulfillmentConsistent(ORDER_1, mismatchedWorkflow, mismatchedFulfillment),
      false
    )
    const mismatchPlan = getAdminCombinedActionPlan(
      ORDER_1,
      mismatchedWorkflow,
      mismatchedFulfillment
    )
    assert.equal(mismatchPlan.versionMismatch, true)
    assert.deepEqual(mismatchPlan.phase63Actions, [])
    assert.deepEqual(mismatchPlan.phase62Primary, [])
    assert.equal(mismatchPlan.canCancel, false)

    // Reservation expired pre-dispatch: dispatch_delivery & complete_pickup absent; cancel allowed
    const expiredResPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({
        version: 3,
        status: 'preparing',
        reservation_expired: true,
        allowed_actions: ['cancel'],
      }),
      makeFulfillment({
        version: 3,
        status: 'preparing',
        reservation_expired: true,
        allowed_actions: [],
      })
    )
    assert.equal(hasAllowedFulfillmentAction(makeFulfillment({ allowed_actions: [] }), 'dispatch_delivery'), false)
    assert.deepEqual(expiredResPlan.phase63Actions, [])
    assert.equal(expiredResPlan.canCancel, true)

    // Transit stock expired: complete_delivery & retry_delivery blocked by backend allowed_actions,
    // while record_delivery_failure / return_delivery remain selectable
    const expiredTransitPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({ version: 4, status: 'out_for_delivery', allowed_actions: [] }),
      makeFulfillment({
        version: 4,
        status: 'out_for_delivery',
        delivery_state: 'attempt_failed',
        transit_expired: true,
        in_transit_pieces: 24,
        allowed_actions: ['return_delivery'],
      })
    )
    assert.deepEqual(
      expiredTransitPlan.phase63Actions.map((a) => a.action),
      ['return_delivery']
    )

    // Inventory/payment review lock disables normal fulfillment transitions cleanly
    const reviewLockedPlan = getAdminCombinedActionPlan(
      ORDER_1,
      makeWorkflow({
        version: 4,
        status: 'out_for_delivery',
        payment_review_required: true,
        allowed_actions: ['cancel'],
      }),
      makeFulfillment({
        version: 4,
        status: 'out_for_delivery',
        delivery_state: 'review_required',
        inventory_review_required: true,
        payment_review_required: true,
        allowed_actions: ['complete_delivery'],
      })
    )
    assert.equal(reviewLockedPlan.blockedByReview, true)
    assert.deepEqual(reviewLockedPlan.phase63Actions, [])
    assert.equal(reviewLockedPlan.canCancel, false)
  })

  it('maps Phase 6.3 backend exception codes safely without exposing raw SQL internals', () => {
    const cases: Array<[string, string, boolean]> = [
      ['GFH_INVALID_FULFILLMENT_REQUEST', 'GFH_INVALID_FULFILLMENT_REQUEST', true],
      ['GFH_INVALID_CASH_AMOUNT', 'GFH_INVALID_CASH_AMOUNT', false],
      ['GFH_CASH_AMOUNT_MISMATCH', 'GFH_CASH_AMOUNT_MISMATCH', true],
      ['GFH_INVALID_FULFILLMENT_REASON', 'GFH_INVALID_FULFILLMENT_REASON', false],
      ['GFH_TRANSIT_STOCK_EXPIRED', 'GFH_TRANSIT_STOCK_EXPIRED', true],
      ['GFH_WORKFLOW_CHANGED', 'GFH_WORKFLOW_CHANGED', true],
      ['GFH_WORKFLOW_REQUEST_CONFLICT', 'GFH_WORKFLOW_REQUEST_CONFLICT', true],
      ['GFH_RESERVED_STOCK_EXPIRED', 'GFH_RESERVED_STOCK_EXPIRED', true],
      ['GFH_INVENTORY_INCONSISTENT', 'GFH_INVENTORY_INCONSISTENT', true],
      ['GFH_PAYMENT_REVIEW_REQUIRED', 'GFH_PAYMENT_REVIEW_REQUIRED', true],
      ['GFH_AUTH_REQUIRED', 'GFH_AUTH_REQUIRED', false],
      ['GFH_WORKFLOW_ACCESS_DENIED', 'GFH_WORKFLOW_ACCESS_DENIED', false],
    ]

    for (const [rawCode, expectedCode, expectedRefresh] of cases) {
      const classified = classifyFulfillmentError({
        message: `${rawCode}: internal postgres sqlstate P0001 detail leaked`,
      })
      assert.equal(classified.code, expectedCode)
      assert.equal(Boolean(classified.shouldRefresh), expectedRefresh)
      assert.ok(classified.userMessage.length > 0)
      assert.doesNotMatch(classified.userMessage, /sqlstate|postgres|p0001|pg_/i)
    }

    assert.equal(
      classifyFulfillmentError({ message: 'GFH_WORKFLOW_REQUEST_CONFLICT' }).isConflictStop,
      true
    )
    assert.equal(
      classifyFulfillmentError({ message: 'GFH_AUTH_REQUIRED' }).requiresAuthRecheck,
      true
    )
  })

  it('prevents stale responses across account switch / order switch and keeps customer/admin roles separated', () => {
    assert.equal(evaluateAccountRoles([{ role: 'admin' }]), 'admin')
    assert.equal(evaluateAccountRoles([{ role: 'customer' }]), 'customer')
    assert.equal(evaluateAccountRoles([{ role: 'staff' }]), 'staff')
    assert.equal(evaluateAccountRoles([{ role: 'customer' }, { role: 'admin' }]), 'denied')

    // Admin switch invalidates prior admin request
    assert.equal(isCurrentAdminRequest(ADMIN_2, ADMIN_1, 3, 3), false)
    assert.equal(isCurrentAdminRequest(ADMIN_1, ADMIN_1, 4, 3), false)
    assert.equal(isCurrentAdminRequest(ADMIN_1, ADMIN_1, 4, 4), true)

    // Order switch or customer account switch invalidates in-flight fulfillment submission/fetch
    assert.equal(isSafeWorkflowContext(CUST_1, CUST_1, ORDER_1, ORDER_1, 2, 2), true)
    assert.equal(isSafeWorkflowContext(CUST_2, CUST_1, ORDER_1, ORDER_1, 2, 2), false)
    assert.equal(isSafeWorkflowContext(CUST_1, CUST_1, ORDER_2, ORDER_1, 2, 2), false)
    assert.equal(isSafeWorkflowContext(CUST_1, CUST_1, ORDER_1, ORDER_1, 3, 2), false)
  })

  it('formats customer tracking badges, payment summary, bounded preview list, and nullable cancelled totals accurately', () => {
    const failedState = makeFulfillment({
      version: 4,
      status: 'out_for_delivery',
      delivery_state: 'attempt_failed',
      last_delivery_failure: {
        at: '2026-12-08T01:30:00Z',
        reason: 'Recipient unavailable',
      },
    })
    assert.equal(formatDeliveryStateLabel('attempt_failed'), 'Delivery attempt failed')
    assert.equal(
      deriveOrderDisplayStatus('out_for_delivery', failedState).label,
      'Delivery attempt failed'
    )
    assert.equal(
      deriveOrderDisplayStatus(
        'out_for_delivery',
        makeFulfillment({ status: 'out_for_delivery', delivery_state: 'in_transit' })
      ).label,
      'Out For Delivery'
    )

    assert.equal(
      derivePaymentSummaryDisplay(failedState, 'out_for_delivery').label,
      'Awaiting payment'
    )
    assert.equal(
      derivePaymentSummaryDisplay(null, 'cancelled').label,
      'Not paid (Order cancelled)'
    )
    assert.equal(
      derivePaymentSummaryDisplay(makeFulfillment({ payment_review_required: true }), 'out_for_delivery')
        .label,
      'Payment review required'
    )
    assert.equal(
      derivePaymentSummaryDisplay(
        makeFulfillment({
          status: 'completed',
          payments: [
            {
              id: PAY_1,
              payment_method: 'cash_on_delivery',
              amount: 3750,
              payment_status: 'confirmed',
              reference_number: 'CASH-COD-0042',
              confirmed_at: '2026-12-08T02:00:00Z',
              created_at: '2026-12-08T02:00:00Z',
            },
          ],
        }),
        'completed'
      ).label,
      'Paid'
    )

    // Cancelled orders without accepted total render "Not applicable", never ₱NaN or ₱0.00
    assert.equal(formatOrderTotalForStatus(null, 'cancelled'), 'Not applicable')
    assert.equal(formatOrderTotalForStatus(null, 'pending_confirmation'), 'To be confirmed')
    assert.equal(formatOrderTotalForStatus(3750, 'cancelled'), '₱3,750.00')

    // Bounded customer preview selection skips cancelled/pending orders and caps at maxCount
    const selectedIds = selectOrdersForFulfillmentPreview(
      [
        { id: ORDER_1, status: 'cancelled' },
        { id: ORDER_2, status: 'out_for_delivery' },
        { id: ORDER_3, status: 'pending_confirmation' },
        { id: '33333333-3333-4333-8333-333333333334', status: 'preparing' },
      ],
      1
    )
    assert.deepEqual(selectedIds, [ORDER_2])
  })

  it('keeps payment method labels separate from backend payment status without static "(unpaid)" suffix across paid, pending, cancelled, and review orders', () => {
    const pickupMethodLabel = formatPaymentMethod('cash_on_pickup')
    const deliveryMethodLabel = formatPaymentMethod('cash_on_delivery')

    assert.equal(pickupMethodLabel, 'Cash on Pickup')
    assert.equal(deliveryMethodLabel, 'Cash on Delivery')
    assert.doesNotMatch(pickupMethodLabel, /unpaid/i)
    assert.doesNotMatch(deliveryMethodLabel, /unpaid/i)

    // Paid pickup order: separate method and Paid status with confirmed reference
    const paidPickupStatus = derivePaymentSummaryDisplay(
      makeFulfillment({
        status: 'completed',
        fulfillment_method: 'pickup',
        payment_method: 'cash_on_pickup',
        delivery_fee: 0,
        total: 552,
        delivery_state: 'not_applicable',
        payments: [
          {
            id: PAY_1,
            payment_method: 'cash_on_pickup',
            amount: 552,
            payment_status: 'confirmed',
            reference_number: 'CASH-60548F33-910E-4A8A-9F46-E1913D28FC02',
            confirmed_at: '2026-12-08T01:38:00Z',
            created_at: '2026-12-08T01:38:00Z',
          },
        ],
      }),
      'completed'
    )
    assert.equal(paidPickupStatus.label, 'Paid')
    assert.equal(
      paidPickupStatus.confirmedPayment?.reference_number,
      'CASH-60548F33-910E-4A8A-9F46-E1913D28FC02'
    )

    // Paid delivery order: separate method and Paid status with confirmed reference
    const paidDeliveryStatus = derivePaymentSummaryDisplay(
      makeFulfillment({
        status: 'delivered',
        fulfillment_method: 'delivery',
        payment_method: 'cash_on_delivery',
        delivery_state: 'delivered',
        payments: [
          {
            id: PAY_1,
            payment_method: 'cash_on_delivery',
            amount: 250,
            payment_status: 'confirmed',
            reference_number: 'CASH-366444F4-9267-4D71-A50B-439DFB7F1C30',
            confirmed_at: '2026-12-08T01:41:00Z',
            created_at: '2026-12-08T01:41:00Z',
          },
        ],
      }),
      'delivered'
    )
    assert.equal(paidDeliveryStatus.label, 'Paid')
    assert.equal(
      paidDeliveryStatus.confirmedPayment?.reference_number,
      'CASH-366444F4-9267-4D71-A50B-439DFB7F1C30'
    )

    // Pending / in-progress order: Awaiting payment
    const pendingStatus = derivePaymentSummaryDisplay(
      makeFulfillment({
        status: 'pending_confirmation',
        payments: [],
      }),
      'pending_confirmation'
    )
    assert.equal(pendingStatus.label, 'Awaiting payment')
    assert.equal(pendingStatus.confirmedPayment, null)

    // Cancelled order without payment: Not paid (Order cancelled)
    const cancelledStatus = derivePaymentSummaryDisplay(
      makeFulfillment({
        status: 'cancelled',
        delivery_state: 'returned',
        payments: [],
      }),
      'cancelled'
    )
    assert.equal(cancelledStatus.label, 'Not paid (Order cancelled)')
    assert.equal(cancelledStatus.confirmedPayment, null)

    // Payment review required order: Payment review required
    const reviewStatus = derivePaymentSummaryDisplay(
      makeFulfillment({
        status: 'out_for_delivery',
        payment_review_required: true,
        payments: [],
      }),
      'out_for_delivery'
    )
    assert.equal(reviewStatus.label, 'Payment review required')
  })
})
