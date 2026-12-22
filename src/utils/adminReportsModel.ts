import { isValidCustomerUuid } from './cartStorage.ts'
import { isRecord } from './storage.ts'
import type {
  AdminAnalyticsGranularity,
  AdminAnalyticsSeriesPoint,
  AdminSalesChannel,
  AdminTopProduct,
} from './adminModel.ts'

export const REPORT_EXPORT_MAX_ROWS = 2000

export type SalesCostStatusFilter =
  | 'all'
  | 'known'
  | 'partial'
  | 'unknown'
  | 'review_required'

export type PaymentLedgerStatusFilter =
  | 'all'
  | 'pending'
  | 'confirmed'
  | 'failed'
  | 'refunded'

export type CustomerStatusFilter =
  | 'all'
  | 'verified'
  | 'unverified'
  | 'disabled'

export type InventoryCostStatusFilter =
  | 'all'
  | 'known_cost'
  | 'unknown_cost'
  | 'expired'
  | 'expiring'
  | 'reserved'
  | 'inactive'

export type AdminFinancialSummary = {
  transactions: number
  merchandise_sales: number
  delivery_fees: number
  transaction_total: number
  confirmed_payments_for_sales: number
  pieces_sold: number
  known_cost_pieces: number
  unknown_cost_pieces: number
  cost_coverage_pct: number | null
  fully_costed_sales: number
  partially_costed_sales: number
  unknown_cost_sales: number
  review_required_sales: number
  fully_costed_merchandise: number | null
  fully_costed_cogs: number | null
  fully_costed_gross_profit: number | null
  estimated_gross_profit?: number | null
  estimated_sales?: number
  fully_costed_margin_pct: number | null
  known_allocated_cost: number | null
  gross_profit_available: boolean
  cost_of_goods_sold: number | null
  gross_profit: number | null
  gross_margin_pct: number | null
  online_sales: number
  walk_in_sales: number
}

export type AdminSalesLedgerRow = {
  id: string
  sale_number: string
  order_id: string | null
  sales_channel: 'online' | 'walk_in' | string
  customer_name: string | null
  processed_by: string | null
  subtotal: number
  delivery_fee: number
  total: number
  created_at: string
  order_number: string | null
  customer_id: string | null
  operator_name: string | null
  operator_name_historical: boolean
  line_count: number
  pieces: number
  confirmed_payment_amount: number
  review_required: boolean
  financial_review_required: boolean
  allocation_review_required: boolean
  cost_status: 'known' | 'partial' | 'unknown' | 'review_required' | string
  known_cost_pieces: number
  unknown_cost_pieces: number
  known_allocated_cost: number | null
  cost_of_goods_sold: number | null
  gross_profit: number | null
  gross_margin_pct: number | null
}

export type AdminSalesLedgerResponse = {
  start: string
  end: string
  channel: AdminSalesChannel
  timezone: string
  as_of: string
  total_count: number
  limit: number
  offset: number
  summary: AdminFinancialSummary
  sales: AdminSalesLedgerRow[]
}

export type AdminSalesDetailItem = {
  id: string
  sale_id: string
  order_item_id: string | null
  variant_id: string
  selling_unit_id: string
  product_name: string
  brand_name: string | null
  variant_name: string
  size_label: string | null
  unit_name: string
  pieces_per_unit: number
  quantity: number
  unit_price: number
  total_pieces: number
  line_total: number
  created_at: string
  allocated_pieces: number
  known_cost_pieces: number
  unknown_cost_pieces: number
  allocation_valid: boolean
  known_allocated_cost: number | null
  cost_of_goods_sold: number | null
}

export type AdminSalesDetailPayment = {
  id: string
  order_id: string | null
  sale_id: string | null
  sale_channel: string
  payment_method: string
  amount: number
  payment_status: string
  reference_number: string | null
  confirmed_at: string | null
  created_at: string
}

export type AdminSalesDetailResponse = {
  sale: AdminSalesLedgerRow
  items: AdminSalesDetailItem[]
  payments: AdminSalesDetailPayment[]
  cash_received: number | null
  change_given: number | null
  timezone: string
}

export type AdminPaymentLedgerRow = {
  id: string
  order_id: string | null
  sale_id: string | null
  sale_channel: string
  channel: string
  payment_method: string
  amount: number
  payment_status: string
  reference_number: string | null
  confirmed_at: string | null
  created_at: string
  effective_at: string
  transaction_id: string | null
  sale_number: string | null
  order_number: string | null
  customer_name: string | null
}

export type AdminPaymentLedgerResponse = {
  timezone: string
  start: string
  end: string
  channel: AdminSalesChannel
  total_count: number
  limit: number
  offset: number
  confirmed_amount: number
  confirmed_count: number
  review_required_count: number
  payments: AdminPaymentLedgerRow[]
}

export type AdminFinancialReportResponse = {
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
  online_sales: number
  walk_in_sales: number
  series: AdminAnalyticsSeriesPoint[]
  top_by_revenue: AdminTopProduct[]
  top_by_pieces: AdminTopProduct[]
  summary: AdminFinancialSummary
  gross_profit: number | null
  gross_profit_available: boolean
  cost_of_goods_sold: number | null
  gross_margin_pct: number | null
  net_profit: number | null
  net_profit_available: boolean
  cost_rounding: string | null
  payment_period_basis: string | null
  sale_period_basis: string | null
}

