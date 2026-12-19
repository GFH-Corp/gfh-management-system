import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import {
  MAX_CANCELLATION_REASON_LENGTH,
  generateWorkflowRequestId,
  hasAllowedWorkflowAction,
  hasWorkflowControlCharacters,
} from './orderWorkflowModel.ts'
import type {
  AdminPrimaryWorkflowAction,
  OrderWorkflowState,
  WorkflowFulfillmentMethod,
} from './orderWorkflowModel.ts'

export type DeliveryFulfillmentState =
  | 'not_applicable'
  | 'not_dispatched'
  | 'in_transit'
  | 'attempt_failed'
  | 'delivered'
  | 'returned'
  | 'review_required'

export type FulfillmentActionName =
  | 'dispatch_delivery'
  | 'complete_pickup'
  | 'complete_delivery'
  | 'record_delivery_failure'
  | 'retry_delivery'
  | 'return_delivery'

export type OrderFulfillmentFailure = {
  at: string
  reason: string | null
}

export type OrderFulfillmentSale = {
  id: string
  sale_number: string
  subtotal: number
  delivery_fee: number
  total: number
  sales_channel: 'online' | string
  created_at: string
}

export type OrderFulfillmentPayment = {
  id: string
  payment_method: string
  amount: number
  payment_status: string
  reference_number: string | null
  confirmed_at: string | null
  created_at: string
}

export type OrderFulfillmentState = {
  order_id: string
  version: number
  status: string
  fulfillment_method: WorkflowFulfillmentMethod
  payment_method: string
  subtotal: number
  delivery_fee: number | null
  total: number | null
  updated_at: string
  delivery_state: DeliveryFulfillmentState
  dispatched_at: string | null
  returned_at: string | null
  last_delivery_failure: OrderFulfillmentFailure | null
  in_transit_pieces: number
  transit_expired: boolean
  reservation_expired: boolean
  inventory_review_required: boolean
  payment_review_required: boolean
  sale: OrderFulfillmentSale | null
  payments: OrderFulfillmentPayment[]
  allowed_actions: string[]
}

export type AdvanceOrderFulfillmentParams = {
  p_order_id: string
  p_request_id: string
  p_expected_version: number
  p_action: FulfillmentActionName
  p_cash_received: number | null
  p_reason: string | null
  p_return_verified: boolean
}

export type AdvanceOrderFulfillmentResponse = {
  replayed: boolean
  event_id: string
  applied_version: number
  action: string
  fulfillment: OrderFulfillmentState
}

export type AdminFulfillmentOverview = {
  as_of: string
  timezone: string
  in_transit_pieces: number
  expired_in_transit_pieces: number
  out_for_delivery_orders: number
  failed_delivery_orders: number
}

export type FrozenFulfillmentSubmission = {
  orderId: string
  ownerId: string
  requestId: string
  expectedVersion: number
  action: FulfillmentActionName
  cashReceived: number | null
  reason: string | null
  returnVerified: boolean
  payload: AdvanceOrderFulfillmentParams
}

export type CashTenderedEvaluation =
  | {
      ok: true
      tendered: number
      payable: number
      exactCashReceived: number
      change: number
      remainingBalance: number
      insufficient: boolean
    }
  | { ok: false; message: string }

export type FulfillmentErrorCode =
  | 'GFH_AUTH_REQUIRED'
  | 'GFH_WORKFLOW_ACCESS_DENIED'
  | 'GFH_ORDER_NOT_FOUND'
  | 'GFH_INVALID_FULFILLMENT_REQUEST'
  | 'GFH_INVALID_CASH_AMOUNT'
  | 'GFH_CASH_AMOUNT_MISMATCH'
  | 'GFH_INVALID_FULFILLMENT_REASON'
  | 'GFH_INVALID_ORDER_TRANSITION'
  | 'GFH_WORKFLOW_CHANGED'
  | 'GFH_WORKFLOW_REQUEST_CONFLICT'
  | 'GFH_RESERVED_STOCK_EXPIRED'
  | 'GFH_TRANSIT_STOCK_EXPIRED'
  | 'GFH_INVENTORY_INCONSISTENT'
  | 'GFH_PAYMENT_REVIEW_REQUIRED'
  | 'RPC_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'NETWORK_UNCERTAIN'

