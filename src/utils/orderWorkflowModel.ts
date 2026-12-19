import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'

export const MAX_ORDER_TOTAL_PHP = 9_999_999_999.99
const MAX_ORDER_TOTAL_CENTS = 999_999_999_999
export const MAX_CANCELLATION_REASON_LENGTH = 500
export const QUOTE_VALIDITY_HOURS = 48

export type WorkflowFulfillmentMethod = 'pickup' | 'delivery'

export type DeliveryQuoteState =
  | 'awaiting_acceptance'
  | 'accepted'
  | 'expired'
  | 'closed'

export type WorkflowActionName =
  | 'quote_delivery'
  | 'confirm_pickup'
  | 'confirm_delivery'
  | 'start_preparing'
  | 'ready_for_pickup'
  | 'cancel'
  | 'accept_delivery_quote'

export type OrderWorkflowQuote = {
  id: string
  fee: number
  quoted_total: number
  quoted_at: string
  expires_at: string
  state: DeliveryQuoteState
}

export type OrderWorkflowState = {
  order_id: string
  version: number
  status: string
  fulfillment_method: WorkflowFulfillmentMethod
  subtotal: number
  delivery_fee: number | null
  total: number | null
  updated_at: string
  quote: OrderWorkflowQuote | null
  cancellation_reason: string | null
  reservation_expired: boolean
  payment_review_required: boolean
  allowed_actions: string[]
}

export type AdvanceOrderWorkflowParams = {
  p_order_id: string
  p_request_id: string
  p_expected_version: number
  p_action: WorkflowActionName
  p_delivery_fee: number | null
  p_quote_id: string | null
  p_reason: string | null
}

export type AdvanceOrderWorkflowResponse = {
  replayed: boolean
  event_id: string
  applied_version: number
  action: string
  workflow: OrderWorkflowState
}

export type FrozenWorkflowSubmission = {
  orderId: string
  ownerId: string
  requestId: string
  expectedVersion: number
  action: WorkflowActionName
  deliveryFee: number | null
  quoteId: string | null
  reason: string | null
  payload: AdvanceOrderWorkflowParams
}

export type WorkflowErrorCode =
  | 'GFH_AUTH_REQUIRED'
  | 'GFH_WORKFLOW_ACCESS_DENIED'
  | 'GFH_ORDER_NOT_FOUND'
  | 'GFH_INVALID_WORKFLOW_REQUEST'
  | 'GFH_INVALID_DELIVERY_FEE'
  | 'GFH_INVALID_CANCELLATION_REASON'
  | 'GFH_INVALID_ORDER_TRANSITION'
  | 'GFH_WORKFLOW_CHANGED'
  | 'GFH_WORKFLOW_REQUEST_CONFLICT'
  | 'GFH_QUOTE_CHANGED'
  | 'GFH_QUOTE_EXPIRED'
  | 'GFH_QUOTE_REQUIRED'
  | 'GFH_RESERVED_STOCK_EXPIRED'
  | 'GFH_INVENTORY_INCONSISTENT'
  | 'GFH_PAYMENT_REVIEW_REQUIRED'
  | 'RPC_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'NETWORK_UNCERTAIN'

export type ClassifiedWorkflowError = {
  code: WorkflowErrorCode
  userMessage: string
  requiresAuthRecheck?: boolean
  shouldRefreshWorkflow?: boolean
  isUncertain?: boolean
  isConflictStop?: boolean
  isQuoteChanged?: boolean
  isNotFound?: boolean
}

export type AdminPrimaryWorkflowAction = {
  action: Exclude<WorkflowActionName, 'accept_delivery_quote' | 'cancel'>
  label: string
  kind: 'quote' | 'confirm'
}

export type AdminPhase62ActionPlan = {
  primaryActions: AdminPrimaryWorkflowAction[]
  canCancel: boolean
  disabledPhase63Actions: readonly {
    id: string
    label: string
    reason: string
  }[]
}

export type QuotationBadgeInfo = {
  label: string
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger'
}

const PHASE63_DISABLED_ACTIONS = [
  {
    id: 'dispatch_order',
    label: 'Dispatch Order',
    reason: 'Dispatch transitions are unavailable until Phase 6.3.',
  },
  {
    id: 'complete_order',
    label: 'Complete Order',
    reason: 'Order completion is unavailable until Phase 6.3.',
  },
  {
    id: 'record_cash_payment',
    label: 'Record Cash Payment',
    reason: 'Cash payment recording is unavailable until Phase 6.3.',
  },
] as const