export type AdminCustomerRow = {
  id: string
  first_name: string
  last_name: string
  email: string
  phone: string | null
  created_at: string
  status: string
  profile_complete: boolean
  order_count: number
  completed_order_count: number
  cancelled_order_count: number
  lifetime_merchandise: number
  last_order_at: string | null
}

export type AdminCustomerListResponse = {
  total_count: number
  limit: number
  offset: number
  customers: AdminCustomerRow[]
}

export type AdminCustomerOrderRow = {
  id: string
  order_number: string
  status: string
  fulfillment_method: string
  payment_method: string
  subtotal: number
  delivery_fee: number | null
  total: number | null
  created_at: string
  updated_at: string
}

export type AdminCustomerDetailResponse = {
  customer: AdminCustomerRow
  orders: AdminCustomerOrderRow[]
  total_count: number
  limit: number
  offset: number
  timezone: string
}

export type AdminInventoryCostSummary = {
  on_hand: number
  reserved: number
  available_unexpired: number
  expired_pieces: number
  known_cost_pieces: number
  unknown_cost_pieces: number
  known_cost_basis: number
}

export type AdminInventoryCostBatchRow = {
  batch_id: string
  variant_id: string
  batch_number: string
  expiration_date: string
  received_at: string
  quantity_on_hand: number
  quantity_reserved: number
  available_unexpired: number
  expired_pieces: number
  purchase_unit_cost: number | null
  purchase_pieces_per_unit: number | null
  purchase_receipt_id: string | null
  cost_basis: number | null
  product_name: string
  brand_name: string
  category_name: string
  sku: string
  variant_name: string
  size_label: string | null
  effective_active: boolean
  expiry_status: string
}

export type AdminInventoryCostReportResponse = {
  timezone: string
  as_of: string
  today: string
  total_count: number
  limit: number
  offset: number
  summary: AdminInventoryCostSummary
  batches: AdminInventoryCostBatchRow[]
}

export type AdminReceivingReportSummary = {
  receipt_count: number
  received_pieces: number
  received_cost: number
}

export type AdminReceivingReportRow = {
  id: string
  receipt_number: string
  purchase_order_id: string
  purchase_order_number: string
  supplier_id: string
  supplier_name: string
  supplier_delivery_reference: string | null
  received_at: string
  received_by: string | null
  received_by_name: string | null
  line_count: number
  received_pieces: number
  received_cost: number
}

export type AdminReceivingReportResponse = {
  timezone: string
  start: string
  end: string
  total_count: number
  limit: number
  offset: number
  summary: AdminReceivingReportSummary
  receipts: AdminReceivingReportRow[]
}

export type AdminActivityLogRow = {
  id: string
  performed_by: string | null
  action: string
  entity_type: string
  entity_id: string | null
  description: string
  created_at: string
  actor_name: string | null
  summary: Record<string, unknown> | null
}

export type AdminActivityListResponse = {
  timezone: string
  total_count: number
  limit: number
  offset: number
  entity_types: string[]
  actions: string[]
  logs: AdminActivityLogRow[]
}

export type AdminReportErrorCode =
  | 'GFH_INVALID_REPORT_FILTER'
  | 'GFH_REPORT_SALE_NOT_FOUND'
  | 'GFH_REPORT_CUSTOMER_NOT_FOUND'
  | 'GFH_INVALID_ADMIN_FILTER'
  | 'GFH_AUTH_REQUIRED'
  | 'GFH_ADMIN_REQUIRED'
  | 'RPC_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'NETWORK_UNCERTAIN'

export type ClassifiedAdminReportError = {
  code: AdminReportErrorCode
  userMessage: string
  requiresAuthRecheck?: boolean
  isNotFound?: boolean
}

function unwrapRecord(raw: unknown): Record<string, unknown> | null {
  if (Array.isArray(raw)) {
    return raw.length === 1 && isRecord(raw[0]) ? raw[0] : null
  }
  return isRecord(raw) ? raw : null
}