export type ClassifiedFulfillmentError = {
  code: FulfillmentErrorCode
  userMessage: string
  requiresAuthRecheck?: boolean
  shouldRefresh?: boolean
  isUncertain?: boolean
  isConflictStop?: boolean
  isNotFound?: boolean
}

export type AdminFulfillmentUiAction = {
  action: FulfillmentActionName
  label: string
  tone: 'primary' | 'danger' | 'secondary'
}

export type AdminCombinedActionPlan = {
  versionMismatch: boolean
  blockedByReview: boolean
  phase62Primary: AdminPrimaryWorkflowAction[]
  phase63Actions: AdminFulfillmentUiAction[]
  canCancel: boolean
}

const CASH_INPUT_REGEX = /^\d+(?:\.\d{1,2})?$/

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableStr(value: unknown): string | null {
  const cleaned = str(value)
  return cleaned.length > 0 ? cleaned : null
}

function nonNegNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function nonNegInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

function unwrapRecord(raw: unknown): Record<string, unknown> | null {
  if (Array.isArray(raw)) {
    return raw.length === 1 && isRecord(raw[0]) ? raw[0] : null
  }
  return isRecord(raw) ? raw : null
}

const ALLOWED_DELIVERY_STATES = new Set<DeliveryFulfillmentState>([
  'not_applicable',
  'not_dispatched',
  'in_transit',
  'attempt_failed',
  'delivered',
  'returned',
  'review_required',
])

function parseFailure(raw: unknown): OrderFulfillmentFailure | null {
  if (!isRecord(raw)) return null
  const at = str(raw.at)
  if (!at) return null
  return {
    at,
    reason: nullableStr(raw.reason),
  }
}

function parseSale(raw: unknown): OrderFulfillmentSale | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const sale_number = str(raw.sale_number)
  const subtotal = nonNegNum(raw.subtotal)
  const delivery_fee = nonNegNum(raw.delivery_fee)
  const total = nonNegNum(raw.total)
  const sales_channel = str(raw.sales_channel) || 'online'
  const created_at = str(raw.created_at)

  if (
    !isValidCustomerUuid(id) ||
    !sale_number ||
    subtotal === null ||
    delivery_fee === null ||
    total === null ||
    !created_at
  ) {
    return null
  }

  return {
    id,
    sale_number,
    subtotal,
    delivery_fee,
    total,
    sales_channel,
    created_at,
  }
}

function parsePayments(raw: unknown): OrderFulfillmentPayment[] | null {
  if (!Array.isArray(raw)) return null
  const result: OrderFulfillmentPayment[] = []
  for (const row of raw) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const payment_method = str(row.payment_method)
    const amount = nonNegNum(row.amount)
    const payment_status = str(row.payment_status) || str(row.status)
    const created_at = str(row.created_at)
    if (
      !isValidCustomerUuid(id) ||
      !payment_method ||
      amount === null ||
      !payment_status ||
      !created_at
    ) {
      return null
    }
    result.push({
      id,
      payment_method,
      amount,
      payment_status,
      reference_number: nullableStr(row.reference_number),
      confirmed_at: nullableStr(row.confirmed_at),
      created_at,
    })
  }
  return result
}

