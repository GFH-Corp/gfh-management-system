import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import { parseDeliveryAddressSnapshot } from './orderModel.ts'
import type { DeliveryAddressSnapshot } from './orderModel.ts'

export const GROSS_PROFIT_UNAVAILABLE_TEXT =
  'Not available yet — product cost tracking required'

export type AdminSalesChannel = null | 'online' | 'walk_in'
export type AdminAnalyticsGranularity = 'day' | 'week' | 'month'

export type AdminOrderStatus =
  | 'pending_confirmation'
  | 'confirmed'
  | 'preparing'
  | 'ready_for_pickup'
  | 'out_for_delivery'
  | 'completed'
  | 'delivered'
  | 'cancelled'

export type AdminPaymentState =
  | 'unpaid'
  | 'partial'
  | 'paid'
  | 'refunded'
  | 'review_required'

export type AdminFulfillmentFilter = null | 'pickup' | 'delivery'

export type AdminSales7DayPoint = {
  date: string
  online: number
  walk_in: number
}

export type AdminStockAlert = {
  variant_id: string
  product_name: string
  variant_name: string
  size_label: string
  smallest_unit_pieces: number
  available_pieces: number
  alert: 'low_stock' | 'out_of_stock' | string
}

export type AdminRecentOrder = {
  id: string
  order_number: string
  fulfillment_method: string
  status: string
  subtotal: number
  total: number | null
  created_at: string
}

export type AdminDashboardData = {
  timezone: string
  as_of: string
  today: string
  month_start: string
  orders: {
    pending: number
    awaiting_fulfillment: number
    completed: number
    cancelled: number
  }
  sales: {
    today_merchandise: number
    month_merchandise: number
    today_delivery_fees: number
    month_delivery_fees: number
    today_confirmed_payments: number
    month_confirmed_payments: number
  }
  customers: number
  stock: {
    on_hand: number
    reserved: number
    available_unexpired: number
    expired_on_hand: number
    expiring_batches_30d: number
    low_stock_variants: number
    out_of_stock_variants: number
    low_stock_rule: string
  }
  sales_7_days: AdminSales7DayPoint[]
  stock_alerts: AdminStockAlert[]
  recent_orders: AdminRecentOrder[]
}

export type AdminAnalyticsSeriesPoint = {
  period_start: string
  online: number
  walk_in: number
}

export type AdminTopProduct = {
  variant_id: string
  product_name: string
  brand_name: string
  variant_name: string
  size_label: string
  revenue: number
  pieces: number
}

export type AdminSalesAnalytics = {
  start: string
  end: string
  channel: AdminSalesChannel
  timezone: string
  as_of: string
  granularity: AdminAnalyticsGranularity
  merchandise_sales: number
  delivery_fees: number
  completed_transactions: number
  confirmed_payments: number
  gross_profit: number | null
  gross_profit_available: boolean
  online_sales: number
  walk_in_sales: number
  series: AdminAnalyticsSeriesPoint[]
  top_by_revenue: AdminTopProduct[]
  top_by_pieces: AdminTopProduct[]
}

export type AdminOrderFilters = {
  search?: string | null
  status?: AdminOrderStatus | null
  fulfillment?: AdminFulfillmentFilter
  start?: string | null
  end?: string | null
  payment?: AdminPaymentState | null
  limit?: number
  offset?: number
}

export type AdminSearchOrdersParams = {
  p_search: string | null
  p_status: AdminOrderStatus | null
  p_fulfillment: AdminFulfillmentFilter
  p_start: string | null
  p_end: string | null
  p_payment: AdminPaymentState | null
  p_limit: number
  p_offset: number
}

export type AdminOrderSearchRow = {
  id: string
  order_number: string
  customer_name: string
  fulfillment_method: string
  payment_method: string
  status: string
  subtotal: number
  delivery_fee: number | null
  total: number | null
  created_at: string
  updated_at: string
  confirmed_payment_amount: number
  payment_state: string
  line_count: number
}

