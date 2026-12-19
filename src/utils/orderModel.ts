import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'

export type FulfillmentMethod = 'pickup' | 'delivery'
export type PaymentMethod = 'cash_on_pickup' | 'cash_on_delivery'

export type DeliveryAddressSnapshot = {
  recipient_name: string
  phone: string
  province: string
  city: string
  barangay: string
  street: string
  zip_code: string
  landmark: string | null
}

export type PlaceOrderItemInput = {
  selling_unit_id: string
  quantity: number
  expected_unit_price: string
}

export type PlaceOrderRpcPayload = {
  p_request_id: string
  p_items: PlaceOrderItemInput[]
  p_fulfillment_method: FulfillmentMethod
  p_payment_method: PaymentMethod
  p_delivery_address: (DeliveryAddressSnapshot & {
    area_code?: string
    expected_delivery_fee?: number
  }) | null
  p_notes: string | null
  p_address_id: string | null
}

export type CustomerOrderItem = {
  id: string
  orderId: string
  variantId: string
  sellingUnitId: string
  productName: string
  brandName: string
  variantName: string
  sizeLabel: string
  unitName: string
  piecesPerUnit: number
  quantity: number
  unitPrice: number
  totalPieces: number
  lineTotal: number
  createdAt: string
}

export type CustomerOrderStatusHistoryEntry = {
  id: string
  orderId: string
  status: string
  createdAt: string
}

export type CustomerOrder = {
  id: string
  orderNumber: string
  customerId: string
  customerName: string
  email: string
  phone: string
  fulfillmentMethod: FulfillmentMethod
  deliveryAddress: string | null
  deliveryAddressSnapshot: DeliveryAddressSnapshot | null
  paymentMethod: PaymentMethod
  status: string
  subtotal: number
  deliveryFee: number | null
  total: number | null
  notes: string | null
  createdAt: string
  updatedAt: string
  items: CustomerOrderItem[]
  statusHistory: CustomerOrderStatusHistoryEntry[]
  replayed?: boolean
}

export type SupabaseSavedAddress = {
  id: string
  customerId: string
  label: string
  recipientName: string
  phone: string
  province: string
  city: string
  barangay: string
  street: string
  zipCode: string
  landmark: string
  isDefault: boolean
}

export type OrderErrorDisposition =
  | 'definitive_reject'
  | 'preserve_retry'
  | 'idempotency_conflict'

export type ClassifiedOrderError = {
  code: string
  disposition: OrderErrorDisposition
  userMessage: string
  refreshCatalog?: boolean
  requiresAuthRecheck?: boolean
  requiresProfileCompletion?: boolean
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableText(value: unknown): string | null {
  const trimmed = text(value)
  return trimmed.length > 0 ? trimmed : null
}

function parseFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : null
}

function parsePositiveInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(num) && num >= 1 ? num : null
}

export function formatExpectedUnitPrice(price: number): string {
  if (!Number.isFinite(price) || price < 0) {
    throw new Error('Invalid unit price.')
  }
  return price.toFixed(2)
}

export function parseDeliveryAddressSnapshot(
  raw: unknown
): DeliveryAddressSnapshot | null {
  if (!isRecord(raw)) return null
  const recipient_name = text(raw.recipient_name)
  const phone = text(raw.phone)
  const province = text(raw.province)
  const city = text(raw.city)
  const barangay = text(raw.barangay)
  const street = text(raw.street)
  const zip_code = text(raw.zip_code)
  const landmark = nullableText(raw.landmark)

  if (
    !recipient_name ||
    !phone ||
    !province ||
    !city ||
    !barangay ||
    !street ||
    !zip_code
  ) {
    return null
  }

  return {
    recipient_name,
    phone,
    province,
    city,
    barangay,
    street,
    zip_code,
    landmark,
  }
}

