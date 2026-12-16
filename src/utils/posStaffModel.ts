import { productDisplayLabel } from './variantPresentation.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import { isRecord } from './storage.ts'
import type { WholesaleUnitName } from './adminCatalogModel.ts'

export const POS_STAFF_LIMITS = {
  emailMax: 254,
  displayNameMax: 180,
  customerNameMax: 180,
  reasonMax: 500,
  maxItemsPerSale: 50,
  maxSaleAmountPesos: 9_999_999_999.99,
  maxSaleAmountCents: 999_999_999_999,
} as const

export type StaffStatus = 'invited' | 'active' | 'suspended' | 'cancelled'
export type StaffListStatusFilter = 'all' | StaffStatus
export type StaffLifecycleAction =
  | 'activate'
  | 'suspend'
  | 'reactivate'
  | 'cancel_invite'
  | 'reopen_invite'
  | 'rename'

export type AdminStaffRow = {
  id: string
  email: string
  display_name: string
  user_id: string | null
  status: StaffStatus
  row_version: number
  created_by: string | null
  created_at: string
  updated_at: string
  activated_at: string | null
  access_since: string | null
  status_reason: string | null
  enrollment_ready: boolean
  login_eligible: boolean
  sales_count: number
}

export type AdminStaffCounts = {
  total: number
  invited: number
  active: number
  suspended: number
  cancelled: number
}

export type AdminStaffListResponse = {
  total_count: number
  limit: number
  offset: number
  staff: AdminStaffRow[]
  counts: AdminStaffCounts
}

export type AdminInviteStaffParams = {
  p_request_id: string
  p_id: string
  p_data: {
    email: string
    display_name: string
  }
}

export type AdminStaffMutationResponse = {
  staff: AdminStaffRow
  replayed: boolean
}

export type AdminStaffActionParams = {
  p_request_id: string
  p_id: string
  p_expected_version: number
  p_action: StaffLifecycleAction
  p_data: { display_name: string } | { reason: string }
}

export type FrozenStaffInviteSubmission = {
  ownerId: string
  staffId: string
  requestId: string
  payload: AdminInviteStaffParams
}

export type FrozenStaffActionSubmission = {
  ownerId: string
  staffId: string
  action: StaffLifecycleAction
  requestId: string
  expectedVersion: number
  payload: AdminStaffActionParams
}

export type PosCatalogFilterOption = {
  id: string
  name: string
}

export type PosCatalogUnit = {
  selling_unit_id: string
  variant_id: string
  unit_name: WholesaleUnitName
  pieces_per_unit: number
  unit_price: number
  is_online_enabled: boolean
  sku: string
  variant_name: string
  size_label: string | null
  image_path: string | null
  product_id: string
  product_name: string
  brand_id: string | null
  brand_name: string
  category_id: string | null
  category_name: string
  available_pieces: number
  available_units: number
}

export type PosCatalogResponse = {
  today: string
  timezone: string
  total_count: number
  limit: number
  offset: number
  units: PosCatalogUnit[]
  categories: PosCatalogFilterOption[]
  brands: PosCatalogFilterOption[]
}

export type PosSaleRecord = {
  id: string
  sale_number: string
  order_id: string | null
  sales_channel: 'walk_in' | 'online' | string
  customer_name: string | null
  processed_by: string | null
  subtotal: number
  delivery_fee: number
  total: number
  created_at: string
}

export type PosSaleItemRecord = {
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
}

export type PosPaymentRecord = {
  id: string
  order_id: string | null
  sale_id: string | null
  sale_channel: 'walk_in' | 'online' | string
  payment_method: string
  amount: number
  payment_status: string
  reference_number: string | null
  confirmed_at: string | null
  created_at: string
}

export type PosReceipt = {
  sale: PosSaleRecord
  items: PosSaleItemRecord[]
  payment: PosPaymentRecord
  cash_received: number
  change_given: number
  operator_name: string
  timezone: string
}

export type PosCompleteSaleItemInput = {
  selling_unit_id: string
  quantity: number
  expected_unit_price: number
}

export type PosCompleteSaleParams = {
  p_request_id: string
  p_data: {
    customer_name: string | null
    cash_received: number
    items: PosCompleteSaleItemInput[]
  }
}

export type PosCompleteSaleResponse = {
  receipt: PosReceipt
  replayed: boolean
}

export type PosSaleByRequestResponse = {
  found: boolean
  receipt: PosReceipt | null
}

export type PosSalesListRow = {
  id: string
  sale_number: string
  sales_channel: string
  customer_name: string | null
  processed_by: string | null
  subtotal: number
  delivery_fee: number
  total: number
  created_at: string
  operator_name: string
  cash_received: number
  change_given: number
  payment_reference: string | null
  line_count: number
}

export type PosSalesListResponse = {
  timezone: string
  total_count: number
  total_sales: number
  limit: number
  offset: number
  sales: PosSalesListRow[]
}