export type AdminOrderSearchResponse = {
  total_count: number
  limit: number
  offset: number
  orders: AdminOrderSearchRow[]
}

export type AdminOrderDetailHeader = {
  id: string
  order_number: string
  customer_id: string | null
  customer_name: string
  email: string
  phone: string
  fulfillment_method: string
  payment_method: string
  status: string
  subtotal: number
  delivery_fee: number | null
  total: number | null
  delivery_address: string | null
  delivery_address_snapshot: DeliveryAddressSnapshot | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type AdminOrderDetailItem = {
  id: string
  order_id: string
  variant_id: string
  selling_unit_id: string
  product_name: string
  brand_name: string
  variant_name: string
  size_label: string
  unit_name: string
  pieces_per_unit: number
  quantity: number
  unit_price: number
  total_pieces: number
  line_total: number
  created_at: string
}

export type AdminOrderStatusHistoryEntry = {
  id: string
  order_id: string
  status: string
  notes: string | null
  created_at: string
}

export type AdminOrderPayment = {
  id: string
  order_id: string
  amount: number
  payment_method: string
  status: string
  reference_number: string | null
  paid_at: string | null
  created_at: string
}

export type AdminOrderSale = {
  id: string
  sale_number: string | null
  channel: string | null
  total_amount: number | null
  created_at: string
}

export type AllocationStatus =
  | 'reserved'
  | 'dispatched'
  | 'fulfilled'
  | 'released'
  | 'returned'

export type StockMovementType =
  | 'in'
  | 'out'
  | 'adjustment'
  | 'dispatch'
  | 'return'

export type AdminOrderAllocation = {
  order_item_id: string
  batch_number: string
  expiration_date: string | null
  quantity_pieces: number
  allocation_status: AllocationStatus
}

export type AdminOrderDetail = {
  order: AdminOrderDetailHeader
  items: AdminOrderDetailItem[]
  status_history: AdminOrderStatusHistoryEntry[]
  payments: AdminOrderPayment[]
  sale: AdminOrderSale | null
  allocations: AdminOrderAllocation[]
}

export type AdminErrorCode =
  | 'GFH_AUTH_REQUIRED'
  | 'GFH_ADMIN_REQUIRED'
  | 'GFH_INVALID_FILTER'
  | 'GFH_ORDER_NOT_FOUND'
  | 'RPC_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'REQUEST_FAILED'

export type ClassifiedAdminError = {
  code: AdminErrorCode
  userMessage: string
  requiresAuthRecheck?: boolean
  notFound?: boolean
}

export const ADMIN_ORDER_STATUS_OPTIONS: readonly {
  value: AdminOrderStatus
  label: string
}[] = [
  { value: 'pending_confirmation', label: 'Pending confirmation' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'ready_for_pickup', label: 'Ready for pickup' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
  { value: 'completed', label: 'Completed' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
]

export const ADMIN_PAYMENT_STATE_OPTIONS: readonly {
  value: AdminPaymentState
  label: string
}[] = [
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'partial', label: 'Partial' },
  { value: 'paid', label: 'Paid' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'review_required', label: 'Review required' },
]

export const ADMIN_FULFILLMENT_OPTIONS: readonly {
  value: Exclude<AdminFulfillmentFilter, null>
  label: string
}[] = [
  { value: 'pickup', label: 'Store Pickup' },
  { value: 'delivery', label: 'Delivery' },
]

export const ADMIN_ORDER_WORKFLOW_ACTIONS: readonly {
  id: string
  label: string
  enabled: false
  reason: string
}[] = [
  {
    id: 'confirm_order',
    label: 'Confirm Order',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'set_delivery_fee',
    label: 'Set Delivery Fee',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'prepare_order',
    label: 'Prepare Order',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'ready_for_pickup',
    label: 'Ready for Pickup',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'dispatch_order',
    label: 'Dispatch Order',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'complete_order',
    label: 'Complete Order',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'record_cash_payment',
    label: 'Record Cash Payment',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
  {
    id: 'cancel_order',
    label: 'Cancel Order',
    enabled: false,
    reason: 'Order processing actions are scheduled for the next backend phase.',
  },
]

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableStr(value: unknown): string | null {
  const s = str(value)
  return s.length > 0 ? s : null
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function nonNegNum(value: unknown): number | null {
  const n = num(value)
  return n !== null && n >= 0 ? n : null
}

function nonNegInt(value: unknown): number | null {
  const n = num(value)
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null
}

/** Unwraps optional single-element RPC rows when Supabase returns [row] vs row. */
function unwrapRecord(raw: unknown): Record<string, unknown> | null {
  if (Array.isArray(raw)) {
    return raw.length === 1 && isRecord(raw[0]) ? raw[0] : null
  }
  return isRecord(raw) ? raw : null
}

/** Strictly parses the admin_dashboard RPC payload. */
export function parseAdminDashboardResponse(
  raw: unknown
): AdminDashboardData | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  const timezone = str(root.timezone)
  const as_of = str(root.as_of)
  const today = str(root.today)
  const month_start = str(root.month_start)
  if (!timezone || !as_of || !today || !month_start) return null

  if (!isRecord(root.orders) || !isRecord(root.sales) || !isRecord(root.stock)) {
    return null
  }

  const pending = nonNegInt(root.orders.pending)
  const awaiting_fulfillment = nonNegInt(root.orders.awaiting_fulfillment)
  const completed = nonNegInt(root.orders.completed)
  const cancelled = nonNegInt(root.orders.cancelled)
  if (
    pending === null ||
    awaiting_fulfillment === null ||
    completed === null ||
    cancelled === null
  ) {
    return null
  }

  const today_merchandise = nonNegNum(root.sales.today_merchandise)
  const month_merchandise = nonNegNum(root.sales.month_merchandise)
  const today_delivery_fees = nonNegNum(root.sales.today_delivery_fees)
  const month_delivery_fees = nonNegNum(root.sales.month_delivery_fees)
  const today_confirmed_payments = nonNegNum(root.sales.today_confirmed_payments)
  const month_confirmed_payments = nonNegNum(root.sales.month_confirmed_payments)
  if (
    today_merchandise === null ||
    month_merchandise === null ||
    today_delivery_fees === null ||
    month_delivery_fees === null ||
    today_confirmed_payments === null ||
    month_confirmed_payments === null
  ) {
    return null
  }

  const customers = nonNegInt(root.customers)
  if (customers === null) return null

  const on_hand = nonNegInt(root.stock.on_hand)
  const reserved = nonNegInt(root.stock.reserved)
  const available_unexpired = nonNegInt(root.stock.available_unexpired)
  const expired_on_hand = nonNegInt(root.stock.expired_on_hand)
  const expiring_batches_30d = nonNegInt(root.stock.expiring_batches_30d)
  const low_stock_variants = nonNegInt(root.stock.low_stock_variants)
  const out_of_stock_variants = nonNegInt(root.stock.out_of_stock_variants)
  const low_stock_rule = str(root.stock.low_stock_rule)
  if (
    on_hand === null ||
    reserved === null ||
    available_unexpired === null ||
    expired_on_hand === null ||
    expiring_batches_30d === null ||
    low_stock_variants === null ||
    out_of_stock_variants === null
  ) {
    return null
  }

  if (
    !Array.isArray(root.sales_7_days) ||
    !Array.isArray(root.stock_alerts) ||
    !Array.isArray(root.recent_orders)
  ) {
    return null
  }

  const sales_7_days: AdminSales7DayPoint[] = []
  for (const pt of root.sales_7_days) {
    if (!isRecord(pt)) return null
    const date = str(pt.date)
    const online = nonNegNum(pt.online)
    const walk_in = nonNegNum(pt.walk_in)
    if (!date || online === null || walk_in === null) return null
    sales_7_days.push({ date, online, walk_in })
  }

  const stock_alerts: AdminStockAlert[] = []
  for (const alertRow of root.stock_alerts) {
    if (!isRecord(alertRow)) return null
    const variant_id = str(alertRow.variant_id).toLowerCase()
    const product_name = str(alertRow.product_name)
    const variant_name = str(alertRow.variant_name)
    const size_label = str(alertRow.size_label)
    const smallest_unit_pieces = nonNegInt(alertRow.smallest_unit_pieces)
    const available_pieces = nonNegInt(alertRow.available_pieces)
    const alert = str(alertRow.alert)
    if (
      !variant_id ||
      !product_name ||
      smallest_unit_pieces === null ||
      available_pieces === null ||
      !alert
    ) {
      return null
    }
    stock_alerts.push({
      variant_id,
      product_name,
      variant_name,
      size_label,
      smallest_unit_pieces,
      available_pieces,
      alert,
    })
  }

  const recent_orders: AdminRecentOrder[] = []
  for (const orderRow of root.recent_orders) {
    if (!isRecord(orderRow)) return null
    const id = str(orderRow.id).toLowerCase()
    const order_number = str(orderRow.order_number)
    const fulfillment_method = str(orderRow.fulfillment_method)
    const status = str(orderRow.status)
    const subtotal = nonNegNum(orderRow.subtotal)
    const total =
      orderRow.total === null || orderRow.total === undefined
        ? null
        : nonNegNum(orderRow.total)
    const created_at = str(orderRow.created_at)

    if (
      !isValidCustomerUuid(id) ||
      !order_number ||
      !fulfillment_method ||
      !status ||
      subtotal === null ||
      (orderRow.total !== null && orderRow.total !== undefined && total === null) ||
      !created_at
    ) {
      return null
    }

    recent_orders.push({
      id,
      order_number,
      fulfillment_method,
      status,
      subtotal,
      total,
      created_at,
    })
  }

  return {
    timezone,
    as_of,
    today,
    month_start,
    orders: { pending, awaiting_fulfillment, completed, cancelled },
    sales: {
      today_merchandise,
      month_merchandise,
      today_delivery_fees,
      month_delivery_fees,
      today_confirmed_payments,
      month_confirmed_payments,
    },
    customers,
    stock: {
      on_hand,
      reserved,
      available_unexpired,
      expired_on_hand,
      expiring_batches_30d,
      low_stock_variants,
      out_of_stock_variants,
      low_stock_rule:
        low_stock_rule || '1 to 5 of the smallest active wholesale selling units',
    },
    sales_7_days,
    stock_alerts,
    recent_orders,
  }
}

function parseTopProductList(raw: unknown): AdminTopProduct[] | null {
  if (!Array.isArray(raw)) return null
  const result: AdminTopProduct[] = []
  for (const row of raw) {
    if (!isRecord(row)) return null
    const variant_id = str(row.variant_id).toLowerCase()
    const product_name = str(row.product_name)
    const brand_name = str(row.brand_name)
    const variant_name = str(row.variant_name)
    const size_label = str(row.size_label)
    const revenue = nonNegNum(row.revenue)
    const pieces = nonNegInt(row.pieces)
    if (!variant_id || !product_name || revenue === null || pieces === null) {
      return null
    }
    result.push({
      variant_id,
      product_name,
      brand_name,
      variant_name,
      size_label,
      revenue,
      pieces,
    })
  }
  return result
}

/** Strictly parses the admin_sales_analytics RPC response. */
export function parseAdminSalesAnalyticsResponse(
  raw: unknown
): AdminSalesAnalytics | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  const start = str(root.start)
  const end = str(root.end)
  const timezone = str(root.timezone)
  const as_of = str(root.as_of)
  const granularity = str(root.granularity)
  const rawChannel = root.channel

  if (!start || !end || !timezone || !as_of) return null
  if (granularity !== 'day' && granularity !== 'week' && granularity !== 'month') {
    return null
  }
  if (rawChannel !== null && rawChannel !== 'online' && rawChannel !== 'walk_in') {
    return null
  }

  const merchandise_sales = nonNegNum(root.merchandise_sales)
  const delivery_fees = nonNegNum(root.delivery_fees)
  const completed_transactions = nonNegInt(root.completed_transactions)
  const confirmed_payments = nonNegNum(root.confirmed_payments)
  const online_sales = nonNegNum(root.online_sales)
  const walk_in_sales = nonNegNum(root.walk_in_sales)

  if (
    merchandise_sales === null ||
    delivery_fees === null ||
    completed_transactions === null ||
    confirmed_payments === null ||
    online_sales === null ||
    walk_in_sales === null
  ) {
    return null
  }

  if (typeof root.gross_profit_available !== 'boolean') return null
  const gross_profit =
    root.gross_profit === null || root.gross_profit === undefined
      ? null
      : num(root.gross_profit)
  if (
    root.gross_profit !== null &&
    root.gross_profit !== undefined &&
    gross_profit === null
  ) {
    return null
  }

  if (!Array.isArray(root.series)) return null
  const series: AdminAnalyticsSeriesPoint[] = []
  for (const pt of root.series) {
    if (!isRecord(pt)) return null
    const period_start = str(pt.period_start)
    const online = nonNegNum(pt.online)
    const walk_in = nonNegNum(pt.walk_in)
    if (!period_start || online === null || walk_in === null) return null
    series.push({ period_start, online, walk_in })
  }

  const top_by_revenue = parseTopProductList(root.top_by_revenue)
  const top_by_pieces = parseTopProductList(root.top_by_pieces)
  if (!top_by_revenue || !top_by_pieces) return null

  return {
    start,
    end,
    channel: rawChannel,
    timezone,
    as_of,
    granularity,
    merchandise_sales,
    delivery_fees,
    completed_transactions,
    confirmed_payments,
    gross_profit,
    gross_profit_available: root.gross_profit_available,
    online_sales,
    walk_in_sales,
    series,
    top_by_revenue,
    top_by_pieces,
  }
}

/** Normalizes UI filters to the exact nullable admin_search_orders RPC parameters (limit 1..100). */
export function buildAdminSearchOrdersParams(
  filters: AdminOrderFilters
): AdminSearchOrdersParams {
  const rawLimit = filters.limit ?? 25
  const clampedLimit = Math.min(100, Math.max(1, Math.trunc(rawLimit)))
  const rawOffset = filters.offset ?? 0
  const clampedOffset = Math.max(0, Math.trunc(rawOffset))

  return {
    p_search: nullableStr(filters.search),
    p_status: filters.status ?? null,
    p_fulfillment: filters.fulfillment ?? null,
    p_start: nullableStr(filters.start),
    p_end: nullableStr(filters.end),
    p_payment: filters.payment ?? null,
    p_limit: clampedLimit,
    p_offset: clampedOffset,
  }
}

/** Strictly parses the admin_search_orders RPC response while preserving nullable delivery_fee and total. */
export function parseAdminSearchOrdersResponse(
  raw: unknown
): AdminOrderSearchResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null

  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  if (total_count === null || limit === null || offset === null) return null
  if (!Array.isArray(root.orders)) return null

  const orders: AdminOrderSearchRow[] = []
  for (const row of root.orders) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const order_number = str(row.order_number)
    const customer_name = str(row.customer_name)
    const fulfillment_method = str(row.fulfillment_method)
    const payment_method = str(row.payment_method)
    const status = str(row.status)
    const subtotal = nonNegNum(row.subtotal)
    const delivery_fee =
      row.delivery_fee === null || row.delivery_fee === undefined
        ? null
        : nonNegNum(row.delivery_fee)
    const total =
      row.total === null || row.total === undefined
        ? null
        : nonNegNum(row.total)
    const created_at = str(row.created_at)
    const updated_at = str(row.updated_at) || created_at
    const confirmed_payment_amount = nonNegNum(row.confirmed_payment_amount) ?? 0
    const payment_state = str(row.payment_state) || 'unpaid'
    const line_count = nonNegInt(row.line_count) ?? 0

    if (
      !isValidCustomerUuid(id) ||
      !order_number ||
      !fulfillment_method ||
      !payment_method ||
      !status ||
      subtotal === null ||
      (row.delivery_fee !== null &&
        row.delivery_fee !== undefined &&
        delivery_fee === null) ||
      (row.total !== null && row.total !== undefined && total === null) ||
      !created_at
    ) {
      return null
    }

    orders.push({
      id,
      order_number,
      customer_name: customer_name || 'Customer',
      fulfillment_method,
      payment_method,
      status,
      subtotal,
      delivery_fee,
      total,
      created_at,
      updated_at,
      confirmed_payment_amount,
      payment_state,
      line_count,
    })
  }

  return { total_count, limit, offset, orders }
}