function str(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function nullableStr(val: unknown): string | null {
  if (val === null || val === undefined) return null
  if (typeof val !== 'string') return null
  const t = val.trim()
  return t || null
}

function nullableUuid(val: unknown): string | null {
  const s = nullableStr(val)
  return s && isValidCustomerUuid(s) ? s.toLowerCase() : null
}

function boolVal(val: unknown): boolean | null {
  return typeof val === 'boolean' ? val : null
}

function numVal(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function nullableNum(val: unknown): number | null {
  if (val === null || val === undefined) return null
  return numVal(val)
}

function nonNegInt(val: unknown): number | null {
  const n = numVal(val)
  if (n === null) return null
  const t = Math.trunc(n)
  return t === n && t >= 0 ? t : null
}

function nonNegNum(val: unknown): number | null {
  const n = numVal(val)
  return n !== null && n >= 0 ? n : null
}

function parseChannel(val: unknown): AdminSalesChannel {
  const s = str(val)
  if (s === 'online' || s === 'walk_in') return s
  return null
}

export function parseAdminFinancialSummary(
  raw: unknown
): AdminFinancialSummary | null {
  if (!isRecord(raw)) return null
  const transactions = nonNegInt(raw.transactions)
  const merchandise_sales = nonNegNum(raw.merchandise_sales)
  const delivery_fees = nullableNum(raw.delivery_fees) ?? 0
  const transaction_total = nonNegNum(raw.transaction_total)
  const confirmed_payments_for_sales = nonNegNum(
    raw.confirmed_payments_for_sales
  )
  const pieces_sold = nonNegInt(raw.pieces_sold)
  const known_cost_pieces = nonNegInt(raw.known_cost_pieces)
  const unknown_cost_pieces = nonNegInt(raw.unknown_cost_pieces)
  const fully_costed_sales = nonNegInt(raw.fully_costed_sales)
  const partially_costed_sales = nonNegInt(raw.partially_costed_sales)
  const unknown_cost_sales = nonNegInt(raw.unknown_cost_sales)
  const review_required_sales = nonNegInt(raw.review_required_sales)
  const fully_costed_merchandise = nullableNum(raw.fully_costed_merchandise)
  const known_allocated_cost = nullableNum(raw.known_allocated_cost)
  const gross_profit_available = boolVal(raw.gross_profit_available)
  const online_sales = nonNegNum(raw.online_sales)
  const walk_in_sales = nonNegNum(raw.walk_in_sales)

  if (
    transactions === null ||
    merchandise_sales === null ||
    delivery_fees < 0 ||
    transaction_total === null ||
    confirmed_payments_for_sales === null ||
    pieces_sold === null ||
    known_cost_pieces === null ||
    unknown_cost_pieces === null ||
    fully_costed_sales === null ||
    partially_costed_sales === null ||
    unknown_cost_sales === null ||
    review_required_sales === null ||
    (fully_costed_merchandise !== null && fully_costed_merchandise < 0) ||
    (known_allocated_cost !== null && known_allocated_cost < 0) ||
    gross_profit_available === null ||
    online_sales === null ||
    walk_in_sales === null
  ) {
    return null
  }

  return {
    transactions,
    merchandise_sales,
    delivery_fees,
    transaction_total,
    confirmed_payments_for_sales,
    pieces_sold,
    known_cost_pieces,
    unknown_cost_pieces,
    cost_coverage_pct: nullableNum(raw.cost_coverage_pct),
    fully_costed_sales,
    partially_costed_sales,
    unknown_cost_sales,
    review_required_sales,
    fully_costed_merchandise,
    fully_costed_cogs: nullableNum(raw.fully_costed_cogs),
    fully_costed_gross_profit: nullableNum(raw.fully_costed_gross_profit),
    estimated_gross_profit: nullableNum(raw.estimated_gross_profit),
    estimated_sales: nonNegInt(raw.estimated_sales) ?? 0,
    fully_costed_margin_pct: nullableNum(raw.fully_costed_margin_pct),
    known_allocated_cost,
    gross_profit_available,
    cost_of_goods_sold: nullableNum(raw.cost_of_goods_sold),
    gross_profit: nullableNum(raw.gross_profit),
    gross_margin_pct: nullableNum(raw.gross_margin_pct),
    online_sales,
    walk_in_sales,
  }
}

function parseSalesLedgerRow(raw: unknown): AdminSalesLedgerRow | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const sale_number = str(raw.sale_number)
  const sales_channel = str(raw.sales_channel)
  const subtotal = nonNegNum(raw.subtotal)
  const delivery_fee = nullableNum(raw.delivery_fee) ?? 0
  const total = nonNegNum(raw.total)
  const created_at = str(raw.created_at)
  const line_count = nonNegInt(raw.line_count)
  const pieces = nonNegInt(raw.pieces)
  const confirmed_payment_amount = nonNegNum(raw.confirmed_payment_amount)
  const known_cost_pieces = nonNegInt(raw.known_cost_pieces)
  const unknown_cost_pieces = nonNegInt(raw.unknown_cost_pieces)
  const known_allocated_cost = nullableNum(raw.known_allocated_cost)
  const cost_status = str(raw.cost_status)

  if (
    !isValidCustomerUuid(id) ||
    !sale_number ||
    !sales_channel ||
    subtotal === null ||
    delivery_fee < 0 ||
    total === null ||
    !created_at ||
    line_count === null ||
    pieces === null ||
    confirmed_payment_amount === null ||
    known_cost_pieces === null ||
    unknown_cost_pieces === null ||
    (known_allocated_cost !== null && known_allocated_cost < 0) ||
    !cost_status
  ) {
    return null
  }

  return {
    id,
    sale_number,
    order_id: nullableUuid(raw.order_id),
    sales_channel,
    customer_name: nullableStr(raw.customer_name),
    processed_by: nullableUuid(raw.processed_by),
    subtotal,
    delivery_fee,
    total,
    created_at,
    order_number: nullableStr(raw.order_number),
    customer_id: nullableUuid(raw.customer_id),
    operator_name: nullableStr(raw.operator_name),
    operator_name_historical: boolVal(raw.operator_name_historical) ?? false,
    line_count,
    pieces,
    confirmed_payment_amount,
    review_required: boolVal(raw.review_required) ?? false,
    financial_review_required: boolVal(raw.financial_review_required) ?? false,
    allocation_review_required: boolVal(raw.allocation_review_required) ?? false,
    cost_status,
    known_cost_pieces,
    unknown_cost_pieces,
    known_allocated_cost,
    cost_of_goods_sold: nullableNum(raw.cost_of_goods_sold),
    gross_profit: nullableNum(raw.gross_profit),
    gross_margin_pct: nullableNum(raw.gross_margin_pct),
  }
}

export function parseAdminSalesLedgerResponse(
  raw: unknown
): AdminSalesLedgerResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.sales)) return null

  const start = str(root.start)
  const end = str(root.end)
  const timezone = str(root.timezone)
  const as_of = str(root.as_of)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  const summary = parseAdminFinancialSummary(root.summary)

  if (
    !start ||
    !end ||
    !timezone ||
    !as_of ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null ||
    !summary
  ) {
    return null
  }

  const sales: AdminSalesLedgerRow[] = []
  for (const row of root.sales) {
    const parsed = parseSalesLedgerRow(row)
    if (!parsed) return null
    sales.push(parsed)
  }

  return {
    start,
    end,
    channel: parseChannel(root.channel),
    timezone,
    as_of,
    total_count,
    limit,
    offset,
    summary,
    sales,
  }
}