/** Strictly parses the get_order_fulfillment RPC response. */
export function parseOrderFulfillmentState(
  raw: unknown
): OrderFulfillmentState | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  const order_id = str(root.order_id).toLowerCase()
  const version = nonNegInt(root.version)
  const status = str(root.status)
  const fulfillment_method = str(root.fulfillment_method)
  const payment_method = str(root.payment_method)
  const subtotal = nonNegNum(root.subtotal)
  const delivery_fee =
    root.delivery_fee === null || root.delivery_fee === undefined
      ? null
      : nonNegNum(root.delivery_fee)
  const total =
    root.total === null || root.total === undefined
      ? null
      : nonNegNum(root.total)
  const updated_at = str(root.updated_at)
  const delivery_state = str(root.delivery_state) as DeliveryFulfillmentState
  const in_transit_pieces = nonNegInt(root.in_transit_pieces)

  if (
    !isValidCustomerUuid(order_id) ||
    version === null ||
    !status ||
    (fulfillment_method !== 'pickup' && fulfillment_method !== 'delivery') ||
    !payment_method ||
    subtotal === null ||
    (root.delivery_fee !== null &&
      root.delivery_fee !== undefined &&
      delivery_fee === null) ||
    (root.total !== null && root.total !== undefined && total === null) ||
    !updated_at ||
    !ALLOWED_DELIVERY_STATES.has(delivery_state) ||
    in_transit_pieces === null ||
    typeof root.transit_expired !== 'boolean' ||
    typeof root.reservation_expired !== 'boolean' ||
    typeof root.inventory_review_required !== 'boolean' ||
    typeof root.payment_review_required !== 'boolean' ||
    !Array.isArray(root.allowed_actions)
  ) {
    return null
  }

  let last_delivery_failure: OrderFulfillmentFailure | null = null
  if (
    root.last_delivery_failure !== null &&
    root.last_delivery_failure !== undefined
  ) {
    last_delivery_failure = parseFailure(root.last_delivery_failure)
    if (!last_delivery_failure) return null
  }

  let sale: OrderFulfillmentSale | null = null
  if (root.sale !== null && root.sale !== undefined) {
    sale = parseSale(root.sale)
    if (!sale) return null
  }

  const payments = parsePayments(root.payments)
  if (!payments) return null

  const allowed_actions: string[] = []
  for (const act of root.allowed_actions) {
    if (typeof act !== 'string') return null
    const cleaned = act.trim()
    if (cleaned) allowed_actions.push(cleaned)
  }

  return {
    order_id,
    version,
    status,
    fulfillment_method,
    payment_method,
    subtotal,
    delivery_fee,
    total,
    updated_at,
    delivery_state,
    dispatched_at: nullableStr(root.dispatched_at),
    returned_at: nullableStr(root.returned_at),
    last_delivery_failure,
    in_transit_pieces,
    transit_expired: root.transit_expired,
    reservation_expired: root.reservation_expired,
    inventory_review_required: root.inventory_review_required,
    payment_review_required: root.payment_review_required,
    sale,
    payments,
    allowed_actions,
  }
}

/** Strictly parses the advance_order_fulfillment RPC receipt + latest fulfillment state. */
export function parseAdvanceOrderFulfillmentResponse(
  raw: unknown
): AdvanceOrderFulfillmentResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  if (typeof root.replayed !== 'boolean') return null
  const event_id = str(root.event_id).toLowerCase()
  const applied_version = nonNegInt(root.applied_version)
  const action = str(root.action)
  const fulfillment = parseOrderFulfillmentState(root.fulfillment)

  if (!event_id || applied_version === null || !action || !fulfillment) {
    return null
  }

  return {
    replayed: root.replayed,
    event_id,
    applied_version,
    action,
    fulfillment,
  }
}

/** Strictly parses the admin_fulfillment_overview RPC response. */
export function parseAdminFulfillmentOverview(
  raw: unknown
): AdminFulfillmentOverview | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  const as_of = str(root.as_of)
  const timezone = str(root.timezone) || 'Asia/Manila'
  const in_transit_pieces = nonNegInt(root.in_transit_pieces)
  const expired_in_transit_pieces = nonNegInt(root.expired_in_transit_pieces)
  const out_for_delivery_orders = nonNegInt(root.out_for_delivery_orders)
  const failed_delivery_orders = nonNegInt(root.failed_delivery_orders)

  if (
    !as_of ||
    in_transit_pieces === null ||
    expired_in_transit_pieces === null ||
    out_for_delivery_orders === null ||
    failed_delivery_orders === null
  ) {
    return null
  }

  return {
    as_of,
    timezone,
    in_transit_pieces,
    expired_in_transit_pieces,
    out_for_delivery_orders,
    failed_delivery_orders,
  }
}

/**
 * Evaluates tendered cash against exact payable order total in integer cents.
 * Returns exact payable retained amount (p_cash_received) and change separately.
 */