export type PosCartLine = {
  selling_unit_id: string
  variant_id: string
  unit_name: WholesaleUnitName
  pieces_per_unit: number
  unit_price: number
  sku: string
  variant_name: string
  size_label: string | null
  image_path: string | null
  product_name: string
  brand_name: string
  available_pieces: number
  quantity: number
}

export type PosCartSummary = {
  lineCount: number
  totalUnits: number
  totalPieces: number
  subtotalCents: number
  subtotalPesos: number
  variantDemand: Map<
    string,
    {
      variantName: string
      requestedPieces: number
      availablePieces: number
      exceeds: boolean
    }
  >
  hasStockConflict: boolean
}

export type FrozenPosSaleSubmission = {
  ownerId: string
  requestId: string
  payload: PosCompleteSaleParams
}

export type PosStaffErrorCode =
  | 'GFH_AUTH_REQUIRED'
  | 'GFH_ADMIN_REQUIRED'
  | 'GFH_POS_ACCESS_DENIED'
  | 'GFH_STAFF_INACTIVE'
  | 'GFH_INVALID_STAFF_EMAIL'
  | 'GFH_STAFF_EMAIL_ALREADY_REGISTERED'
  | 'GFH_STAFF_DUPLICATE'
  | 'GFH_STAFF_NOT_FOUND'
  | 'GFH_STAFF_ENROLLMENT_NOT_READY'
  | 'GFH_INVALID_STAFF_TRANSITION'
  | 'GFH_INVALID_POS_ITEMS'
  | 'GFH_INSUFFICIENT_CASH'
  | 'GFH_POS_SALE_NOT_FOUND'
  | 'GFH_ADMIN_REQUEST_CONFLICT'
  | 'GFH_ADMIN_VERSION_CHANGED'
  | 'GFH_INVALID_ADMIN_DATA'
  | 'GFH_INVALID_ADMIN_REQUEST'
  | 'GFH_INVALID_ADMIN_FILTER'
  | 'GFH_DUPLICATE_SELLING_UNIT'
  | 'GFH_ITEM_UNAVAILABLE'
  | 'GFH_PRICE_CHANGED'
  | 'GFH_STOCK_LIMIT'
  | 'GFH_INSUFFICIENT_STOCK'
  | 'GFH_INVENTORY_CONFLICT'
  | 'GFH_INVENTORY_INCONSISTENT'
  | 'GFH_ORDER_AMOUNT_TOO_LARGE'
  | 'RPC_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'NETWORK_UNCERTAIN'

export type ClassifiedPosStaffError = {
  code: PosStaffErrorCode
  userMessage: string
  requiresAuthRecheck?: boolean
  shouldRefresh?: boolean
  isVersionConflict?: boolean
  isConflictStop?: boolean
  isNotFound?: boolean
  isUncertain?: boolean
}

const VALID_STAFF_STATUSES = new Set<StaffStatus>([
  'invited',
  'active',
  'suspended',
  'cancelled',
])

const VALID_UNIT_NAMES = new Set<WholesaleUnitName>(['pack', 'box', 'case'])
const MONEY_REGEX = /^\d+(?:\.\d{1,2})?$/
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i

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
  const trimmed = val.trim()
  return trimmed || null
}

function boolVal(val: unknown): boolean | null {
  return typeof val === 'boolean' ? val : null
}

function nonNegInt(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null
  const t = Math.trunc(val)
  return t === val && t >= 0 ? t : null
}

function posInt(val: unknown): number | null {
  const n = nonNegInt(val)
  return n !== null && n >= 1 ? n : null
}