export function parseAdminSalesDetailResponse(
  raw: unknown
): AdminSalesDetailResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.items) || !Array.isArray(root.payments)) {
    return null
  }

  const sale = parseSalesLedgerRow(root.sale)
  const timezone = str(root.timezone) || 'Asia/Manila'
  if (!sale) return null

  const items: AdminSalesDetailItem[] = []
  for (const item of root.items) {
    if (!isRecord(item)) return null
    const id = str(item.id).toLowerCase()
    const sale_id = str(item.sale_id).toLowerCase()
    const variant_id = str(item.variant_id).toLowerCase()
    const selling_unit_id = str(item.selling_unit_id).toLowerCase()
    const product_name = str(item.product_name)
    const variant_name = str(item.variant_name)
    const unit_name = str(item.unit_name)
    const pieces_per_unit = nonNegInt(item.pieces_per_unit)
    const quantity = nonNegInt(item.quantity)
    const unit_price = nonNegNum(item.unit_price)
    const total_pieces = nonNegInt(item.total_pieces)
    const line_total = nonNegNum(item.line_total)
    const allocated_pieces = nonNegInt(item.allocated_pieces)
    const known_cost_pieces = nonNegInt(item.known_cost_pieces)
    const unknown_cost_pieces = nonNegInt(item.unknown_cost_pieces)
    const allocation_valid = boolVal(item.allocation_valid)
    const known_allocated_cost = nullableNum(item.known_allocated_cost)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(sale_id) ||
      !isValidCustomerUuid(variant_id) ||
      !isValidCustomerUuid(selling_unit_id) ||
      !product_name ||
      !variant_name ||
      !unit_name ||
      pieces_per_unit === null ||
      quantity === null ||
      unit_price === null ||
      total_pieces === null ||
      line_total === null ||
      allocated_pieces === null ||
      known_cost_pieces === null ||
      unknown_cost_pieces === null ||
      allocation_valid === null ||
      (known_allocated_cost !== null && known_allocated_cost < 0)
    ) {
      return null
    }

    items.push({
      id,
      sale_id,
      order_item_id: nullableUuid(item.order_item_id),
      variant_id,
      selling_unit_id,
      product_name,
      brand_name: nullableStr(item.brand_name),
      variant_name,
      size_label: nullableStr(item.size_label),
      unit_name,
      pieces_per_unit,
      quantity,
      unit_price,
      total_pieces,
      line_total,
      created_at: str(item.created_at) || sale.created_at,
      allocated_pieces,
      known_cost_pieces,
      unknown_cost_pieces,
      allocation_valid,
      known_allocated_cost,
      cost_of_goods_sold: nullableNum(item.cost_of_goods_sold),
    })
  }

  const payments: AdminSalesDetailPayment[] = []
  for (const p of root.payments) {
    if (!isRecord(p)) return null
    const id = str(p.id).toLowerCase()
    const amount = nonNegNum(p.amount)
    const payment_method = str(p.payment_method)
    const payment_status = str(p.payment_status)
    if (!isValidCustomerUuid(id) || amount === null || !payment_method || !payment_status) {
      return null
    }
    payments.push({
      id,
      order_id: nullableUuid(p.order_id),
      sale_id: nullableUuid(p.sale_id),
      sale_channel: str(p.sale_channel) || sale.sales_channel,
      payment_method,
      amount,
      payment_status,
      reference_number: nullableStr(p.reference_number),
      confirmed_at: nullableStr(p.confirmed_at),
      created_at: str(p.created_at) || sale.created_at,
    })
  }

  return {
    sale,
    items,
    payments,
    cash_received: nullableNum(root.cash_received),
    change_given: nullableNum(root.change_given),
    timezone,
  }
}

