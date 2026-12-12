import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  evaluateAccountRoles,
  shouldSignOutOnPassiveSession,
} from '../src/utils/adminAuth.ts'
import {
  MAX_ORDER_TOTAL_PHP,
  classifyWorkflowError,
  createFrozenWorkflowSubmission,
  deriveQuotationBadge,
  generateWorkflowRequestId,
  getAdminPhase62ActionPlan,
  hasAllowedWorkflowAction,
  isSafeWorkflowContext,
  parseAdvanceOrderWorkflowResponse,
  parseOrderWorkflowState,
  selectPendingOrdersForWorkflowPreview,
  validateCancellationReason,
  validateDeliveryFeeInput,
} from '../src/utils/orderWorkflowModel.ts'
import type {
  AdvanceOrderWorkflowParams,
  OrderWorkflowState,
} from '../src/utils/orderWorkflowModel.ts'

const ORDER_1 = '33333333-3333-4333-8333-333333333333'
const ORDER_2 = '33333333-3333-4333-8333-333333333334'
const QUOTE_1 = '44444444-4444-4444-8444-444444444441'
const QUOTE_2 = '44444444-4444-4444-8444-444444444442'
const ADMIN_1 = '11111111-1111-4111-8111-111111111111'
const ADMIN_2 = '11111111-1111-4111-8111-111111111112'
const CUST_1 = '22222222-2222-4222-8222-222222222221'
const REQ_1 = '55555555-5555-4555-8555-555555555551'
const EVT_1 = '66666666-6666-4666-8666-666666666661'

function makeWorkflow(
  overrides: Partial<OrderWorkflowState> = {}
): OrderWorkflowState {
  return {
    order_id: ORDER_1,
    version: 0,
    status: 'pending_confirmation',
    fulfillment_method: 'pickup',
    subtotal: 3600,
    delivery_fee: 0,
    total: 3600,
    updated_at: '2026-12-08T00:00:00Z',
    quote: null,
    cancellation_reason: null,
    reservation_expired: false,
    payment_review_required: false,
    allowed_actions: ['confirm_pickup', 'cancel'],
    ...overrides,
  }
}