export function mapOrderItemRow(raw: unknown): CustomerOrderItem | null {
  if (!isRecord(raw)) return null

  const id = text(raw.id)
  const orderId = text(raw.order_id)
  const variantId = text(raw.variant_id)
  const sellingUnitId = text(raw.selling_unit_id)
  const productName = text(raw.product_name)
  const brandName = text(raw.brand_name)
  const variantName = text(raw.variant_name)
  const sizeLabel = text(raw.size_label)
  const unitName = text(raw.unit_name)
  const piecesPerUnit = parsePositiveInt(raw.pieces_per_unit)
  const quantity = parsePositiveInt(raw.quantity)
  const unitPrice = parseFiniteNumber(raw.unit_price)
  const totalPieces = parsePositiveInt(raw.total_pieces)
  const lineTotal = parseFiniteNumber(raw.line_total)
  const createdAt = text(raw.created_at)

  if (
    !isValidCustomerUuid(id) ||
    !isValidCustomerUuid(orderId) ||
    !isValidCustomerUuid(variantId) ||
    !isValidCustomerUuid(sellingUnitId) ||
    !productName ||
    !unitName ||
    piecesPerUnit === null ||
    quantity === null ||
    unitPrice === null ||
    unitPrice < 0 ||
    totalPieces === null ||
    lineTotal === null ||
    lineTotal < 0 ||
    !createdAt
  ) {
    return null
  }

  return {
    id: id.toLowerCase(),
    orderId: orderId.toLowerCase(),
    variantId: variantId.toLowerCase(),
    sellingUnitId: sellingUnitId.toLowerCase(),
    productName,
    brandName,
    variantName,
    sizeLabel,
    unitName,
    piecesPerUnit,
    quantity,
    unitPrice,
    totalPieces,
    lineTotal,
    createdAt,
  }
}

export function mapStatusHistoryRow(
  raw: unknown
): CustomerOrderStatusHistoryEntry | null {
  if (!isRecord(raw)) return null
  const id = text(raw.id)
  const orderId = text(raw.order_id)
  const status = text(raw.status)
  const createdAt = text(raw.created_at)

  if (
    !isValidCustomerUuid(id) ||
    !isValidCustomerUuid(orderId) ||
    !status ||
    !createdAt
  ) {
    return null
  }

  return {
    id: id.toLowerCase(),
    orderId: orderId.toLowerCase(),
    status,
    createdAt,
  }
}

export function mapOrderRowToCustomerOrder(
  orderRow: unknown,
  itemRows: unknown[],
  historyRows: unknown[],
  expectedCustomerId: string,
  replayed?: boolean
): CustomerOrder | null {
  if (!isRecord(orderRow) || !isValidCustomerUuid(expectedCustomerId)) {
    return null
  }

  const normalizedExpectedId = expectedCustomerId.trim().toLowerCase()
  const id = text(orderRow.id).toLowerCase()
  const orderNumber = text(orderRow.order_number)
  const customerId = text(orderRow.customer_id).toLowerCase()
  const customerName = text(orderRow.customer_name)
  const email = text(orderRow.email)
  const phone = text(orderRow.phone)
  const fulfillmentRaw = text(orderRow.fulfillment_method)
  const paymentRaw = text(orderRow.payment_method)
  const status = text(orderRow.status)
  const subtotal = parseFiniteNumber(orderRow.subtotal)
  const createdAt = text(orderRow.created_at)
  const updatedAt = text(orderRow.updated_at) || createdAt

  if (
    !isValidCustomerUuid(id) ||
    !orderNumber ||
    customerId !== normalizedExpectedId ||
    !customerName ||
    !email ||
    !phone ||
    (fulfillmentRaw !== 'pickup' && fulfillmentRaw !== 'delivery') ||
    (paymentRaw !== 'cash_on_pickup' && paymentRaw !== 'cash_on_delivery') ||
    !status ||
    subtotal === null ||
    subtotal < 0 ||
    !createdAt
  ) {
    return null
  }

  // Never coerce null delivery_fee or null total to 0.
  const deliveryFee =
    orderRow.delivery_fee === null || orderRow.delivery_fee === undefined
      ? null
      : parseFiniteNumber(orderRow.delivery_fee)
  if (
    orderRow.delivery_fee !== null &&
    orderRow.delivery_fee !== undefined &&
    (deliveryFee === null || deliveryFee < 0)
  ) {
    return null
  }

  const total =
    orderRow.total === null || orderRow.total === undefined
      ? null
      : parseFiniteNumber(orderRow.total)
  if (
    orderRow.total !== null &&
    orderRow.total !== undefined &&
    (total === null || total < 0)
  ) {
    return null
  }

  const items: CustomerOrderItem[] = []
  for (const row of itemRows) {
    const mapped = mapOrderItemRow(row)
    if (mapped && mapped.orderId === id) {
      items.push(mapped)
    }
  }

  const statusHistory: CustomerOrderStatusHistoryEntry[] = []
  for (const row of historyRows) {
    const mapped = mapStatusHistoryRow(row)
    if (mapped && mapped.orderId === id) {
      statusHistory.push(mapped)
    }
  }
  statusHistory.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))

  return {
    id,
    orderNumber,
    customerId,
    customerName,
    email,
    phone,
    fulfillmentMethod: fulfillmentRaw,
    deliveryAddress: nullableText(orderRow.delivery_address),
    deliveryAddressSnapshot: parseDeliveryAddressSnapshot(
      orderRow.delivery_address_snapshot
    ),
    paymentMethod: paymentRaw,
    status,
    subtotal,
    deliveryFee,
    total,
    notes: nullableText(orderRow.notes),
    createdAt,
    updatedAt,
    items,
    statusHistory,
    ...(typeof replayed === 'boolean' ? { replayed } : {}),
  }
}