export function parseAdminPaymentLedgerResponse(
  raw: unknown
): AdminPaymentLedgerResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.payments)) return null

  const timezone = str(root.timezone)
  const start = str(root.start)
  const end = str(root.end)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  const confirmed_amount = nonNegNum(root.confirmed_amount)
  const confirmed_count = nonNegInt(root.confirmed_count)
  const review_required_count = nonNegInt(root.review_required_count)

  if (
    !timezone ||
    !start ||
    !end ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null ||
    confirmed_amount === null ||
    confirmed_count === null ||
    review_required_count === null
  ) {
    return null
  }

  const payments: AdminPaymentLedgerRow[] = []
  for (const row of root.payments) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const payment_method = str(row.payment_method)
    const amount = nonNegNum(row.amount)
    const payment_status = str(row.payment_status)
    const created_at = str(row.created_at)
    const effective_at = str(row.effective_at) || created_at
    const channel = str(row.channel) || str(row.sale_channel) || 'online'

    if (
      !isValidCustomerUuid(id) ||
      !payment_method ||
      amount === null ||
      !payment_status ||
      !created_at
    ) {
      return null
    }

    payments.push({
      id,
      order_id: nullableUuid(row.order_id),
      sale_id: nullableUuid(row.sale_id),
      sale_channel: str(row.sale_channel) || channel,
      channel,
      payment_method,
      amount,
      payment_status,
      reference_number: nullableStr(row.reference_number),
      confirmed_at: nullableStr(row.confirmed_at),
      created_at,
      effective_at,
      transaction_id: nullableUuid(row.transaction_id),
      sale_number: nullableStr(row.sale_number),
      order_number: nullableStr(row.order_number),
      customer_name: nullableStr(row.customer_name),
    })
  }

  return {
    timezone,
    start,
    end,
    channel: parseChannel(root.channel),
    total_count,
    limit,
    offset,
    confirmed_amount,
    confirmed_count,
    review_required_count,
    payments,
  }
}

export function parseAdminFinancialReportResponse(
  raw: unknown
): AdminFinancialReportResponse | null {
  const root = unwrapRecord(raw)
  if (
    !root ||
    !Array.isArray(root.series) ||
    !Array.isArray(root.top_by_revenue) ||
    !Array.isArray(root.top_by_pieces)
  ) {
    return null
  }

  const start = str(root.start)
  const end = str(root.end)
  const timezone = str(root.timezone)
  const as_of = str(root.as_of)
  const granularity = str(root.granularity) || 'day'
  const merchandise_sales = nonNegNum(root.merchandise_sales)
  const delivery_fees = nonNegNum(root.delivery_fees)
  const completed_transactions = nonNegInt(root.completed_transactions)
  const confirmed_payments = nonNegNum(root.confirmed_payments)
  const online_sales = nonNegNum(root.online_sales)
  const walk_in_sales = nonNegNum(root.walk_in_sales)
  const gross_profit_available = boolVal(root.gross_profit_available)
  const net_profit_available = boolVal(root.net_profit_available) ?? false
  const summary = parseAdminFinancialSummary(root.summary)

  if (
    !start ||
    !end ||
    !timezone ||
    !as_of ||
    merchandise_sales === null ||
    delivery_fees === null ||
    completed_transactions === null ||
    confirmed_payments === null ||
    online_sales === null ||
    walk_in_sales === null ||
    gross_profit_available === null ||
    !summary
  ) {
    return null
  }

  const series: AdminAnalyticsSeriesPoint[] = []
  for (const pt of root.series) {
    if (!isRecord(pt)) return null
    const period_start = str(pt.period_start)
    const online = nonNegNum(pt.online)
    const walk_in = nonNegNum(pt.walk_in)
    if (!period_start || online === null || walk_in === null) return null
    series.push({ period_start, online, walk_in })
  }

  const parseTop = (arr: unknown[]): AdminTopProduct[] | null => {
    const out: AdminTopProduct[] = []
    for (const item of arr) {
      if (!isRecord(item)) return null
      const variant_id = str(item.variant_id).toLowerCase()
      const product_name = str(item.product_name)
      const brand_name = str(item.brand_name)
      const variant_name = str(item.variant_name)
      const revenue = nonNegNum(item.revenue)
      const pieces = nonNegInt(item.pieces)
      if (
        !isValidCustomerUuid(variant_id) ||
        !product_name ||
        revenue === null ||
        pieces === null
      ) {
        return null
      }
      out.push({
        variant_id,
        product_name,
        brand_name,
        variant_name,
        size_label: str(item.size_label),
        revenue,
        pieces,
      })
    }
    return out
  }

  const top_by_revenue = parseTop(root.top_by_revenue)
  const top_by_pieces = parseTop(root.top_by_pieces)
  if (!top_by_revenue || !top_by_pieces) return null

  return {
    start,
    end,
    channel: parseChannel(root.channel),
    timezone,
    as_of,
    granularity:
      granularity === 'day' || granularity === 'week' || granularity === 'month'
        ? granularity
        : 'day',
    merchandise_sales,
    delivery_fees,
    completed_transactions,
    confirmed_payments,
    online_sales,
    walk_in_sales,
    series,
    top_by_revenue,
    top_by_pieces,
    summary,
    gross_profit: nullableNum(root.gross_profit),
    gross_profit_available,
    cost_of_goods_sold: nullableNum(root.cost_of_goods_sold),
    gross_margin_pct: nullableNum(root.gross_margin_pct),
    net_profit: nullableNum(root.net_profit),
    net_profit_available,
    cost_rounding: nullableStr(root.cost_rounding),
    payment_period_basis: nullableStr(root.payment_period_basis),
    sale_period_basis: nullableStr(root.sale_period_basis),
  }
}