export function evaluateCashTendered(
  rawTendered: string,
  exactPayableTotal: number | null
): CashTenderedEvaluation {
  if (
    exactPayableTotal === null ||
    !Number.isFinite(exactPayableTotal) ||
    exactPayableTotal <= 0
  ) {
    return {
      ok: false,
      message: 'Exact positive payable order total is required before payment.',
    }
  }

  const trimmed = rawTendered.trim()
  if (!trimmed || !CASH_INPUT_REGEX.test(trimmed)) {
    return {
      ok: false,
      message:
        'Enter a valid positive cash amount with up to two decimal places.',
    }
  }

  const parts = trimmed.split('.')
  const whole = Number(parts[0])
  const cents = Number((parts[1] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(cents)) {
    return { ok: false, message: 'Enter a valid cash amount.' }
  }

  const tenderedCents = whole * 100 + cents
  if (tenderedCents <= 0) {
    return { ok: false, message: 'Cash tendered must be greater than zero.' }
  }

  const payableCents = Math.round(exactPayableTotal * 100)
  const diffCents = tenderedCents - payableCents
  const insufficient = diffCents < 0

  return {
    ok: true,
    tendered: tenderedCents / 100,
    payable: payableCents / 100,
    exactCashReceived: payableCents / 100,
    change: diffCents > 0 ? diffCents / 100 : 0,
    remainingBalance: diffCents < 0 ? Math.abs(diffCents) / 100 : 0,
    insufficient,
  }
}

/** Validates required non-empty single-line reason (max 500 chars, no control chars). */
export function validateFulfillmentReason(
  raw: string,
  emptyLabel: string = 'reason'
): { ok: true; reason: string } | { ok: false; message: string } {
  if (hasWorkflowControlCharacters(raw)) {
    return {
      ok: false,
      message: `The ${emptyLabel} cannot contain line breaks or control characters.`,
    }
  }

  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      ok: false,
      message: `Please enter a valid ${emptyLabel}.`,
    }
  }

  if (trimmed.length > MAX_CANCELLATION_REASON_LENGTH) {
    return {
      ok: false,
      message: `The ${emptyLabel} must be ${MAX_CANCELLATION_REASON_LENGTH} characters or fewer.`,
    }
  }

  return { ok: true, reason: trimmed }
}

/** Creates an immutable advance_order_fulfillment submission with one stable requestId. */
export function createFrozenFulfillmentSubmission(params: {
  orderId: string
  ownerId: string
  expectedVersion: number
  action: FulfillmentActionName
  cashReceived?: number | null
  reason?: string | null
  returnVerified?: boolean
  requestId?: string
}): FrozenFulfillmentSubmission {
  const normalizedOrderId = params.orderId.trim().toLowerCase()
  const normalizedOwnerId = params.ownerId.trim().toLowerCase()
  if (
    !isValidCustomerUuid(normalizedOrderId) ||
    !isValidCustomerUuid(normalizedOwnerId)
  ) {
    throw new Error('Valid order and administrator UUIDs are required.')
  }
  if (!Number.isInteger(params.expectedVersion) || params.expectedVersion < 0) {
    throw new Error('Valid expected workflow version is required.')
  }

  const requestId = params.requestId
    ? params.requestId.trim().toLowerCase()
    : generateWorkflowRequestId()
  if (!isValidCustomerUuid(requestId)) {
    throw new Error('Valid request UUID is required.')
  }

  const isCashCompletion =
    params.action === 'complete_pickup' || params.action === 'complete_delivery'
  const cashReceived = isCashCompletion ? (params.cashReceived ?? null) : null
  if (
    isCashCompletion &&
    (cashReceived === null ||
      !Number.isFinite(cashReceived) ||
      cashReceived <= 0)
  ) {
    throw new Error('Exact positive payable cash amount is required.')
  }

  const needsReason =
    params.action === 'record_delivery_failure' ||
    params.action === 'return_delivery'
  const reason = needsReason ? (params.reason ?? null) : null
  const returnVerified =
    params.action === 'return_delivery' && params.returnVerified === true

  return {
    orderId: normalizedOrderId,
    ownerId: normalizedOwnerId,
    requestId,
    expectedVersion: params.expectedVersion,
    action: params.action,
    cashReceived,
    reason,
    returnVerified,
    payload: {
      p_order_id: normalizedOrderId,
      p_request_id: requestId,
      p_expected_version: params.expectedVersion,
      p_action: params.action,
      p_cash_received: cashReceived,
      p_reason: reason,
      p_return_verified: returnVerified,
    },
  }
}

/** Verifies workflow and fulfillment snapshots belong to the same order and share identical version. */
export function areWorkflowAndFulfillmentConsistent(
  orderId: string,
  workflow: OrderWorkflowState | null,
  fulfillment: OrderFulfillmentState | null
): boolean {
  if (!workflow || !fulfillment) return false
  const normalizedOrderId = orderId.trim().toLowerCase()
  return (
    workflow.order_id === normalizedOrderId &&
    fulfillment.order_id === normalizedOrderId &&
    workflow.version === fulfillment.version
  )
}