function nonNegNum(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return null
  return val
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

export function generatePosStaffUuid(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function pesosToCents(amount: number): number {
  return Math.round(amount * 100)
}

export function centsToPesos(cents: number): number {
  return Math.round(cents) / 100
}

export function parsePositiveMoneyToCents(raw: string): number | null {
  const trimmed = raw.trim()
  if (!MONEY_REGEX.test(trimmed)) return null
  const [wholePart, fracPart = ''] = trimmed.split('.')
  const whole = Number(wholePart)
  const frac = Number(fracPart.padEnd(2, '0'))
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return null
  const cents = whole * 100 + frac
  if (!Number.isSafeInteger(cents) || cents <= 0) return null
  return cents
}

function parseStaffRow(raw: unknown): AdminStaffRow | null {
  if (!isRecord(raw)) return null

  const id = str(raw.id).toLowerCase()
  const email = str(raw.email)
  const display_name = str(raw.display_name)
  const rawUserId =
    raw.user_id === null || raw.user_id === undefined
      ? null
      : str(raw.user_id).toLowerCase()
  const status = str(raw.status) as StaffStatus
  const row_version = nonNegInt(raw.row_version)
  const created_by = nullableStr(raw.created_by)
  const created_at = str(raw.created_at)
  const updated_at = str(raw.updated_at) || created_at
  const enrollment_ready = boolVal(raw.enrollment_ready)
  const login_eligible = boolVal(raw.login_eligible)
  const sales_count = nonNegInt(raw.sales_count) ?? 0

  if (
    !isValidCustomerUuid(id) ||
    !email ||
    !display_name ||
    (rawUserId !== null && !isValidCustomerUuid(rawUserId)) ||
    !VALID_STAFF_STATUSES.has(status) ||
    row_version === null ||
    !created_at ||
    !updated_at ||
    enrollment_ready === null ||
    login_eligible === null
  ) {
    return null
  }

  return {
    id,
    email,
    display_name,
    user_id: rawUserId,
    status,
    row_version,
    created_by: created_by ? created_by.toLowerCase() : null,
    created_at,
    updated_at,
    activated_at: nullableStr(raw.activated_at),
    access_since: nullableStr(raw.access_since),
    status_reason: nullableStr(raw.status_reason),
    enrollment_ready,
    login_eligible,
    sales_count,
  }
}

export function parseAdminStaffListResponse(
  raw: unknown
): AdminStaffListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.staff) || !isRecord(root.counts)) return null

  const total_count = nonNegInt(root.total_count)
  const limit = posInt(root.limit)
  const offset = nonNegInt(root.offset)
  const total = nonNegInt(root.counts.total)
  const invited = nonNegInt(root.counts.invited)
  const active = nonNegInt(root.counts.active)
  const suspended = nonNegInt(root.counts.suspended)
  const cancelled = nonNegInt(root.counts.cancelled)

  if (
    total_count === null ||
    limit === null ||
    offset === null ||
    total === null ||
    invited === null ||
    active === null ||
    suspended === null ||
    cancelled === null
  ) {
    return null
  }

  const staff: AdminStaffRow[] = []
  for (const row of root.staff) {
    const parsed = parseStaffRow(row)
    if (!parsed) return null
    staff.push(parsed)
  }

  return {
    total_count,
    limit,
    offset,
    staff,
    counts: { total, invited, active, suspended, cancelled },
  }
}

export function parseAdminStaffMutationResponse(
  raw: unknown
): AdminStaffMutationResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const staff = parseStaffRow(root.staff)
  const replayed = boolVal(root.replayed)
  if (!staff || replayed === null) return null
  return { staff, replayed }
}

export function parsePosCatalogResponse(raw: unknown): PosCatalogResponse | null {
  const root = unwrapRecord(raw)
  if (
    !root ||
    !Array.isArray(root.units) ||
    !Array.isArray(root.categories) ||
    !Array.isArray(root.brands)
  ) {
    return null
  }

  const today = str(root.today)
  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const limit = posInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (!today || !timezone || total_count === null || limit === null || offset === null) {
    return null
  }

  const categories: PosCatalogFilterOption[] = []
  for (const c of root.categories) {
    if (!isRecord(c)) return null
    const id = str(c.id).toLowerCase()
    const name = str(c.name)
    if (!isValidCustomerUuid(id) || !name) return null
    categories.push({ id, name })
  }

  const brands: PosCatalogFilterOption[] = []
  for (const b of root.brands) {
    if (!isRecord(b)) return null
    const id = str(b.id).toLowerCase()
    const name = str(b.name)
    if (!isValidCustomerUuid(id) || !name) return null
    brands.push({ id, name })
  }

  const units: PosCatalogUnit[] = []
  for (const u of root.units) {
    if (!isRecord(u)) return null
    const selling_unit_id = str(u.selling_unit_id).toLowerCase()
    const variant_id = str(u.variant_id).toLowerCase()
    const unit_name = str(u.unit_name).toLowerCase() as WholesaleUnitName
    const pieces_per_unit = posInt(u.pieces_per_unit)
    const unit_price = nonNegNum(u.unit_price)
    const is_online_enabled = boolVal(u.is_online_enabled)
    const sku = str(u.sku)
    const variant_name = str(u.variant_name)
    const product_id = str(u.product_id).toLowerCase()
    const product_name = str(u.product_name)
    const brand_name = str(u.brand_name)
    const category_name = str(u.category_name)
    const available_pieces = nonNegInt(u.available_pieces)
    const available_units = nonNegInt(u.available_units)
    const rawBrandId = nullableStr(u.brand_id)
    const rawCatId = nullableStr(u.category_id)

    if (
      !isValidCustomerUuid(selling_unit_id) ||
      !isValidCustomerUuid(variant_id) ||
      !VALID_UNIT_NAMES.has(unit_name) ||
      pieces_per_unit === null ||
      pieces_per_unit < 2 ||
      unit_price === null ||
      unit_price <= 0 ||
      is_online_enabled === null ||
      !sku ||
      !variant_name ||
      !isValidCustomerUuid(product_id) ||
      !product_name ||
      !brand_name ||
      !category_name ||
      available_pieces === null ||
      available_units === null || available_units !== Math.floor(available_pieces / pieces_per_unit)
    ) {
      return null
    }

    if (unit_name !== 'case') continue
    units.push({
      selling_unit_id,
      variant_id,
      unit_name,
      pieces_per_unit,
      unit_price,
      is_online_enabled,
      sku,
      variant_name,
      size_label: nullableStr(u.size_label),
      image_path: nullableStr(u.image_path),
      product_id,
      product_name,
      brand_id:
        rawBrandId && isValidCustomerUuid(rawBrandId)
          ? rawBrandId.toLowerCase()
          : null,
      brand_name,
      category_id:
        rawCatId && isValidCustomerUuid(rawCatId) ? rawCatId.toLowerCase() : null,
      category_name,
      available_pieces,
      available_units,
    })
  }

  return {
    today,
    timezone,
    total_count,
    limit,
    offset,
    units,
    categories,
    brands,
  }
}