/** Strictly parses the admin_get_order RPC response including snapshots, allocations, payments, and nullable sale. */
export function parseAdminOrderDetailResponse(
  raw: unknown
): AdminOrderDetail | null {
  const root = unwrapRecord(raw)
  if (!root || !isRecord(root.order)) return null

  const o = root.order
  const id = str(o.id).toLowerCase()
  const order_number = str(o.order_number)
  const customer_id = isValidCustomerUuid(o.customer_id)
    ? str(o.customer_id).toLowerCase()
    : null
  const customer_name = str(o.customer_name) || 'Customer'
  const email = str(o.email)
  const phone = str(o.phone)
  const fulfillment_method = str(o.fulfillment_method)
  const payment_method = str(o.payment_method)
  const status = str(o.status)
  const subtotal = nonNegNum(o.subtotal)
  const delivery_fee =
    o.delivery_fee === null || o.delivery_fee === undefined
      ? null
      : nonNegNum(o.delivery_fee)
  const total =
    o.total === null || o.total === undefined ? null : nonNegNum(o.total)
  const delivery_address = nullableStr(o.delivery_address)
  const delivery_address_snapshot = parseDeliveryAddressSnapshot(
    o.delivery_address_snapshot
  )
  const notes = nullableStr(o.notes)
  const created_at = str(o.created_at)
  const updated_at = str(o.updated_at) || created_at

  if (
    !isValidCustomerUuid(id) ||
    !order_number ||
    !fulfillment_method ||
    !payment_method ||
    !status ||
    subtotal === null ||
    (o.delivery_fee !== null &&
      o.delivery_fee !== undefined &&
      delivery_fee === null) ||
    (o.total !== null && o.total !== undefined && total === null) ||
    !created_at
  ) {
    return null
  }

  if (
    !Array.isArray(root.items) ||
    !Array.isArray(root.status_history) ||
    !Array.isArray(root.payments) ||
    !Array.isArray(root.allocations)
  ) {
    return null
  }

  const items: AdminOrderDetailItem[] = []
  for (const row of root.items) {
    if (!isRecord(row)) return null
    const itemId = str(row.id).toLowerCase()
    const orderId = str(row.order_id).toLowerCase() || id
    const variantId = str(row.variant_id).toLowerCase()
    const sellingUnitId = str(row.selling_unit_id).toLowerCase()
    const product_name = str(row.product_name)
    const brand_name = str(row.brand_name)
    const variant_name = str(row.variant_name)
    const size_label = str(row.size_label)
    const unit_name = str(row.unit_name)
    const pieces_per_unit = nonNegInt(row.pieces_per_unit)
    const quantity = nonNegInt(row.quantity)
    const unit_price = nonNegNum(row.unit_price)
    const total_pieces = nonNegInt(row.total_pieces)
    const line_total = nonNegNum(row.line_total)
    const itemCreatedAt = str(row.created_at) || created_at

    if (
      !isValidCustomerUuid(itemId) ||
      !product_name ||
      !unit_name ||
      pieces_per_unit === null ||
      quantity === null ||
      unit_price === null ||
      total_pieces === null ||
      line_total === null
    ) {
      return null
    }

    items.push({
      id: itemId,
      order_id: orderId,
      variant_id: variantId,
      selling_unit_id: sellingUnitId,
      product_name,
      brand_name,
      variant_name,
      size_label,
      unit_name,
      pieces_per_unit,
      quantity,
      unit_price,
      total_pieces,
      line_total,
      created_at: itemCreatedAt,
    })
  }

  const status_history: AdminOrderStatusHistoryEntry[] = []
  for (const row of root.status_history) {
    if (!isRecord(row)) return null
    const histId = str(row.id).toLowerCase()
    const histStatus = str(row.status)
    const histCreatedAt = str(row.created_at)
    if (!histId || !histStatus || !histCreatedAt) return null
    status_history.push({
      id: histId,
      order_id: str(row.order_id).toLowerCase() || id,
      status: histStatus,
      notes: nullableStr(row.notes),
      created_at: histCreatedAt,
    })
  }

  const payments: AdminOrderPayment[] = []
  for (const row of root.payments) {
    if (!isRecord(row)) return null
    const payId = str(row.id).toLowerCase()
    const amount = nonNegNum(row.amount)
    const method = str(row.payment_method) || payment_method
    const payStatus = str(row.payment_status) || str(row.status) || 'confirmed'
    const payCreatedAt = str(row.created_at) || created_at
    if (!payId || amount === null) return null
    payments.push({
      id: payId,
      order_id: str(row.order_id).toLowerCase() || id,
      amount,
      payment_method: method,
      status: payStatus,
      reference_number: nullableStr(row.reference_number),
      paid_at: nullableStr(row.confirmed_at) ?? nullableStr(row.paid_at),
      created_at: payCreatedAt,
    })
  }

  const allocations: AdminOrderAllocation[] = []
  for (const row of root.allocations) {
    if (!isRecord(row)) return null
    const order_item_id = str(row.order_item_id).toLowerCase()
    const batch_number = str(row.batch_number)
    const expiration_date = nullableStr(row.expiration_date)
    const quantity_pieces = nonNegInt(row.quantity_pieces)
    const rawAllocStatus = str(row.allocation_status).toLowerCase()
    if (
      !order_item_id ||
      !batch_number ||
      quantity_pieces === null ||
      (rawAllocStatus !== 'reserved' &&
        rawAllocStatus !== 'dispatched' &&
        rawAllocStatus !== 'fulfilled' &&
        rawAllocStatus !== 'released' &&
        rawAllocStatus !== 'returned')
    ) {
      return null
    }
    allocations.push({
      order_item_id,
      batch_number,
      expiration_date,
      quantity_pieces,
      allocation_status: rawAllocStatus,
    })
  }

  let sale: AdminOrderSale | null = null
  if (root.sale !== null && root.sale !== undefined) {
    if (!isRecord(root.sale)) return null
    const saleId = str(root.sale.id).toLowerCase()
    if (!saleId) return null
    const rawSaleTotal =
      root.sale.total !== undefined ? root.sale.total : root.sale.total_amount
    const parsedSaleTotal =
      rawSaleTotal === null || rawSaleTotal === undefined
        ? null
        : nonNegNum(rawSaleTotal)
    sale = {
      id: saleId,
      sale_number: nullableStr(root.sale.sale_number),
      channel:
        nullableStr(root.sale.sales_channel) ?? nullableStr(root.sale.channel),
      total_amount: parsedSaleTotal,
      created_at: str(root.sale.created_at) || created_at,
    }
  }

  return {
    order: {
      id,
      order_number,
      customer_id,
      customer_name,
      email,
      phone,
      fulfillment_method,
      payment_method,
      status,
      subtotal,
      delivery_fee,
      total,
      delivery_address,
      delivery_address_snapshot,
      notes,
      created_at,
      updated_at,
    },
    items,
    status_history,
    payments,
    sale,
    allocations,
  }
}