const FEE_INPUT_REGEX = /^\d+(?:\.\d{1,2})?$/

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableStr(value: unknown): string | null {
  const trimmed = str(value)
  return trimmed.length > 0 ? trimmed : null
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

/** Generates a single stable RFC4122 v4 UUID for an intentional workflow action submission. */
export function generateWorkflowRequestId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID().toLowerCase()
  }

  const bytes = new Uint8Array(16)
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`
}

/** Returns true if value contains ASCII control characters (0x00-0x1F or 0x7F). */
export function hasWorkflowControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) {
      return true
    }
  }
  return false
}

/** Validates a nonnegative delivery fee (up to 2 decimal places, 0 allowed) and total cap. */
export function validateDeliveryFeeInput(
  raw: string | number,
  subtotal: number
):
  | { ok: true; fee: number; proposedTotal: number }
  | { ok: false; message: string } {
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    return { ok: false, message: 'Order merchandise subtotal is invalid.' }
  }

  const normalizedText =
    typeof raw === 'number' ? (Number.isFinite(raw) ? String(raw) : '') : raw.trim()

  if (!normalizedText || !FEE_INPUT_REGEX.test(normalizedText)) {
    return {
      ok: false,
      message:
        'Enter a valid delivery fee (0 or higher, with at most two decimal places).',
    }
  }

  const parts = normalizedText.split('.')
  const whole = Number(parts[0])
  const cents = Number((parts[1] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(cents)) {
    return {
      ok: false,
      message: 'Enter a valid delivery fee amount.',
    }
  }

  const feeCents = whole * 100 + cents
  const subtotalCents = Math.round(subtotal * 100)
  const proposedTotalCents = subtotalCents + feeCents

  if (
    !Number.isSafeInteger(proposedTotalCents) ||
    proposedTotalCents > MAX_ORDER_TOTAL_CENTS
  ) {
    return {
      ok: false,
      message:
        'Subtotal plus delivery fee cannot exceed ₱9,999,999,999.99.',
    }
  }

  return {
    ok: true,
    fee: feeCents / 100,
    proposedTotal: proposedTotalCents / 100,
  }
}

/** Validates a required non-empty cancellation reason <= 500 chars with no control characters. */
export function validateCancellationReason(
  raw: string
): { ok: true; reason: string } | { ok: false; message: string } {
  if (hasWorkflowControlCharacters(raw)) {
    return {
      ok: false,
      message:
        'Cancellation reason cannot contain line breaks or control characters.',
    }
  }

  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      ok: false,
      message: 'Please enter a cancellation reason.',
    }
  }

  if (trimmed.length > MAX_CANCELLATION_REASON_LENGTH) {
    return {
      ok: false,
      message: `Cancellation reason must be ${MAX_CANCELLATION_REASON_LENGTH} characters or fewer.`,
    }
  }

  return { ok: true, reason: trimmed }
}

function parseQuote(raw: unknown): OrderWorkflowQuote | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const fee = nonNegNum(raw.fee)
  const quoted_total = nonNegNum(raw.quoted_total)
  const quoted_at = str(raw.quoted_at)
  const expires_at = str(raw.expires_at)
  const state = str(raw.state)

  if (
    !isValidCustomerUuid(id) ||
    fee === null ||
    quoted_total === null ||
    !quoted_at ||
    !expires_at ||
    (state !== 'awaiting_acceptance' &&
      state !== 'accepted' &&
      state !== 'expired' &&
      state !== 'closed')
  ) {
    return null
  }

  return { id, fee, quoted_total, quoted_at, expires_at, state }
}

/** Strictly parses the get_order_workflow RPC payload. */
export function parseOrderWorkflowState(raw: unknown): OrderWorkflowState | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  const order_id = str(root.order_id).toLowerCase()
  const version = nonNegInt(root.version)
  const status = str(root.status)
  const fulfillment_method = str(root.fulfillment_method)
  const subtotal = nonNegNum(root.subtotal)
  const delivery_fee =
    root.delivery_fee === null || root.delivery_fee === undefined
      ? null
      : nonNegNum(root.delivery_fee)
  const total =
    root.total === null || root.total === undefined ? null : nonNegNum(root.total)
  const updated_at = str(root.updated_at)

  if (
    !isValidCustomerUuid(order_id) ||
    version === null ||
    !status ||
    (fulfillment_method !== 'pickup' && fulfillment_method !== 'delivery') ||
    subtotal === null ||
    (root.delivery_fee !== null &&
      root.delivery_fee !== undefined &&
      delivery_fee === null) ||
    (root.total !== null && root.total !== undefined && total === null) ||
    !updated_at ||
    typeof root.reservation_expired !== 'boolean' ||
    typeof root.payment_review_required !== 'boolean' ||
    !Array.isArray(root.allowed_actions)
  ) {
    return null
  }

  let quote: OrderWorkflowQuote | null = null
  if (root.quote !== null && root.quote !== undefined) {
    quote = parseQuote(root.quote)
    if (!quote) return null
  }

  const allowed_actions: string[] = []
  for (const item of root.allowed_actions) {
    if (typeof item !== 'string') return null
    const cleaned = item.trim()
    if (cleaned) allowed_actions.push(cleaned)
  }

  return {
    order_id,
    version,
    status,
    fulfillment_method,
    subtotal,
    delivery_fee,
    total,
    updated_at,
    quote,
    cancellation_reason: nullableStr(root.cancellation_reason),
    reservation_expired: root.reservation_expired,
    payment_review_required: root.payment_review_required,
    allowed_actions,
  }
}

/** Strictly parses the advance_order_workflow RPC response receipt + latest workflow state. */
export function parseAdvanceOrderWorkflowResponse(
  raw: unknown
): AdvanceOrderWorkflowResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  if (typeof root.replayed !== 'boolean') return null
  const event_id = str(root.event_id).toLowerCase()
  const applied_version = nonNegInt(root.applied_version)
  const action = str(root.action)
  const workflow = parseOrderWorkflowState(root.workflow)

  if (!event_id || applied_version === null || !action || !workflow) {
    return null
  }

  return {
    replayed: root.replayed,
    event_id,
    applied_version,
    action,
    workflow,
  }
}

/** Creates an immutable request submission object with one stable requestId and exact parameters. */
export function createFrozenWorkflowSubmission(params: {
  orderId: string
  ownerId: string
  expectedVersion: number
  action: WorkflowActionName
  deliveryFee?: number | null
  quoteId?: string | null
  reason?: string | null
  requestId?: string
}): FrozenWorkflowSubmission {
  const normalizedOrderId = params.orderId.trim().toLowerCase()
  const normalizedOwnerId = params.ownerId.trim().toLowerCase()
  if (!isValidCustomerUuid(normalizedOrderId) || !isValidCustomerUuid(normalizedOwnerId)) {
    throw new Error('Valid order and account UUIDs are required.')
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

  const deliveryFee =
    params.action === 'quote_delivery' ? (params.deliveryFee ?? null) : null
  const quoteId =
    params.action === 'accept_delivery_quote' && params.quoteId
      ? params.quoteId.trim().toLowerCase()
      : null
  const reason = params.action === 'cancel' ? (params.reason ?? null) : null

  return {
    orderId: normalizedOrderId,
    ownerId: normalizedOwnerId,
    requestId,
    expectedVersion: params.expectedVersion,
    action: params.action,
    deliveryFee,
    quoteId,
    reason,
    payload: {
      p_order_id: normalizedOrderId,
      p_request_id: requestId,
      p_expected_version: params.expectedVersion,
      p_action: params.action,
      p_delivery_fee: deliveryFee,
      p_quote_id: quoteId,
      p_reason: reason,
    },
  }
}

/** Authoritative frontend gating based on backend allowed_actions + safety flags. */
export function hasAllowedWorkflowAction(
  workflow: OrderWorkflowState | null,
  action: WorkflowActionName
): boolean {
  if (!workflow) return false
  if (workflow.payment_review_required) return false
  if (workflow.reservation_expired && action !== 'cancel') return false
  return workflow.allowed_actions.includes(action)
}

/** Builds available Phase 6.2 administrator actions while keeping Phase 6.3 actions disabled. */
export function getAdminPhase62ActionPlan(
  workflow: OrderWorkflowState | null
): AdminPhase62ActionPlan {
  if (!workflow) {
    return {
      primaryActions: [],
      canCancel: false,
      disabledPhase63Actions: PHASE63_DISABLED_ACTIONS,
    }
  }

  const primaryActions: AdminPrimaryWorkflowAction[] = []

  if (hasAllowedWorkflowAction(workflow, 'quote_delivery')) {
    primaryActions.push({
      action: 'quote_delivery',
      label: workflow.quote
        ? 'Revise Quotation'
        : 'Set Delivery Fee / Send Quotation',
      kind: 'quote',
    })
  }

  if (hasAllowedWorkflowAction(workflow, 'confirm_delivery')) {
    primaryActions.push({
      action: 'confirm_delivery',
      label: 'Confirm Delivery Order',
      kind: 'confirm',
    })
  }
  if (hasAllowedWorkflowAction(workflow, 'confirm_pickup')) {
    primaryActions.push({
      action: 'confirm_pickup',
      label: 'Confirm Order',
      kind: 'confirm',
    })
  }

  if (hasAllowedWorkflowAction(workflow, 'start_preparing')) {
    primaryActions.push({
      action: 'start_preparing',
      label: 'Start Preparing',
      kind: 'confirm',
    })
  }

  if (hasAllowedWorkflowAction(workflow, 'ready_for_pickup')) {
    primaryActions.push({
      action: 'ready_for_pickup',
      label: 'Mark Ready for Pickup',
      kind: 'confirm',
    })
  }

  return {
    primaryActions,
    canCancel: hasAllowedWorkflowAction(workflow, 'cancel'),
    disabledPhase63Actions: PHASE63_DISABLED_ACTIONS,
  }
}

/** Derives truthful quotation labels ONLY from loaded get_order_workflow state. */
export function deriveQuotationBadge(
  workflow: OrderWorkflowState | null,
  audience: 'admin' | 'customer'
): QuotationBadgeInfo | null {
  if (!workflow || workflow.fulfillment_method !== 'delivery') {
    return null
  }

  const normalizedStatus = workflow.status.trim().toLowerCase()
  if (normalizedStatus === 'cancelled') {
    return null
  }

  if (workflow.quote) {
    switch (workflow.quote.state) {
      case 'awaiting_acceptance':
        return {
          label:
            audience === 'customer'
              ? 'Delivery quotation awaiting your approval'
              : 'Awaiting customer approval',
          tone: 'warning',
        }
      case 'expired':
        return { label: 'Quotation expired', tone: 'danger' }
      case 'accepted':
        return { label: 'Confirmed quotation', tone: 'success' }
      case 'closed':
        return { label: 'Quotation closed', tone: 'neutral' }
    }
  }

  if (normalizedStatus === 'pending_confirmation' && workflow.delivery_fee === null) {
    return { label: 'Awaiting delivery quotation', tone: 'info' }
  }

  return null
}

/** Guards workflow fetches and mutations against account changes, order switches, and stale responses. */
export function isSafeWorkflowContext(
  activeOwnerId: string | null,
  expectedOwnerId: string,
  activeOrderId: string | null,
  expectedOrderId: string,
  activeSeq: number,
  requestSeq: number
): boolean {
  if (!activeOwnerId || !activeOrderId) return false
  return (
    activeOwnerId.trim().toLowerCase() === expectedOwnerId.trim().toLowerCase() &&
    activeOrderId.trim().toLowerCase() === expectedOrderId.trim().toLowerCase() &&
    activeSeq === requestSeq
  )
}

/** Bounds customer order-list workflow previews to active pending orders (delivery first). */
export function selectPendingOrdersForWorkflowPreview(
  orders: readonly { id: string; status: string; fulfillmentMethod: string }[],
  maxCount: number = 10
): string[] {
  const pendingDelivery: string[] = []
  const pendingOther: string[] = []

  for (const order of orders) {
    if (order.status.trim().toLowerCase() !== 'pending_confirmation') continue
    if (!isValidCustomerUuid(order.id)) continue
    const id = order.id.trim().toLowerCase()
    if (order.fulfillmentMethod.trim().toLowerCase() === 'delivery') {
      pendingDelivery.push(id)
    } else {
      pendingOther.push(id)
    }
  }

  return [...pendingDelivery, ...pendingOther].slice(0, Math.max(0, maxCount))
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

/** Maps backend workflow GFH_* errors into safe, actionable user messages without raw SQL. */
export function classifyWorkflowError(error: unknown): ClassifiedWorkflowError {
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
        userMessage: 'This account is not authorized to perform this order action.',
      }
    case 'GFH_ORDER_NOT_FOUND':
      return {
        code: 'GFH_ORDER_NOT_FOUND',
        isNotFound: true,
        userMessage: 'This order is missing or inaccessible for your account.',
      }
    case 'GFH_INVALID_WORKFLOW_REQUEST':
      return {
        code: 'GFH_INVALID_WORKFLOW_REQUEST',
        shouldRefreshWorkflow: true,
        userMessage: 'Invalid order workflow action parameters. Please refresh and try again.',
      }
    case 'GFH_INVALID_DELIVERY_FEE':
      return {
        code: 'GFH_INVALID_DELIVERY_FEE',
        userMessage:
          'Enter a valid non-negative delivery fee (with up to two decimal places).',
      }
    case 'GFH_INVALID_CANCELLATION_REASON':
      return {
        code: 'GFH_INVALID_CANCELLATION_REASON',
        userMessage:
          'Enter a valid cancellation reason (maximum 500 characters, without control characters).',
      }
    case 'GFH_INVALID_ORDER_TRANSITION':
      return {
        code: 'GFH_INVALID_ORDER_TRANSITION',
        shouldRefreshWorkflow: true,
        userMessage:
          'The current order status does not allow this action. Order details have been refreshed.',
      }
    case 'GFH_WORKFLOW_CHANGED':
      return {
        code: 'GFH_WORKFLOW_CHANGED',
        shouldRefreshWorkflow: true,
        userMessage:
          'Another action updated this order. The latest order details have been loaded—please review before submitting again.',
      }
    case 'GFH_WORKFLOW_REQUEST_CONFLICT':
      return {
        code: 'GFH_WORKFLOW_REQUEST_CONFLICT',
        isConflictStop: true,
        shouldRefreshWorkflow: true,
        userMessage:
          'This request reference was already used with different action parameters. Submission stopped—please review the refreshed order state.',
      }
    case 'GFH_QUOTE_CHANGED':
      return {
        code: 'GFH_QUOTE_CHANGED',
        isQuoteChanged: true,
        shouldRefreshWorkflow: true,
        userMessage:
          'Your previous quotation is outdated because a newer delivery quotation is now available. Please review the updated total and confirm again.',
      }
    case 'GFH_QUOTE_EXPIRED':
      return {
        code: 'GFH_QUOTE_EXPIRED',
        shouldRefreshWorkflow: true,
        userMessage:
          'This delivery quotation has expired. The administrator must issue another quotation.',
      }
    case 'GFH_QUOTE_REQUIRED':
      return {
        code: 'GFH_QUOTE_REQUIRED',
        shouldRefreshWorkflow: true,
        userMessage:
          'A valid accepted delivery quotation is required before advancing this delivery order.',
      }
    case 'GFH_RESERVED_STOCK_EXPIRED':
      return {
        code: 'GFH_RESERVED_STOCK_EXPIRED',
        shouldRefreshWorkflow: true,
        userMessage:
          'Reserved stock batches for this order have expired. Normal order advancement is blocked.',
      }
    case 'GFH_INVENTORY_INCONSISTENT':
      return {
        code: 'GFH_INVENTORY_INCONSISTENT',
        shouldRefreshWorkflow: true,
        userMessage:
          'Inventory consistency check flagged this order. Processing has stopped—review stock allocations before retrying.',
      }
    case 'GFH_PAYMENT_REVIEW_REQUIRED':
      return {
        code: 'GFH_PAYMENT_REVIEW_REQUIRED',
        shouldRefreshWorkflow: true,
        userMessage:
          'Financial records for this order require review before workflow updates can continue.',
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
        'Order workflow processing is currently unavailable on the backend.',
    }
  }

  return {
    code: 'NETWORK_UNCERTAIN',
    isUncertain: true,
    userMessage:
      'We could not confirm whether your request completed. You can safely check the latest order state or retry the exact same request.',
  }
}