export function parsePosReceipt(raw: unknown): PosReceipt | null {
  const root = unwrapRecord(raw)
  if (
    !root ||
    !isRecord(root.sale) ||
    !Array.isArray(root.items) ||
    !isRecord(root.payment)
  ) {
    return null
  }

  const s = root.sale
  const saleId = str(s.id).toLowerCase()
  const saleNumber = str(s.sale_number)
  const salesChannel = str(s.sales_channel)
  const subtotal = nonNegNum(s.subtotal)
  const delivery_fee = nonNegNum(s.delivery_fee)
  const total = nonNegNum(s.total)
  const created_at = str(s.created_at)

  if (
    !isValidCustomerUuid(saleId) ||
    !saleNumber ||
    !salesChannel ||
    subtotal === null ||
    delivery_fee === null ||
    total === null ||
    !created_at
  ) {
    return null
  }

  const rawOrderId = nullableStr(s.order_id)
  const rawProcessedBy = nullableStr(s.processed_by)

  const items: PosSaleItemRecord[] = []
  for (const item of root.items) {
    if (!isRecord(item)) return null
    const id = str(item.id).toLowerCase()
    const sale_id = str(item.sale_id).toLowerCase()
    const variant_id = str(item.variant_id).toLowerCase()
    const selling_unit_id = str(item.selling_unit_id).toLowerCase()
    const product_name = str(item.product_name)
    const variant_name = str(item.variant_name)
    const unit_name = str(item.unit_name)
    const pieces_per_unit = posInt(item.pieces_per_unit)
    const quantity = posInt(item.quantity)
    const unit_price = nonNegNum(item.unit_price)
    const total_pieces = posInt(item.total_pieces)
    const line_total = nonNegNum(item.line_total)
    const itemCreatedAt = str(item.created_at) || created_at
    const rawOrderItemId = nullableStr(item.order_item_id)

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
      line_total === null
    ) {
      return null
    }

    items.push({
      id,
      sale_id,
      order_item_id:
        rawOrderItemId && isValidCustomerUuid(rawOrderItemId)
          ? rawOrderItemId.toLowerCase()
          : null,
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
      created_at: itemCreatedAt,
    })
  }

  const p = root.payment
  const payId = str(p.id).toLowerCase()
  const payMethod = str(p.payment_method)
  const payAmount = nonNegNum(p.amount)
  const payStatus = str(p.payment_status)
  const payChannel = str(p.sale_channel) || salesChannel
  const payCreatedAt = str(p.created_at) || created_at
  const rawPayOrderId = nullableStr(p.order_id)
  const rawPaySaleId = nullableStr(p.sale_id)

  if (
    !isValidCustomerUuid(payId) ||
    !payMethod ||
    payAmount === null ||
    !payStatus
  ) {
    return null
  }

  const cash_received = nonNegNum(root.cash_received)
  const change_given = nonNegNum(root.change_given)
  const operator_name = str(root.operator_name) || 'GFH Staff'
  const timezone = str(root.timezone) || 'Asia/Manila'

  if (cash_received === null || change_given === null) {
    return null
  }

  return {
    sale: {
      id: saleId,
      sale_number: saleNumber,
      order_id:
        rawOrderId && isValidCustomerUuid(rawOrderId)
          ? rawOrderId.toLowerCase()
          : null,
      sales_channel: salesChannel,
      customer_name: nullableStr(s.customer_name),
      processed_by:
        rawProcessedBy && isValidCustomerUuid(rawProcessedBy)
          ? rawProcessedBy.toLowerCase()
          : null,
      subtotal,
      delivery_fee,
      total,
      created_at,
    },
    items,
    payment: {
      id: payId,
      order_id:
        rawPayOrderId && isValidCustomerUuid(rawPayOrderId)
          ? rawPayOrderId.toLowerCase()
          : null,
      sale_id:
        rawPaySaleId && isValidCustomerUuid(rawPaySaleId)
          ? rawPaySaleId.toLowerCase()
          : null,
      sale_channel: payChannel,
      payment_method: payMethod,
      amount: payAmount,
      payment_status: payStatus,
      reference_number: nullableStr(p.reference_number),
      confirmed_at: nullableStr(p.confirmed_at),
      created_at: payCreatedAt,
    },
    cash_received,
    change_given,
    operator_name,
    timezone,
  }
}