describe('Phase 6.2 Order Workflow & Customer Quotation Approval', () => {
  it('validates get_order_workflow and advance_order_workflow responses cleanly including version 0', () => {
    const rawState = makeWorkflow({
      version: 0,
      fulfillment_method: 'delivery',
      delivery_fee: null,
      total: null,
      allowed_actions: ['quote_delivery', 'cancel'],
    })

    const parsed = parseOrderWorkflowState(rawState)
    assert.ok(parsed)
    assert.equal(parsed.version, 0)
    assert.equal(parsed.delivery_fee, null)
    assert.equal(parsed.total, null)

    const replayReceipt = parseAdvanceOrderWorkflowResponse({
      replayed: true,
      event_id: EVT_1,
      applied_version: 1,
      action: 'quote_delivery',
      workflow: makeWorkflow({
        version: 2,
        status: 'confirmed',
        fulfillment_method: 'delivery',
        delivery_fee: 150,
        total: 3750,
        quote: {
          id: QUOTE_1,
          fee: 150,
          quoted_total: 3750,
          quoted_at: '2026-12-08T00:10:00Z',
          expires_at: '2026-12-10T00:10:00Z',
          state: 'accepted',
        },
        allowed_actions: ['start_preparing', 'cancel'],
      }),
    })

    assert.ok(replayReceipt)
    assert.equal(replayReceipt.replayed, true)
    assert.equal(replayReceipt.applied_version, 1)
    // Latest workflow state is newer (v2, confirmed) — UI must use latest workflow and never revert
    assert.equal(replayReceipt.workflow.version, 2)
    assert.equal(replayReceipt.workflow.status, 'confirmed')

    assert.equal(parseOrderWorkflowState({ order_id: 'bad' }), null)
    assert.equal(parseAdvanceOrderWorkflowResponse({ replayed: 'yes' }), null)
  })

  it('derives pickup and delivery admin actions from backend allowed_actions while keeping Phase 6.3 disabled', () => {
    // Pickup pending -> confirmed -> preparing -> ready_for_pickup
    const pickupPending = getAdminPhase62ActionPlan(
      makeWorkflow({
        status: 'pending_confirmation',
        allowed_actions: ['confirm_pickup', 'cancel'],
      })
    )
    assert.deepEqual(
      pickupPending.primaryActions.map((a) => a.action),
      ['confirm_pickup']
    )
    assert.equal(pickupPending.canCancel, true)

    const pickupConfirmed = getAdminPhase62ActionPlan(
      makeWorkflow({
        status: 'confirmed',
        version: 1,
        allowed_actions: ['start_preparing', 'cancel'],
      })
    )
    assert.deepEqual(
      pickupConfirmed.primaryActions.map((a) => a.action),
      ['start_preparing']
    )

    const pickupPreparing = getAdminPhase62ActionPlan(
      makeWorkflow({
        status: 'preparing',
        version: 2,
        allowed_actions: ['ready_for_pickup', 'cancel'],
      })
    )
    assert.deepEqual(
      pickupPreparing.primaryActions.map((a) => a.action),
      ['ready_for_pickup']
    )

    const pickupReady = getAdminPhase62ActionPlan(
      makeWorkflow({
        status: 'ready_for_pickup',
        version: 3,
        allowed_actions: ['cancel'],
      })
    )
    assert.equal(pickupReady.primaryActions.length, 0)
    assert.equal(pickupReady.canCancel, true)
    assert.deepEqual(
      pickupReady.disabledPhase63Actions.map((d) => d.id),
      ['dispatch_order', 'complete_order', 'record_cash_payment']
    )

    // Delivery without quote -> pending with quote -> expired quote
    const deliveryNoQuote = makeWorkflow({
      fulfillment_method: 'delivery',
      delivery_fee: null,
      total: null,
      quote: null,
      allowed_actions: ['quote_delivery', 'cancel'],
    })
    const noQuotePlan = getAdminPhase62ActionPlan(deliveryNoQuote)
    assert.equal(
      noQuotePlan.primaryActions[0].label,
      'Set Delivery Fee / Send Quotation'
    )
    assert.equal(
      deriveQuotationBadge(deliveryNoQuote, 'customer')?.label,
      'Awaiting delivery quotation'
    )

    const deliveryQuoted = makeWorkflow({
      fulfillment_method: 'delivery',
      delivery_fee: null,
      total: null,
      quote: {
        id: QUOTE_1,
        fee: 150,
        quoted_total: 3750,
        quoted_at: '2026-12-08T00:00:00Z',
        expires_at: '2026-12-10T00:00:00Z',
        state: 'awaiting_acceptance',
      },
      allowed_actions: ['quote_delivery', 'cancel'],
    })
    assert.equal(
      getAdminPhase62ActionPlan(deliveryQuoted).primaryActions[0].label,
      'Revise Quotation'
    )
    assert.equal(
      deriveQuotationBadge(deliveryQuoted, 'admin')?.label,
      'Awaiting customer approval'
    )
    assert.equal(
      deriveQuotationBadge(deliveryQuoted, 'customer')?.label,
      'Delivery quotation awaiting your approval'
    )

    const deliveryExpired = makeWorkflow({
      fulfillment_method: 'delivery',
      delivery_fee: null,
      total: null,
      quote: {
        id: QUOTE_1,
        fee: 150,
        quoted_total: 3750,
        quoted_at: '2026-12-05T00:00:00Z',
        expires_at: '2026-12-07T00:00:00Z',
        state: 'expired',
      },
      allowed_actions: ['quote_delivery', 'cancel'],
    })
    assert.equal(
      deriveQuotationBadge(deliveryExpired, 'customer')?.label,
      'Quotation expired'
    )
  })

  it('validates delivery fees including zero free-delivery, decimals, total cap, and cancellation reasons', () => {
    const freeDelivery = validateDeliveryFeeInput('0', 3600)
    assert.equal(freeDelivery.ok, true)
    if (freeDelivery.ok) {
      assert.equal(freeDelivery.fee, 0)
      assert.equal(freeDelivery.proposedTotal, 3600)
    }

    const withCents = validateDeliveryFeeInput('125.50', 3600)
    assert.equal(withCents.ok, true)
    if (withCents.ok) {
      assert.equal(withCents.fee, 125.5)
      assert.equal(withCents.proposedTotal, 3725.5)
    }

    assert.equal(validateDeliveryFeeInput('-10', 3600).ok, false)
    assert.equal(validateDeliveryFeeInput('12.345', 3600).ok, false)
    assert.equal(validateDeliveryFeeInput('', 3600).ok, false)
    assert.equal(
      validateDeliveryFeeInput('10.00', MAX_ORDER_TOTAL_PHP).ok,
      false
    )

    const validReason = validateCancellationReason('  Customer requested reschedule  ')
    assert.equal(validReason.ok, true)
    if (validReason.ok) {
      assert.equal(validReason.reason, 'Customer requested reschedule')
    }

    assert.equal(validateCancellationReason('   ').ok, false)
    assert.equal(validateCancellationReason('Line1\nLine2').ok, false)
    assert.equal(validateCancellationReason('a'.repeat(501)).ok, false)
  })

  it('creates frozen submissions with stable request IDs, no role field, and retries uncertain calls identically', async () => {
    const generated = generateWorkflowRequestId()
    assert.notEqual(generated, '')

    const acceptSubmission = createFrozenWorkflowSubmission({
      orderId: ORDER_1,
      ownerId: CUST_1,
      expectedVersion: 1,
      action: 'accept_delivery_quote',
      quoteId: QUOTE_2,
      requestId: REQ_1,
    })

    // Must never send a role parameter
    assert.equal('p_role' in acceptSubmission.payload, false)
    assert.deepEqual(acceptSubmission.payload, {
      p_order_id: ORDER_1,
      p_request_id: REQ_1,
      p_expected_version: 1,
      p_action: 'accept_delivery_quote',
      p_delivery_fee: null,
      p_quote_id: QUOTE_2,
      p_reason: null,
    })

    // Mocked RPC that times out once, then replays on retry with exact same p_request_id
    const seenRequests: AdvanceOrderWorkflowParams[] = []
    let attempt = 0
    async function mockAdvanceRpc(params: AdvanceOrderWorkflowParams) {
      seenRequests.push(params)
      attempt += 1
      if (attempt === 1) {
        throw new Error('Network timeout')
      }
      return parseAdvanceOrderWorkflowResponse({
        replayed: true,
        event_id: EVT_1,
        applied_version: 2,
        action: params.p_action,
        workflow: makeWorkflow({
          version: 2,
          status: 'confirmed',
          fulfillment_method: 'delivery',
          delivery_fee: 150,
          total: 3750,
          quote: {
            id: QUOTE_2,
            fee: 150,
            quoted_total: 3750,
            quoted_at: '2026-12-08T00:00:00Z',
            expires_at: '2026-12-10T00:00:00Z',
            state: 'accepted',
          },
          allowed_actions: ['start_preparing', 'cancel'],
        }),
      })
    }

    await assert.rejects(() => mockAdvanceRpc(acceptSubmission.payload))
    const retryRes = await mockAdvanceRpc(acceptSubmission.payload)
    assert.ok(retryRes)
    assert.equal(seenRequests.length, 2)
    assert.equal(seenRequests[0].p_request_id, REQ_1)
    assert.equal(seenRequests[1].p_request_id, REQ_1)
    assert.equal(retryRes.replayed, true)
    assert.equal(retryRes.workflow.status, 'confirmed')
  })

  it('classifies all Phase 6.2 backend errors safely and restricts expired reservations and payment-review orders', () => {
    const versionConflict = classifyWorkflowError({
      message: 'GFH_WORKFLOW_CHANGED: select * from orders',
    })
    assert.equal(versionConflict.code, 'GFH_WORKFLOW_CHANGED')
    assert.equal(versionConflict.shouldRefreshWorkflow, true)
    assert.equal(versionConflict.userMessage.includes('orders'), false)

    const requestConflict = classifyWorkflowError({
      code: 'GFH_WORKFLOW_REQUEST_CONFLICT',
    })
    assert.equal(requestConflict.isConflictStop, true)
    assert.equal(Boolean(requestConflict.isUncertain), false)

    const quoteChanged = classifyWorkflowError({ code: 'GFH_QUOTE_CHANGED' })
    assert.equal(quoteChanged.isQuoteChanged, true)
    assert.equal(quoteChanged.shouldRefreshWorkflow, true)

    assert.equal(classifyWorkflowError({ code: 'GFH_AUTH_REQUIRED' }).requiresAuthRecheck, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_WORKFLOW_ACCESS_DENIED' }).requiresAuthRecheck, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_ORDER_NOT_FOUND' }).isNotFound, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_QUOTE_EXPIRED' }).shouldRefreshWorkflow, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_QUOTE_REQUIRED' }).shouldRefreshWorkflow, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_RESERVED_STOCK_EXPIRED' }).shouldRefreshWorkflow, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_INVENTORY_INCONSISTENT' }).shouldRefreshWorkflow, true)
    assert.equal(classifyWorkflowError({ code: 'GFH_PAYMENT_REVIEW_REQUIRED' }).shouldRefreshWorkflow, true)

    // Expired reserved stock blocks normal advancement, but preserves cancel
    const expiredStockWf = makeWorkflow({
      reservation_expired: true,
      allowed_actions: ['confirm_pickup', 'start_preparing', 'cancel'],
    })
    assert.equal(hasAllowedWorkflowAction(expiredStockWf, 'confirm_pickup'), false)
    assert.equal(hasAllowedWorkflowAction(expiredStockWf, 'start_preparing'), false)
    assert.equal(hasAllowedWorkflowAction(expiredStockWf, 'cancel'), true)

    // payment_review_required blocks ALL Phase 6.2 mutations
    const reviewWf = makeWorkflow({
      payment_review_required: true,
      allowed_actions: ['confirm_pickup', 'cancel'],
    })
    assert.equal(hasAllowedWorkflowAction(reviewWf, 'confirm_pickup'), false)
    assert.equal(hasAllowedWorkflowAction(reviewWf, 'cancel'), false)
    assert.equal(getAdminPhase62ActionPlan(reviewWf).primaryActions.length, 0)
    assert.equal(getAdminPhase62ActionPlan(reviewWf).canCancel, false)

    // Cancelled order keeps reason and clears actions
    const cancelledWf = makeWorkflow({
      status: 'cancelled',
      cancellation_reason: 'Out of delivery coverage area',
      allowed_actions: [],
    })
    assert.equal(cancelledWf.cancellation_reason, 'Out of delivery coverage area')
    assert.equal(deriveQuotationBadge(cancelledWf, 'customer'), null)
  })

  it('guards account changes, logout, order switches, bounded previews, and customer/admin role separation', () => {
    assert.equal(
      isSafeWorkflowContext(ADMIN_1, ADMIN_1, ORDER_1, ORDER_1, 3, 3),
      true
    )
    assert.equal(
      isSafeWorkflowContext(ADMIN_2, ADMIN_1, ORDER_1, ORDER_1, 3, 3),
      false
    )
    assert.equal(
      isSafeWorkflowContext(null, ADMIN_1, ORDER_1, ORDER_1, 3, 3),
      false
    )
    assert.equal(
      isSafeWorkflowContext(ADMIN_1, ADMIN_1, ORDER_2, ORDER_1, 3, 3),
      false
    )
    assert.equal(
      isSafeWorkflowContext(ADMIN_1, ADMIN_1, ORDER_1, ORDER_1, 4, 3),
      false
    )

    // Customer pending-order workflow preview prioritizes pending_confirmation delivery orders and stays bounded
    const previewIds = selectPendingOrdersForWorkflowPreview(
      [
        { id: ORDER_1, status: 'completed', fulfillmentMethod: 'delivery' },
        { id: ORDER_2, status: 'pending_confirmation', fulfillmentMethod: 'pickup' },
        {
          id: '99999999-9999-4999-8999-999999999999',
          status: 'pending_confirmation',
          fulfillmentMethod: 'delivery',
        },
      ],
      1
    )
    assert.deepEqual(previewIds, ['99999999-9999-4999-8999-999999999999'])

    // Session role separation preserved
    assert.equal(evaluateAccountRoles([{ role: 'admin' }]), 'admin')
    assert.equal(evaluateAccountRoles([{ role: 'customer' }]), 'customer')
    assert.equal(shouldSignOutOnPassiveSession('admin'), false)
    assert.equal(shouldSignOutOnPassiveSession('customer'), false)
  })
})