export function parseCustomerOrderResponse(
  raw: unknown,
  expectedCustomerId: string
): CustomerOrder | null {
  if (!isRecord(raw)) return null
  if (!isRecord(raw.order) || !Array.isArray(raw.items)) return null

  const historyRows = Array.isArray(raw.status_history) ? raw.status_history : []
  const replayed = typeof raw.replayed === 'boolean' ? raw.replayed : undefined
  const order = mapOrderRowToCustomerOrder(
    raw.order,
    raw.items,
    historyRows,
    expectedCustomerId,
    replayed
  )

  if (!order || order.items.length === 0) {
    return null
  }

  return order
}

export function parseOrderByRequestResponse(
  raw: unknown,
  expectedCustomerId: string
): { found: false } | { found: true; order: CustomerOrder } | null {
  if (!isRecord(raw) || typeof raw.found !== 'boolean') return null

  if (raw.found === false) {
    return { found: false }
  }

  const order = parseCustomerOrderResponse(raw, expectedCustomerId)
  if (!order) return null

  return { found: true, order }
}

export function mapSupabaseSavedAddress(
  raw: unknown,
  expectedCustomerId: string
): SupabaseSavedAddress | null {
  if (!isRecord(raw) || !isValidCustomerUuid(expectedCustomerId)) {
    return null
  }

  const normalizedExpected = expectedCustomerId.trim().toLowerCase()
  const id = text(raw.id).toLowerCase()
  const ownerId = (text(raw.customer_id) || text(raw.user_id)).toLowerCase()

  if (!isValidCustomerUuid(id) || ownerId !== normalizedExpected) {
    return null
  }

  const label = text(raw.label) || 'Saved address'
  const recipientName = text(raw.recipient_name) || text(raw.recipient)
  const phone = text(raw.phone)
  const province = text(raw.province)
  const city = text(raw.city)
  const barangay = text(raw.barangay)
  const street = text(raw.street)
  const zipCode = text(raw.zip_code) || text(raw.zipCode)
  const landmark = text(raw.landmark)
  const isDefault = Boolean(raw.is_default)

  if (!province || !city || !barangay || !street || !zipCode) {
    return null
  }

  return {
    id,
    customerId: ownerId,
    label,
    recipientName,
    phone,
    province,
    city,
    barangay,
    street,
    zipCode,
    landmark,
    isDefault,
  }
}

export function isSavedAddressEdited(
  saved: SupabaseSavedAddress,
  form: {
    recipientName: string
    phoneDigits: string
    province: string
    city: string
    barangay: string
    street: string
    zipCode: string
    landmark: string
  }
): boolean {
  const savedPhoneDigits = saved.phone
    .replace(/^\+63/, '')
    .replace(/\D/g, '')
    .slice(0, 10)

  return (
    saved.recipientName.trim() !== form.recipientName.trim() ||
    savedPhoneDigits !== form.phoneDigits.trim() ||
    saved.province.trim() !== form.province.trim() ||
    saved.city.trim() !== form.city.trim() ||
    saved.barangay.trim() !== form.barangay.trim() ||
    saved.street.trim() !== form.street.trim() ||
    saved.zipCode.trim() !== form.zipCode.trim() ||
    saved.landmark.trim() !== form.landmark.trim()
  )
}