export function parsePosCompleteSaleResponse(
  raw: unknown
): PosCompleteSaleResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const receipt = parsePosReceipt(root.receipt)
  const replayed = boolVal(root.replayed)
  if (!receipt || replayed === null) return null
  return { receipt, replayed }
}

export function parsePosSaleByRequestResponse(
  raw: unknown
): PosSaleByRequestResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const found = boolVal(root.found)
  if (found === null) return null
  if (!found) {
    return { found: false, receipt: null }
  }
  const receipt = parsePosReceipt(root.receipt)
  if (!receipt) return null
  return { found: true, receipt }
}

export function parsePosSalesListResponse(
  raw: unknown
): PosSalesListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.sales)) return null

  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const total_sales = nonNegNum(root.total_sales)
  const limit = posInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (
    !timezone ||
    total_count === null ||
    total_sales === null ||
    limit === null ||
    offset === null
  ) {
    return null
  }

  const sales: PosSalesListRow[] = []
  for (const row of root.sales) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const sale_number = str(row.sale_number)
    const sales_channel = str(row.sales_channel)
    const subtotal = nonNegNum(row.subtotal)
    const delivery_fee = nonNegNum(row.delivery_fee)
    const total = nonNegNum(row.total)
    const created_at = str(row.created_at)
    const operator_name = str(row.operator_name) || 'GFH Staff'
    const cash_received = nonNegNum(row.cash_received)
    const change_given = nonNegNum(row.change_given)
    const line_count = nonNegInt(row.line_count)
    const rawProcessedBy = nullableStr(row.processed_by)

    if (
      !isValidCustomerUuid(id) ||
      !sale_number ||
      !sales_channel ||
      subtotal === null ||
      delivery_fee === null ||
      total === null ||
      !created_at ||
      cash_received === null ||
      change_given === null ||
      line_count === null
    ) {
      return null
    }

    sales.push({
      id,
      sale_number,
      sales_channel,
      customer_name: nullableStr(row.customer_name),
      processed_by:
        rawProcessedBy && isValidCustomerUuid(rawProcessedBy)
          ? rawProcessedBy.toLowerCase()
          : null,
      subtotal,
      delivery_fee,
      total,
      created_at,
      operator_name,
      cash_received,
      change_given,
      payment_reference: nullableStr(row.payment_reference),
      line_count,
    })
  }

  return { timezone, total_count, total_sales, limit, offset, sales }
}

export function validateStaffInviteForm(input: {
  email: string
  displayName: string
}):
  | { ok: true; data: { email: string; display_name: string } }
  | { ok: false; message: string } {
  const email = input.email.trim().toLowerCase()
  const displayName = input.displayName.trim()

  if (!email) {
    return { ok: false, message: 'Employee email address is required.' }
  }
  if (
    email.length > POS_STAFF_LIMITS.emailMax ||
    hasControlChars(email) ||
    !EMAIL_REGEX.test(email)
  ) {
    return {
      ok: false,
      message: `Enter a valid email address (maximum ${POS_STAFF_LIMITS.emailMax} characters).`,
    }
  }
  if (!displayName) {
    return { ok: false, message: 'Employee display name is required.' }
  }
  if (
    displayName.length > POS_STAFF_LIMITS.displayNameMax ||
    hasControlChars(displayName)
  ) {
    return {
      ok: false,
      message: `Display name must be at most ${POS_STAFF_LIMITS.displayNameMax} characters.`,
    }
  }

  return { ok: true, data: { email, display_name: displayName } }
}

export function validateStaffActionForm(input: {
  row: AdminStaffRow
  action: StaffLifecycleAction
  displayName?: string
  reason?: string
}):
  | { ok: true; data: { display_name: string } | { reason: string } }
  | { ok: false; message: string } {
  const allowed = getAllowedStaffActions(input.row)
  if (!allowed.includes(input.action)) {
    return {
      ok: false,
      message: `Action "${input.action}" is not allowed for status "${input.row.status}".`,
    }
  }

  if (input.action === 'activate' && !input.row.enrollment_ready) {
    return {
      ok: false,
      message:
        'Employee must complete email verification through Staff Registration before activation.',
    }
  }

  if (input.action === 'rename') {
    const displayName = (input.displayName ?? '').trim()
    if (!displayName) {
      return { ok: false, message: 'Display name is required.' }
    }
    if (
      displayName.length > POS_STAFF_LIMITS.displayNameMax ||
      hasControlChars(displayName)
    ) {
      return {
        ok: false,
        message: `Display name must be at most ${POS_STAFF_LIMITS.displayNameMax} characters.`,
      }
    }
    return { ok: true, data: { display_name: displayName } }
  }

  const reason = (input.reason ?? '').trim()
  if (!reason) {
    return { ok: false, message: 'Please enter a brief audit reason.' }
  }
  if (reason.length > POS_STAFF_LIMITS.reasonMax || hasControlChars(reason)) {
    return {
      ok: false,
      message: `Reason must be at most ${POS_STAFF_LIMITS.reasonMax} characters without control characters.`,
    }
  }

  return { ok: true, data: { reason } }
}