/** Formats PHP currency cleanly (e.g. ₱1,250.00). */
export function formatPhpCurrency(amount: number): string {
  return amount.toLocaleString('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

/** Formats nullable PHP currency without turning unknown values into zero. */
export function formatNullablePhpCurrency(
  amount: number | null,
  fallback: string = 'To be confirmed'
): string {
  if (amount === null) return fallback
  return formatPhpCurrency(amount)
}

/** Formats nullable order totals appropriately for cancelled vs pending orders. */
export function formatOrderTotalForStatus(
  amount: number | null,
  status: string
): string {
  if (amount !== null) {
    return formatPhpCurrency(amount)
  }
  return status.trim().toLowerCase() === 'cancelled'
    ? 'Not applicable'
    : 'To be confirmed'
}

export function formatAllocationStatus(status: string): string {
  switch (status.trim().toLowerCase()) {
    case 'reserved':
      return 'Reserved'
    case 'dispatched':
      return 'Dispatched (In transit)'
    case 'fulfilled':
      return 'Fulfilled'
    case 'released':
      return 'Released'
    case 'returned':
      return 'Returned'
    default:
      return status || '—'
  }
}

/** Computes online vs walk-in distribution without division by zero. */
export function computeChannelBreakdown(
  onlineSales: number,
  walkInSales: number
): {
  total: number
  onlinePct: number | null
  walkInPct: number | null
  hasSales: boolean
} {
  const safeOnline = Math.max(0, onlineSales)
  const safeWalkIn = Math.max(0, walkInSales)
  const total = safeOnline + safeWalkIn
  if (total <= 0) {
    return { total: 0, onlinePct: null, walkInPct: null, hasSales: false }
  }
  return {
    total,
    onlinePct: (safeOnline / total) * 100,
    walkInPct: (safeWalkIn / total) * 100,
    hasSales: true,
  }
}

export function formatAdminOrderStatus(status: string): string {
  const normalized = status.trim().toLowerCase()
  const matched = ADMIN_ORDER_STATUS_OPTIONS.find(
    (item) => item.value === normalized
  )
  if (matched) return matched.label
  return normalized
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function formatAdminPaymentState(state: string): string {
  const normalized = state.trim().toLowerCase()
  const matched = ADMIN_PAYMENT_STATE_OPTIONS.find(
    (item) => item.value === normalized
  )
  if (matched) return matched.label
  return normalized
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function formatFulfillmentLabel(method: string): string {
  const normalized = method.trim().toLowerCase()
  if (normalized === 'pickup') return 'Store Pickup'
  if (normalized === 'delivery') return 'Delivery'
  return normalized || '—'
}

export function formatAdminPaymentMethod(method: string): string {
  const normalized = method.trim().toLowerCase()
  if (normalized === 'cash_on_pickup') return 'Cash on Pickup'
  if (normalized === 'cash_on_delivery') return 'Cash on Delivery'
  if (normalized === 'cash') return 'Cash'
  return normalized
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

/** Classifies administrator RPC errors cleanly without exposing raw database diagnostics. */
export function classifyAdminError(error: unknown): ClassifiedAdminError {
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
        userMessage:
          'Your administrator session expired or could not be verified. Please sign in again.',
      }
    case 'GFH_ADMIN_REQUIRED':
      return {
        code: 'GFH_ADMIN_REQUIRED',
        requiresAuthRecheck: true,
        userMessage:
          'Administrator access is required for this workspace. Please sign in with an authorized administrator account.',
      }
    case 'GFH_INVALID_FILTER':
      return {
        code: 'GFH_INVALID_FILTER',
        userMessage:
          'One or more reporting filters or date parameters are invalid. Please adjust your selection and try again.',
      }
    case 'GFH_ORDER_NOT_FOUND':
      return {
        code: 'GFH_ORDER_NOT_FOUND',
        notFound: true,
        userMessage: 'We could not find the requested order.',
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
        'This administrator data service is currently unavailable on the backend.',
    }
  }

  return {
    code: 'REQUEST_FAILED',
    userMessage:
      'Unable to load administrator data right now. Please check your connection and try again.',
  }
}