const STATUS_LABELS: Record<string, string> = {
  pending_confirmation: 'Pending confirmation',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready_for_pickup: 'Ready for pickup',
  out_for_delivery: 'Out for delivery',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export function formatOrderStatus(status: string): string {
  const normalized = status.trim().toLowerCase()
  if (STATUS_LABELS[normalized]) {
    return STATUS_LABELS[normalized]
  }
  return normalized
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function formatPaymentMethod(method: PaymentMethod): string {
  return method === 'cash_on_pickup'
    ? 'Cash on Pickup'
    : 'Cash on Delivery'
}

export function formatDeliveryAddressSnapshot(
  snapshot: DeliveryAddressSnapshot | null,
  fallbackText: string | null
): string {
  if (snapshot) {
    const base = [
      snapshot.street,
      snapshot.barangay,
      snapshot.city,
      snapshot.province,
      snapshot.zip_code,
    ]
      .filter(Boolean)
      .join(', ')
    return snapshot.landmark ? `${base} (Landmark: ${snapshot.landmark})` : base
  }
  return fallbackText || 'Delivery address on file'
}

export function formatOrderItemTitle(item: CustomerOrderItem): string {
  const base = item.brandName
    ? `${item.brandName} ${item.productName}`
    : item.productName
  const variantParts = [item.variantName, item.sizeLabel].filter(Boolean)
  return variantParts.length > 0 ? `${base} (${variantParts.join(' · ')})` : base
}

function extractGfhCode(message: string): string | null {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : null
}

export function classifyOrderError(error: unknown): ClassifiedOrderError {
  const errObj = isRecord(error) ? error : {}
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : ''
  const rawCode = typeof errObj.code === 'string' ? errObj.code.trim() : ''
  const gfhCode = extractGfhCode(rawMessage) || (rawCode.startsWith('GFH_') ? rawCode : '')

  switch (gfhCode) {
    case 'GFH_AUTH_REQUIRED':
    case 'GFH_CUSTOMER_REQUIRED':
      return {
        code: gfhCode,
        disposition: 'preserve_retry',
        requiresAuthRecheck: true,
        userMessage:
          'Your customer session could not be verified. Please sign in again to resume or check your pending order.',
      }
    case 'GFH_PROFILE_INCOMPLETE':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        requiresProfileCompletion: true,
        userMessage:
          'Please complete your customer profile details before placing an order.',
      }
    case 'GFH_PRICE_CHANGED':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        refreshCatalog: true,
        userMessage:
          'One or more product prices changed. Prices have been refreshed — please review your order before submitting again.',
      }
    case 'GFH_ITEM_UNAVAILABLE':
    case 'GFH_INSUFFICIENT_STOCK':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        refreshCatalog: true,
        userMessage:
          'One or more selected items are unavailable or do not have enough stock. Please review your cart and quantities.',
      }
    case 'GFH_RATE_REQUIRED':
    case 'GFH_RATE_CHANGED':
    case 'GFH_AREA_UNAVAILABLE':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        userMessage: gfhCode === 'GFH_AREA_UNAVAILABLE'
          ? 'This delivery area is unavailable. Select another area or store pickup.'
          : 'Please review the current delivery fee and order total before placing the order again.',
      }
    case 'GFH_INVALID_ADDRESS':
    case 'GFH_ADDRESS_NOT_FOUND':
    case 'GFH_CHOOSE_ONE_ADDRESS_SOURCE':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        userMessage:
          'Please select a valid saved delivery address or complete all required delivery address fields.',
      }
    case 'GFH_INVALID_ITEMS':
    case 'GFH_DUPLICATE_SELLING_UNIT':
    case 'GFH_ORDER_AMOUNT_TOO_LARGE':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        userMessage:
          'Your selected order items could not be validated. Please review your cart items and quantities.',
      }
    case 'GFH_INVALID_FULFILLMENT':
    case 'GFH_INVALID_PAYMENT_METHOD':
    case 'GFH_PICKUP_ADDRESS_NOT_ALLOWED':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        userMessage:
          'Please review your selected fulfillment and payment options.',
      }
    case 'GFH_INVALID_NOTES':
    case 'GFH_INVALID_REQUEST_ID':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        userMessage:
          'Your order details or notes need adjustment before submitting.',
      }
    case 'GFH_IDEMPOTENCY_CONFLICT':
      return {
        code: gfhCode,
        disposition: 'idempotency_conflict',
        userMessage:
          'A previous checkout attempt with this request already exists. Recovering your original order attempt instead of creating a new one.',
      }
    case 'GFH_INVENTORY_CONFLICT':
      return {
        code: gfhCode,
        disposition: 'preserve_retry',
        userMessage:
          'Another order updated inventory at the same time. Your attempt was preserved — please retry or check your order status.',
      }
    case 'GFH_ORDER_NOT_FOUND':
      return {
        code: gfhCode,
        disposition: 'definitive_reject',
        userMessage: 'We could not find that order under your account.',
      }
    default:
      break
  }

  if (rawCode === '40P01' || rawCode === '55P03' || rawCode === '40001') {
    return {
      code: rawCode,
      disposition: 'preserve_retry',
      userMessage:
        'Inventory is temporarily busy. Your order attempt was preserved — please retry safely.',
    }
  }

  return {
    code: rawCode || 'NETWORK_OR_UNKNOWN',
    disposition: 'preserve_retry',
    userMessage:
      'We could not confirm whether your order reached the server. Your attempt was preserved so you can check or retry safely without double-ordering.',
  }
}