export function getAllowedStaffActions(
  row: AdminStaffRow
): StaffLifecycleAction[] {
  const actions: StaffLifecycleAction[] = ['rename']
  switch (row.status) {
    case 'invited':
      if (row.enrollment_ready) {
        actions.push('activate')
      }
      actions.push('cancel_invite')
      break
    case 'active':
      actions.push('suspend')
      break
    case 'suspended':
      actions.push('reactivate')
      break
    case 'cancelled':
      actions.push('reopen_invite')
      break
  }
  return actions
}

export function createFrozenStaffInviteSubmission(params: {
  ownerId: string
  data: { email: string; display_name: string }
}): FrozenStaffInviteSubmission {
  const staffId = generatePosStaffUuid()
  const requestId = generatePosStaffUuid()
  return {
    ownerId: params.ownerId,
    staffId,
    requestId,
    payload: {
      p_request_id: requestId,
      p_id: staffId,
      p_data: {
        email: params.data.email,
        display_name: params.data.display_name,
      },
    },
  }
}

export function createFrozenStaffActionSubmission(params: {
  ownerId: string
  row: AdminStaffRow
  action: StaffLifecycleAction
  data: { display_name: string } | { reason: string }
}): FrozenStaffActionSubmission {
  const requestId = generatePosStaffUuid()
  return {
    ownerId: params.ownerId,
    staffId: params.row.id,
    action: params.action,
    requestId,
    expectedVersion: params.row.row_version,
    payload: {
      p_request_id: requestId,
      p_id: params.row.id,
      p_expected_version: params.row.row_version,
      p_action: params.action,
      p_data: params.data,
    },
  }
}

export function computePosCartTotals(items: readonly PosCartLine[]): PosCartSummary {
  let totalUnits = 0
  let totalPieces = 0
  let subtotalCents = 0
  const variantDemand: PosCartSummary['variantDemand'] = new Map()

  for (const line of items) {
    const qty = Number.isSafeInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0
    const linePieces = qty * line.pieces_per_unit
    totalUnits += qty
    totalPieces += linePieces
    subtotalCents += qty * pesosToCents(line.unit_price)

    const prev = variantDemand.get(line.variant_id)
    const nextRequested = (prev?.requestedPieces ?? 0) + linePieces
    const minAvail = prev
      ? Math.min(prev.availablePieces, line.available_pieces)
      : line.available_pieces
    variantDemand.set(line.variant_id, {
      variantName: productDisplayLabel(line.product_name, line.variant_name, line.size_label),
      requestedPieces: nextRequested,
      availablePieces: minAvail,
      exceeds: nextRequested > minAvail,
    })
  }

  let hasStockConflict = false
  for (const demand of variantDemand.values()) {
    if (demand.exceeds) {
      hasStockConflict = true
      break
    }
  }

  return {
    lineCount: items.length,
    totalUnits,
    totalPieces,
    subtotalCents,
    subtotalPesos: centsToPesos(subtotalCents),
    variantDemand,
    hasStockConflict,
  }
}