/** Authoritative frontend gating based on backend allowed_actions + safety flags. */
export function hasAllowedFulfillmentAction(
  fulfillment: OrderFulfillmentState | null,
  action: FulfillmentActionName
): boolean {
  if (!fulfillment) return false
  if (fulfillment.inventory_review_required || fulfillment.payment_review_required) {
    return false
  }
  if (
    fulfillment.reservation_expired &&
    (action === 'dispatch_delivery' || action === 'complete_pickup')
  ) {
    return false
  }
  if (
    fulfillment.transit_expired &&
    (action === 'complete_delivery' || action === 'retry_delivery')
  ) {
    return false
  }
  return fulfillment.allowed_actions.includes(action)
}

/** Builds unified Phase 6.2 + Phase 6.3 administrator actions requiring version agreement. */
export function getAdminCombinedActionPlan(
  orderId: string,
  workflow: OrderWorkflowState | null,
  fulfillment: OrderFulfillmentState | null
): AdminCombinedActionPlan {
  if (!workflow || !fulfillment) {
    return {
      versionMismatch: false,
      blockedByReview: false,
      phase62Primary: [],
      phase63Actions: [],
      canCancel: false,
    }
  }

  if (!areWorkflowAndFulfillmentConsistent(orderId, workflow, fulfillment)) {
    return {
      versionMismatch: true,
      blockedByReview: false,
      phase62Primary: [],
      phase63Actions: [],
      canCancel: false,
    }
  }

  const blockedByReview =
    workflow.payment_review_required ||
    fulfillment.payment_review_required ||
    fulfillment.inventory_review_required

  if (blockedByReview) {
    return {
      versionMismatch: false,
      blockedByReview: true,
      phase62Primary: [],
      phase63Actions: [],
      canCancel: false,
    }
  }

  const phase62Primary: AdminPrimaryWorkflowAction[] = []
  if (hasAllowedWorkflowAction(workflow, 'quote_delivery')) {
    phase62Primary.push({
      action: 'quote_delivery',
      label: workflow.quote
        ? 'Revise Quotation'
        : 'Set Delivery Fee / Send Quotation',
      kind: 'quote',
    })
  }
  if (hasAllowedWorkflowAction(workflow, 'confirm_delivery')) {
    phase62Primary.push({
      action: 'confirm_delivery',
      label: 'Confirm Delivery Order',
      kind: 'confirm',
    })
  }
  if (hasAllowedWorkflowAction(workflow, 'confirm_pickup')) {
    phase62Primary.push({
      action: 'confirm_pickup',
      label: 'Confirm Order',
      kind: 'confirm',
    })
  }
  if (hasAllowedWorkflowAction(workflow, 'start_preparing')) {
    phase62Primary.push({
      action: 'start_preparing',
      label: 'Start Preparing',
      kind: 'confirm',
    })
  }
  if (hasAllowedWorkflowAction(workflow, 'ready_for_pickup')) {
    phase62Primary.push({
      action: 'ready_for_pickup',
      label: 'Mark Ready for Pickup',
      kind: 'confirm',
    })
  }

  const phase63Actions: AdminFulfillmentUiAction[] = []
  if (hasAllowedFulfillmentAction(fulfillment, 'complete_pickup')) {
    phase63Actions.push({
      action: 'complete_pickup',
      label: 'Record Payment & Complete Order',
      tone: 'primary',
    })
  }
  if (hasAllowedFulfillmentAction(fulfillment, 'dispatch_delivery')) {
    phase63Actions.push({
      action: 'dispatch_delivery',
      label: 'Dispatch Order',
      tone: 'primary',
    })
  }
  if (hasAllowedFulfillmentAction(fulfillment, 'complete_delivery')) {
    phase63Actions.push({
      action: 'complete_delivery',
      label: 'Confirm Delivery & Record Payment',
      tone: 'primary',
    })
  }
  if (hasAllowedFulfillmentAction(fulfillment, 'record_delivery_failure')) {
    phase63Actions.push({
      action: 'record_delivery_failure',
      label: 'Record Failed Delivery Attempt',
      tone: 'danger',
    })
  }
  if (hasAllowedFulfillmentAction(fulfillment, 'retry_delivery')) {
    phase63Actions.push({
      action: 'retry_delivery',
      label: 'Retry Delivery',
      tone: 'primary',
    })
  }
  if (hasAllowedFulfillmentAction(fulfillment, 'return_delivery')) {
    phase63Actions.push({
      action: 'return_delivery',
      label: 'Receive Returned Goods & Cancel',
      tone: 'danger',
    })
  }

  return {
    versionMismatch: false,
    blockedByReview: false,
    phase62Primary,
    phase63Actions,
    canCancel: hasAllowedWorkflowAction(workflow, 'cancel'),
  }
}