function parseCustomerRow(raw: unknown): AdminCustomerRow | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const email = str(raw.email)
  const created_at = str(raw.created_at)
  const status = str(raw.status)
  const profile_complete = boolVal(raw.profile_complete)
  const order_count = nonNegInt(raw.order_count)
  const completed_order_count = nonNegInt(raw.completed_order_count)
  const cancelled_order_count = nonNegInt(raw.cancelled_order_count)
  const lifetime_merchandise = nonNegNum(raw.lifetime_merchandise)

  if (
    !isValidCustomerUuid(id) ||
    !email ||
    !created_at ||
    !status ||
    profile_complete === null ||
    order_count === null ||
    completed_order_count === null ||
    cancelled_order_count === null ||
    lifetime_merchandise === null
  ) {
    return null
  }

  return {
    id,
    first_name: str(raw.first_name),
    last_name: str(raw.last_name),
    email,
    phone: nullableStr(raw.phone),
    created_at,
    status,
    profile_complete,
    order_count,
    completed_order_count,
    cancelled_order_count,
    lifetime_merchandise,
    last_order_at: nullableStr(raw.last_order_at),
  }
}

export function parseAdminCustomerListResponse(
  raw: unknown
): AdminCustomerListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.customers)) return null
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  if (total_count === null || limit === null || limit < 1 || offset === null) {
    return null
  }
  const customers: AdminCustomerRow[] = []
  for (const row of root.customers) {
    const parsed = parseCustomerRow(row)
    if (!parsed) return null
    customers.push(parsed)
  }
  return { total_count, limit, offset, customers }
}

export function parseAdminCustomerDetailResponse(
  raw: unknown
): AdminCustomerDetailResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.orders)) return null
  const customer = parseCustomerRow(root.customer)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  const timezone = str(root.timezone) || 'Asia/Manila'
  if (
    !customer ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null
  ) {
    return null
  }

  const orders: AdminCustomerOrderRow[] = []
  for (const row of root.orders) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const order_number = str(row.order_number)
    const status = str(row.status)
    const fulfillment_method = str(row.fulfillment_method)
    const payment_method = str(row.payment_method)
    const subtotal = nonNegNum(row.subtotal)
    const created_at = str(row.created_at)
    const updated_at = str(row.updated_at) || created_at
    if (
      !isValidCustomerUuid(id) ||
      !order_number ||
      !status ||
      !fulfillment_method ||
      !payment_method ||
      subtotal === null ||
      !created_at
    ) {
      return null
    }
    orders.push({
      id,
      order_number,
      status,
      fulfillment_method,
      payment_method,
      subtotal,
      delivery_fee: nullableNum(row.delivery_fee),
      total: nullableNum(row.total),
      created_at,
      updated_at,
    })
  }

  return { customer, orders, total_count, limit, offset, timezone }
}

export function parseAdminInventoryCostReportResponse(
  raw: unknown
): AdminInventoryCostReportResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !isRecord(root.summary) || !Array.isArray(root.batches)) {
    return null
  }

  const timezone = str(root.timezone)
  const as_of = str(root.as_of)
  const today = str(root.today)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  const s = root.summary
  const on_hand = nonNegInt(s.on_hand)
  const reserved = nonNegInt(s.reserved)
  const available_unexpired = nonNegInt(s.available_unexpired)
  const expired_pieces = nonNegInt(s.expired_pieces)
  const known_cost_pieces = nonNegInt(s.known_cost_pieces)
  const unknown_cost_pieces = nonNegInt(s.unknown_cost_pieces)
  const known_cost_basis = nonNegNum(s.known_cost_basis)

  if (
    !timezone ||
    !as_of ||
    !today ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null ||
    on_hand === null ||
    reserved === null ||
    available_unexpired === null ||
    expired_pieces === null ||
    known_cost_pieces === null ||
    unknown_cost_pieces === null ||
    known_cost_basis === null
  ) {
    return null
  }

  const batches: AdminInventoryCostBatchRow[] = []
  for (const b of root.batches) {
    if (!isRecord(b)) return null
    const batch_id = str(b.batch_id).toLowerCase()
    const variant_id = str(b.variant_id).toLowerCase()
    const batch_number = str(b.batch_number)
    const expiration_date = str(b.expiration_date)
    const received_at = str(b.received_at)
    const quantity_on_hand = nonNegInt(b.quantity_on_hand)
    const quantity_reserved = nonNegInt(b.quantity_reserved)
    const batchAvail = nonNegInt(b.available_unexpired)
    const batchExpired = nonNegInt(b.expired_pieces)
    const product_name = str(b.product_name)
    const brand_name = str(b.brand_name)
    const category_name = str(b.category_name)
    const sku = str(b.sku)
    const variant_name = str(b.variant_name)
    const effective_active = boolVal(b.effective_active)
    const expiry_status = str(b.expiry_status)

    if (
      !isValidCustomerUuid(batch_id) ||
      !isValidCustomerUuid(variant_id) ||
      !batch_number ||
      !expiration_date ||
      quantity_on_hand === null ||
      quantity_reserved === null ||
      batchAvail === null ||
      batchExpired === null ||
      !product_name ||
      !sku ||
      !variant_name ||
      effective_active === null ||
      !expiry_status
    ) {
      return null
    }

    batches.push({
      batch_id,
      variant_id,
      batch_number,
      expiration_date,
      received_at,
      quantity_on_hand,
      quantity_reserved,
      available_unexpired: batchAvail,
      expired_pieces: batchExpired,
      purchase_unit_cost: nullableNum(b.purchase_unit_cost),
      purchase_pieces_per_unit: nullableNum(b.purchase_pieces_per_unit),
      purchase_receipt_id: nullableUuid(b.purchase_receipt_id),
      cost_basis: nullableNum(b.cost_basis),
      product_name,
      brand_name,
      category_name,
      sku,
      variant_name,
      size_label: nullableStr(b.size_label),
      effective_active,
      expiry_status,
    })
  }

  return {
    timezone,
    as_of,
    today,
    total_count,
    limit,
    offset,
    summary: {
      on_hand,
      reserved,
      available_unexpired,
      expired_pieces,
      known_cost_pieces,
      unknown_cost_pieces,
      known_cost_basis,
    },
    batches,
  }
}