export function validatePosCartAndTender(input: {
  items: readonly PosCartLine[]
  customerName: string
  cashReceivedRaw: string
}):
  | {
      ok: true
      customerName: string | null
      cashReceivedCents: number
      cashReceivedPesos: number
      totalCents: number
      totalPesos: number
      changeGivenCents: number
      changeGivenPesos: number
      summary: PosCartSummary
    }
  | { ok: false; message: string } {
  if (input.items.length === 0) {
    return { ok: false, message: 'Add at least one wholesale item to complete the sale.' }
  }
  if (input.items.length > POS_STAFF_LIMITS.maxItemsPerSale) {
    return {
      ok: false,
      message: `Maximum ${POS_STAFF_LIMITS.maxItemsPerSale} distinct selling units per walk-in sale.`,
    }
  }

  const seenUnits = new Set<string>()
  for (const line of input.items) {
    if (!isValidCustomerUuid(line.selling_unit_id)) {
      return { ok: false, message: 'Invalid selling unit selected in cart.' }
    }
    if (seenUnits.has(line.selling_unit_id)) {
      return { ok: false, message: 'Duplicate selling units cannot appear in the same POS cart.' }
    }
    seenUnits.add(line.selling_unit_id)

    if (line.unit_name !== 'case' || !Number.isSafeInteger(line.pieces_per_unit) || line.pieces_per_unit < 2) {
      return { ok: false, message: 'Select an active case configuration for each POS line.' }
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
      return {
        ok: false,
        message: `Enter a positive whole quantity for ${line.product_name} (${line.unit_name}).`,
      }
    }
    if (!Number.isFinite(line.unit_price) || line.unit_price <= 0) {
      return {
        ok: false,
        message: `Invalid selling price for ${line.product_name} (${line.unit_name}).`,
      }
    }
  }

  const cleanCustomer = input.customerName.trim()
  if (
    cleanCustomer.length > POS_STAFF_LIMITS.customerNameMax ||
    hasControlChars(cleanCustomer)
  ) {
    return {
      ok: false,
      message: `Walk-in customer name must be at most ${POS_STAFF_LIMITS.customerNameMax} characters.`,
    }
  }

  const summary = computePosCartTotals(input.items)
  for (const demand of summary.variantDemand.values()) {
    if (demand.exceeds) {
      return {
        ok: false,
        message: `Insufficient stock for ${demand.variantName}: cart requires ${demand.requestedPieces.toLocaleString('en-US')} pcs, but only ${demand.availablePieces.toLocaleString('en-US')} sellable pcs remain.`,
      }
    }
  }

  if (summary.subtotalCents > POS_STAFF_LIMITS.maxSaleAmountCents) {
    return {
      ok: false,
      message: 'Sale total exceeds the maximum transaction limit of ₱9,999,999,999.99.',
    }
  }

  const cashCents = parsePositiveMoneyToCents(input.cashReceivedRaw)
  if (cashCents === null) {
    return {
      ok: false,
      message: 'Enter a valid cash amount received (positive pesos with up to 2 decimal places).',
    }
  }

  if (cashCents < summary.subtotalCents) {
    return {
      ok: false,
      message: `Insufficient cash tendered. Sale total is ₱${summary.subtotalPesos.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    }
  }

  const changeCents = cashCents - summary.subtotalCents
  return {
    ok: true,
    customerName: cleanCustomer || null,
    cashReceivedCents: cashCents,
    cashReceivedPesos: centsToPesos(cashCents),
    totalCents: summary.subtotalCents,
    totalPesos: summary.subtotalPesos,
    changeGivenCents: changeCents,
    changeGivenPesos: centsToPesos(changeCents),
    summary,
  }
}

export function createFrozenPosSaleSubmission(params: {
  ownerId: string
  customerName: string | null
  cashReceivedPesos: number
  items: readonly PosCartLine[]
}): FrozenPosSaleSubmission {
  const requestId = generatePosStaffUuid()
  return {
    ownerId: params.ownerId,
    requestId,
    payload: {
      p_request_id: requestId,
      p_data: {
        customer_name: params.customerName,
        cash_received: Number(params.cashReceivedPesos.toFixed(2)),
        items: params.items.map((line) => ({
          selling_unit_id: line.selling_unit_id,
          quantity: Math.trunc(line.quantity),
          expected_unit_price: Number(line.unit_price.toFixed(2)),
        })),
      },
    },
  }
}

export function formatStaffStatus(status: StaffStatus): {
  label: string
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
} {
  switch (status) {
    case 'invited':
      return { label: 'Invited', tone: 'info' }
    case 'active':
      return { label: 'Active', tone: 'success' }
    case 'suspended':
      return { label: 'Suspended', tone: 'danger' }
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' }
  }
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

export function classifyPosStaffError(error: unknown): ClassifiedPosStaffError {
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
        userMessage: 'Your employee session has expired. Please sign in again.',
      }
    case 'GFH_STAFF_INACTIVE':
      return {
        code: 'GFH_STAFF_INACTIVE',
        requiresAuthRecheck: true,
        userMessage:
          'Your staff access is inactive or suspended. Please contact an administrator.',
      }
    case 'GFH_ADMIN_REQUIRED':
      return {
        code: 'GFH_ADMIN_REQUIRED',
        requiresAuthRecheck: true,
        userMessage: 'Administrator privileges are required for this operation.',
      }
    case 'GFH_POS_ACCESS_DENIED':
      return {
        code: 'GFH_POS_ACCESS_DENIED',
        requiresAuthRecheck: true,
        userMessage: 'Your account is not authorized for this POS or receipt operation.',
      }
    case 'GFH_INVALID_STAFF_EMAIL':
      return {
        code: 'GFH_INVALID_STAFF_EMAIL',
        userMessage: 'Enter a valid employee email address (maximum 254 characters).',
      }
    case 'GFH_STAFF_EMAIL_ALREADY_REGISTERED':
      return {
        code: 'GFH_STAFF_EMAIL_ALREADY_REGISTERED',
        userMessage:
          'That email is already registered on an existing account. Staff enrollments require a dedicated, unregistered employee email.',
      }
    case 'GFH_STAFF_DUPLICATE':
      return {
        code: 'GFH_STAFF_DUPLICATE',
        userMessage: 'A staff enrollment or record already exists for that email or user.',
      }
    case 'GFH_STAFF_NOT_FOUND':
      return {
        code: 'GFH_STAFF_NOT_FOUND',
        isNotFound: true,
        shouldRefresh: true,
        userMessage: 'The requested staff record was not found.',
      }
    case 'GFH_STAFF_ENROLLMENT_NOT_READY':
      return {
        code: 'GFH_STAFF_ENROLLMENT_NOT_READY',
        shouldRefresh: true,
        userMessage:
          'This employee has not yet completed verified account registration after the enrollment was created.',
      }
    case 'GFH_INVALID_STAFF_TRANSITION':
      return {
        code: 'GFH_INVALID_STAFF_TRANSITION',
        shouldRefresh: true,
        userMessage:
          'This staff status transition is no longer valid. Latest staff details have been refreshed.',
      }
    case 'GFH_INVALID_POS_ITEMS':
      return {
        code: 'GFH_INVALID_POS_ITEMS',
        userMessage:
          'POS cart must contain 1 to 50 valid active wholesale selling units with positive whole quantities.',
      }
    case 'GFH_INSUFFICIENT_CASH':
      return {
        code: 'GFH_INSUFFICIENT_CASH',
        userMessage: 'Cash received is less than the authoritative sale total.',
      }
    case 'GFH_POS_SALE_NOT_FOUND':
      return {
        code: 'GFH_POS_SALE_NOT_FOUND',
        isNotFound: true,
        userMessage:
          'This POS receipt was not found or is outside your account scope.',
      }
    case 'GFH_ADMIN_REQUEST_CONFLICT':
      return {
        code: 'GFH_ADMIN_REQUEST_CONFLICT',
        isConflictStop: true,
        shouldRefresh: true,
        userMessage:
          'This request ID was already submitted with different details. Refresh to confirm current state before retrying.',
      }
    case 'GFH_ADMIN_VERSION_CHANGED':
      return {
        code: 'GFH_ADMIN_VERSION_CHANGED',
        isVersionConflict: true,
        shouldRefresh: true,
        userMessage:
          'This staff record changed elsewhere. Latest version loaded — review before retrying.',
      }
    case 'GFH_INVALID_ADMIN_DATA':
      return {
        code: 'GFH_INVALID_ADMIN_DATA',
        userMessage: 'One or more entered fields failed server validation.',
      }
    case 'GFH_INVALID_ADMIN_REQUEST':
      return {
        code: 'GFH_INVALID_ADMIN_REQUEST',
        shouldRefresh: true,
        userMessage: 'The request payload or parameters were rejected by the server.',
      }
    case 'GFH_INVALID_ADMIN_FILTER':
      return {
        code: 'GFH_INVALID_ADMIN_FILTER',
        userMessage: 'One or more search or date filter parameters are invalid.',
      }
    case 'GFH_DUPLICATE_SELLING_UNIT':
      return {
        code: 'GFH_DUPLICATE_SELLING_UNIT',
        userMessage: 'Duplicate wholesale selling units are not allowed in a single sale.',
      }
    case 'GFH_ITEM_UNAVAILABLE':
      return {
        code: 'GFH_ITEM_UNAVAILABLE',
        shouldRefresh: true,
        userMessage:
          'One or more items in your cart were archived or made unavailable. Refresh catalog and review cart.',
      }
    case 'GFH_PRICE_CHANGED':
      return {
        code: 'GFH_PRICE_CHANGED',
        shouldRefresh: true,
        userMessage:
          'One or more selling prices changed since the cart was prepared. Catalog prices refreshed — confirm updated total before submitting.',
      }
    case 'GFH_STOCK_LIMIT':
      return {
        code: 'GFH_STOCK_LIMIT',
        shouldRefresh: true,
        userMessage: 'Requested quantity exceeds supported stock bounds.',
      }
    case 'GFH_INSUFFICIENT_STOCK':
      return {
        code: 'GFH_INSUFFICIENT_STOCK',
        shouldRefresh: true,
        userMessage:
          'Insufficient sellable unexpired stock remains for one or more cart items (reserved or expired units are excluded). Catalog refreshed.',
      }
    case 'GFH_INVENTORY_CONFLICT':
      return {
        code: 'GFH_INVENTORY_CONFLICT',
        shouldRefresh: true,
        userMessage:
          'Concurrent inventory activity occurred during stock deduction. Refresh catalog and retry if needed.',
      }
    case 'GFH_INVENTORY_INCONSISTENT':
      return {
        code: 'GFH_INVENTORY_INCONSISTENT',
        shouldRefresh: true,
        userMessage:
          'Selected stock batch is flagged for inventory reconciliation and cannot be sold right now.',
      }
    case 'GFH_ORDER_AMOUNT_TOO_LARGE':
      return {
        code: 'GFH_ORDER_AMOUNT_TOO_LARGE',
        userMessage: 'Transaction total exceeds the supported maximum of ₱9,999,999,999.99.',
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
      userMessage: 'Your employee session has expired. Please sign in again.',
    }
  }

  if (
    lower.includes('could not find the function') ||
    upperCode === 'PGRST202' ||
    upperCode === '42883'
  ) {
    return {
      code: 'RPC_UNAVAILABLE',
      userMessage: 'Required backend POS or staff RPC is unavailable.',
    }
  }

  return {
    code: 'NETWORK_UNCERTAIN',
    isUncertain: true,
    userMessage:
      'We could not confirm whether your request reached the server. Check transaction status or retry with the exact same request ID.',
  }
}