export function formatDeliveryStateLabel(state: DeliveryFulfillmentState): string {
  switch (state) {
    case 'not_applicable':
      return 'Store pickup'
    case 'not_dispatched':
      return 'Not yet dispatched'
    case 'in_transit':
      return 'In transit'
    case 'attempt_failed':
      return 'Delivery attempt failed'
    case 'delivered':
      return 'Delivered'
    case 'returned':
      return 'Returned to warehouse'
    case 'review_required':
      return 'Review required'
  }
}

/** Derives UI order status badge, showing Delivery Attempt Failed when out_for_delivery + attempt_failed. */
export function deriveOrderDisplayStatus(
  status: string,
  fulfillment: OrderFulfillmentState | null
): {
  label: string
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger'
} {
  const normalized = (fulfillment?.status ?? status).trim().toLowerCase()
  if (
    normalized === 'out_for_delivery' &&
    fulfillment?.delivery_state === 'attempt_failed'
  ) {
    return { label: 'Delivery attempt failed', tone: 'danger' }
  }

  switch (normalized) {
    case 'pending_confirmation':
      return { label: 'Pending confirmation', tone: 'warning' }
    case 'confirmed':
    case 'preparing':
    case 'ready_for_pickup':
    case 'out_for_delivery':
      return {
        label: normalized
          .split('_')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' '),
        tone: 'info',
      }
    case 'completed':
      return { label: 'Completed', tone: 'success' }
    case 'delivered':
      return { label: 'Delivered', tone: 'success' }
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' }
    default:
      return { label: normalized || 'Unknown', tone: 'neutral' }
  }
}

/** Derives truthful payment status from actual backend fulfillment records only. */
export function derivePaymentSummaryDisplay(
  fulfillment: OrderFulfillmentState | null,
  orderStatus: string
): {
  label: string
  tone: 'neutral' | 'warning' | 'success'
  confirmedPayment: OrderFulfillmentPayment | null
} {
  if (fulfillment?.payment_review_required) {
    return {
      label: 'Payment review required',
      tone: 'warning',
      confirmedPayment: null,
    }
  }

  const confirmedPayment =
    fulfillment?.payments.find(
      (p) => p.payment_status.trim().toLowerCase() === 'confirmed'
    ) ?? null

  if (confirmedPayment) {
    return { label: 'Paid', tone: 'success', confirmedPayment }
  }

  const normalized = (fulfillment?.status ?? orderStatus).trim().toLowerCase()
  if (normalized === 'cancelled') {
    return {
      label: 'Not paid (Order cancelled)',
      tone: 'neutral',
      confirmedPayment: null,
    }
  }

  return { label: 'Awaiting payment', tone: 'neutral', confirmedPayment: null }
}