export function parseAdminReceivingReportResponse(
  raw: unknown
): AdminReceivingReportResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !isRecord(root.summary) || !Array.isArray(root.receipts)) {
    return null
  }

  const timezone = str(root.timezone)
  const start = str(root.start)
  const end = str(root.end)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  const receipt_count = nonNegInt(root.summary.receipt_count)
  const received_pieces = nonNegInt(root.summary.received_pieces)
  const received_cost = nonNegNum(root.summary.received_cost)

  if (
    !timezone ||
    !start ||
    !end ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null ||
    receipt_count === null ||
    received_pieces === null ||
    received_cost === null
  ) {
    return null
  }

  const receipts: AdminReceivingReportRow[] = []
  for (const r of root.receipts) {
    if (!isRecord(r)) return null
    const id = str(r.id).toLowerCase()
    const receipt_number = str(r.receipt_number)
    const purchase_order_id = str(r.purchase_order_id).toLowerCase()
    const purchase_order_number = str(r.purchase_order_number)
    const supplier_id = str(r.supplier_id).toLowerCase()
    const supplier_name = str(r.supplier_name)
    const received_at = str(r.received_at)
    const line_count = nonNegInt(r.line_count)
    const rPieces = nonNegInt(r.received_pieces)
    const rCost = nonNegNum(r.received_cost)

    if (
      !isValidCustomerUuid(id) ||
      !receipt_number ||
      !isValidCustomerUuid(purchase_order_id) ||
      !purchase_order_number ||
      !isValidCustomerUuid(supplier_id) ||
      !supplier_name ||
      !received_at ||
      line_count === null ||
      rPieces === null ||
      rCost === null
    ) {
      return null
    }

    receipts.push({
      id,
      receipt_number,
      purchase_order_id,
      purchase_order_number,
      supplier_id,
      supplier_name,
      supplier_delivery_reference: nullableStr(r.supplier_delivery_reference),
      received_at,
      received_by: nullableUuid(r.received_by),
      received_by_name: nullableStr(r.received_by_name),
      line_count,
      received_pieces: rPieces,
      received_cost: rCost,
    })
  }

  return {
    timezone,
    start,
    end,
    total_count,
    limit,
    offset,
    summary: { receipt_count, received_pieces, received_cost },
    receipts,
  }
}

export function parseAdminActivityListResponse(
  raw: unknown
): AdminActivityListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.logs)) return null

  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (
    !timezone ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null
  ) {
    return null
  }

  const entity_types = Array.isArray(root.entity_types)
    ? root.entity_types.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : []
  const actions = Array.isArray(root.actions)
    ? root.actions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : []

  const logs: AdminActivityLogRow[] = []
  for (const row of root.logs) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const action = str(row.action)
    const entity_type = str(row.entity_type)
    const description = str(row.description)
    const created_at = str(row.created_at)

    if (!isValidCustomerUuid(id) || !action || !entity_type || !created_at) {
      return null
    }

    logs.push({
      id,
      performed_by: nullableUuid(row.performed_by),
      action,
      entity_type,
      entity_id: nullableStr(row.entity_id),
      description,
      created_at,
      actor_name: nullableStr(row.actor_name),
      summary: isRecord(row.summary) ? row.summary : null,
    })
  }

  return { timezone, total_count, limit, offset, entity_types, actions, logs }
}

/**
 * Neutralizes spreadsheet formula injection on string cells before .xlsx export.
 * Prefixes cells starting with =, +, -, @, tab, or CR (even after leading spaces)
 * with a leading apostrophe so spreadsheet engines treat them strictly as text.
 */
export function sanitizeSpreadsheetCellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  if (!text) return ''
  const trimmedStart = text.replace(/^[ \u00A0]+/, '')
  const first = trimmedStart[0] ?? text[0]
  if (
    first === '=' ||
    first === '+' ||
    first === '-' ||
    first === '@' ||
    text.startsWith('\t') ||
    text.startsWith('\r')
  ) {
    return `'${text}`
  }
  return text
}

/**
 * Fetches all filtered pages up to maxRows before generating an export.
 * Refuses to silently export a truncated single page if total_count > maxRows.
 */
export async function collectAllReportPages<T>(params: {
  pageSize?: number
  maxRows?: number
  fetchPage: (
    limit: number,
    offset: number
  ) => Promise<{ total_count: number; rows: T[] }>
}): Promise<
  | { ok: true; rows: T[]; totalCount: number }
  | { ok: false; reason: 'limit_exceeded'; totalCount: number; maxRows: number }
> {
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 100))
  const maxRows = params.maxRows ?? REPORT_EXPORT_MAX_ROWS

  const first = await params.fetchPage(pageSize, 0)
  if (first.total_count > maxRows) {
    return {
      ok: false,
      reason: 'limit_exceeded',
      totalCount: first.total_count,
      maxRows,
    }
  }

  const all: T[] = [...first.rows]
  let offset = first.rows.length
  while (offset < first.total_count && first.rows.length > 0) {
    const next = await params.fetchPage(pageSize, offset)
    if (next.rows.length === 0) break
    all.push(...next.rows)
    offset += next.rows.length
    if (all.length > maxRows) {
      return {
        ok: false,
        reason: 'limit_exceeded',
        totalCount: next.total_count,
        maxRows,
      }
    }
  }

  return { ok: true, rows: all, totalCount: first.total_count }
}

export function formatNullablePercent(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'Unavailable'
  return `${val.toFixed(2)}%`
}

export function formatCostStatusBadge(status: string): {
  label: string
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
} {
  switch (status) {
    case 'known':
      return { label: 'Fully Costed', tone: 'success' }
    case 'partial':
      return { label: 'Partially Costed', tone: 'warning' }
    case 'unknown':
      return { label: 'Unknown Cost', tone: 'neutral' }
    case 'review_required':
      return { label: 'Review Required', tone: 'danger' }
    default:
      return { label: status || 'Unknown', tone: 'neutral' }
  }
}

export function formatCustomerStatusBadge(status: string): {
  label: string
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
} {
  switch (status) {
    case 'verified':
      return { label: 'Verified', tone: 'success' }
    case 'unverified':
      return { label: 'Unverified', tone: 'warning' }
    case 'disabled':
      return { label: 'Disabled', tone: 'danger' }
    default:
      return { label: status || 'Unknown', tone: 'neutral' }
  }
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

export function classifyAdminReportError(
  error: unknown
): ClassifiedAdminReportError {
  const errObj = isRecord(error) ? error : {}
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : ''
  const rawCode = typeof errObj.code === 'string' ? errObj.code.trim() : ''
  const status =
    typeof errObj.statusCode === 'number'
      ? errObj.statusCode
      : typeof errObj.status === 'number'
        ? errObj.status
        : null

  const gfhCode =
    extractGfhCode(rawMessage) || (rawCode.startsWith('GFH_') ? rawCode : '')

  switch (gfhCode) {
    case 'GFH_AUTH_REQUIRED':
      return {
        code: 'GFH_AUTH_REQUIRED',
        requiresAuthRecheck: true,
        userMessage: 'Your administrator session has expired. Please sign in again.',
      }
    case 'GFH_ADMIN_REQUIRED':
      return {
        code: 'GFH_ADMIN_REQUIRED',
        requiresAuthRecheck: true,
        userMessage: 'Administrator privileges are required to view reports.',
      }
    case 'GFH_INVALID_REPORT_FILTER':
    case 'GFH_INVALID_ADMIN_FILTER':
      return {
        code: gfhCode,
        userMessage:
          'One or more report date ranges or filter parameters are invalid. Check start/end dates (Asia/Manila, max 3,659-day span, not in the future).',
      }
    case 'GFH_REPORT_SALE_NOT_FOUND':
      return {
        code: 'GFH_REPORT_SALE_NOT_FOUND',
        isNotFound: true,
        userMessage: 'The requested sales transaction was not found.',
      }
    case 'GFH_REPORT_CUSTOMER_NOT_FOUND':
      return {
        code: 'GFH_REPORT_CUSTOMER_NOT_FOUND',
        isNotFound: true,
        userMessage: 'The requested registered customer account was not found.',
      }
  }

  const lower = rawMessage.toLowerCase()
  const upperCode = rawCode.toUpperCase()
  if (
    status === 401 ||
    upperCode === 'PGRST301' ||
    upperCode === 'PGRST302' ||
    lower.includes('jwt') ||
    lower.includes('session_not_found') ||
    lower.includes('auth session missing') ||
    lower.includes('not authenticated')
  ) {
    return {
      code: 'GFH_AUTH_REQUIRED',
      requiresAuthRecheck: true,
      userMessage: 'Your administrator session has expired. Please sign in again.',
    }
  }

  if (
    lower.includes('could not find the function') ||
    upperCode === 'PGRST202' ||
    upperCode === '42883'
  ) {
    return {
      code: 'RPC_UNAVAILABLE',
      userMessage: 'Required reporting RPC is currently unavailable.',
    }
  }

  return {
    code: 'NETWORK_UNCERTAIN',
    userMessage: 'Unable to load report data right now. Please try again.',
  }
}