/** Bounds customer order-list fulfillment previews to active/completed orders needing delivery/payment badges. */
export function selectOrdersForFulfillmentPreview(
  orders: readonly { id: string; status: string }[],
  maxCount: number = 10
): string[] {
  const prioritizedStatuses = new Set([
    'out_for_delivery',
    'ready_for_pickup',
    'preparing',
    'completed',
    'delivered',
  ])

  const ids: string[] = []
  for (const order of orders) {
    if (!prioritizedStatuses.has(order.status.trim().toLowerCase())) continue
    if (!isValidCustomerUuid(order.id)) continue
    ids.push(order.id.trim().toLowerCase())
    if (ids.length >= Math.max(0, maxCount)) break
  }
  return ids
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

/** Maps Phase 6.3 backend errors cleanly without exposing raw SQL diagnostics. */
export function classifyFulfillmentError(
  error: unknown
): ClassifiedFulfillmentError {
  const errObj = isRecord(error) ? error : {}
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : ''
  const rawCode = typeof errObj.code === 'string' ? errObj.code.trim() : ''
  const gfhCode =
    extractGfhCode(rawMessage) || (rawCode.startsWith('GFH_') ? rawCode : '')

  switch (gfhCode) {
    case 'GFH_AUTH_REQUIRED':
      return {
        code: 'GFH_AUTH_REQUIRED',
        requiresAuthRecheck: true,
        userMessage: 'Your session is invalid or expired. Please sign in again.',
      }
    case 'GFH_WORKFLOW_ACCESS_DENIED':
      return {
        code: 'GFH_WORKFLOW_ACCESS_DENIED',
        requiresAuthRecheck: true,
        userMessage: 'This account is not authorized to perform fulfillment actions.',
      }
    case 'GFH_ORDER_NOT_FOUND':
      return {
        code: 'GFH_ORDER_NOT_FOUND',
        isNotFound: true,
        userMessage: 'The requested order is missing or inaccessible.',
      }
    case 'GFH_INVALID_FULFILLMENT_REQUEST':
      return {
        code: 'GFH_INVALID_FULFILLMENT_REQUEST',
        shouldRefresh: true,
        userMessage:
          'Invalid fulfillment action parameters. Please refresh the order and try again.',
      }
    case 'GFH_INVALID_CASH_AMOUNT':
      return {
        code: 'GFH_INVALID_CASH_AMOUNT',
        userMessage:
          'Enter a valid positive cash amount with at most two decimal places.',
      }
    case 'GFH_CASH_AMOUNT_MISMATCH':
      return {
        code: 'GFH_CASH_AMOUNT_MISMATCH',
        shouldRefresh: true,
        userMessage:
          'Submitted cash amount did not match the exact order payable total. The latest order total has been loaded.',
      }
    case 'GFH_INVALID_FULFILLMENT_REASON':
      return {
        code: 'GFH_INVALID_FULFILLMENT_REASON',
        userMessage:
          'Enter a valid single-line reason (maximum 500 characters, without control characters).',
      }
    case 'GFH_INVALID_ORDER_TRANSITION':
      return {
        code: 'GFH_INVALID_ORDER_TRANSITION',
        shouldRefresh: true,
        userMessage:
          'The current order state does not allow this fulfillment action. Order details have been refreshed.',
      }
    case 'GFH_WORKFLOW_CHANGED':
      return {
        code: 'GFH_WORKFLOW_CHANGED',
        shouldRefresh: true,
        userMessage:
          'Another action changed this order. The latest order, workflow, and fulfillment states have been reloaded—please review before continuing.',
      }
    case 'GFH_WORKFLOW_REQUEST_CONFLICT':
      return {
        code: 'GFH_WORKFLOW_REQUEST_CONFLICT',
        isConflictStop: true,
        shouldRefresh: true,
        userMessage:
          'This request ID was already used with different action parameters. Stopped—review the refreshed order state.',
      }
    case 'GFH_RESERVED_STOCK_EXPIRED':
      return {
        code: 'GFH_RESERVED_STOCK_EXPIRED',
        shouldRefresh: true,
        userMessage:
          'Reserved stock batches have expired. Dispatch and completion are blocked; pre-dispatch cancellation remains available if supported.',
      }
    case 'GFH_TRANSIT_STOCK_EXPIRED':
      return {
        code: 'GFH_TRANSIT_STOCK_EXPIRED',
        shouldRefresh: true,
        userMessage:
          'In-transit stock batches have expired. Delivery completion and retry are blocked; record delivery failure or complete verified physical return as permitted.',
      }
    case 'GFH_INVENTORY_INCONSISTENT':
      return {
        code: 'GFH_INVENTORY_INCONSISTENT',
        shouldRefresh: true,
        userMessage:
          'Inventory reconciliation is required for this order. Fulfillment mutations are blocked.',
      }
    case 'GFH_PAYMENT_REVIEW_REQUIRED':
      return {
        code: 'GFH_PAYMENT_REVIEW_REQUIRED',
        shouldRefresh: true,
        userMessage:
          'Payment records require administrative review before fulfillment mutations can continue.',
      }
    default:
      break
  }

  const lowerMsg = rawMessage.toLowerCase()
  if (
    rawCode === 'PGRST202' ||
    rawCode === '42883' ||
    lowerMsg.includes('could not find the function')
  ) {
    return {
      code: 'RPC_UNAVAILABLE',
      userMessage:
        'Order fulfillment services are currently unavailable on the backend.',
    }
  }

  return {
    code: 'NETWORK_UNCERTAIN',
    isUncertain: true,
    userMessage:
      'We could not confirm whether your fulfillment action completed. Please refresh order state or retry the exact same request.',
  }
}
