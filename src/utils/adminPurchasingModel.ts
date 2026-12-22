import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import { hasDisallowedControlCharacters } from './adminCatalogModel.ts'
import { INVENTORY_LIMITS, isValidIsoDateString } from './adminInventoryModel.ts'

export const PURCHASING_LIMITS = {
  supplierNameMax: 180,
  contactPersonMax: 150,
  emailMax: 254,
  phoneMax: 50,
  addressMax: 1000,
  supplierNotesMax: 2000,
  supplierReferenceMax: 120,
  purchaseNotesMax: 3000,
  maxItemsPerPurchase: 50,
  maxLinesPerReceipt: 100,
  maxReasonLength: 500,
  maxPriceCents: 999_999_999_999,
  maxPiecesPerLine: 2_147_483_647,
  maxReceiptJsonBytes: 20_000,
} as const

export type SupplierStatusFilter = 'all' | 'active' | 'inactive'

export type PurchaseOrderStatus =
  | 'draft'
  | 'ordered'
  | 'partially_received'
  | 'received'
  | 'cancelled'
  | 'closed_partial'

export type PurchaseListStatusFilter =
  | 'all'
  | PurchaseOrderStatus
  | 'open'
  | 'overdue'

export type PurchaseAdvanceAction = 'mark_ordered' | 'cancel' | 'close_remaining'
export type PurchaseAllowedAction =
  | 'save_draft'
  | 'mark_ordered'
  | 'receive'
  | 'cancel'
  | 'close_remaining'

export type SupplierBrand = { id: string; name: string; is_active: boolean }

export type AdminSupplierRow = {
  rating?: number | null
  rating_is_demo?: boolean
  brand_ids?: string[]
  id: string
  name: string
  contact_person: string | null
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  row_version: number
  purchase_count: number
  open_purchase_count: number
}

const sampleSupplierNote = 'Fictional brand-matched supplier for academic simulation. No actual commercial relationship.'

export function supplierNotesForDisplay(notes: string | null | undefined): string {
  return notes?.trim() === sampleSupplierNote ? '' : notes ?? ''
}

export type AdminSupplierListResponse = {
  brand_options?: SupplierBrand[]
  total_count: number
  limit: number
  offset: number
  suppliers: AdminSupplierRow[]
  counts: {
    total: number
    active: number
    inactive: number
  }
}

export type SaveSupplierData = {
  rating?: number | null
  brand_ids?: string[]
  name: string
  contact_person: string | null
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  is_active: boolean
}

export type AdminSaveSupplierParams = {
  p_request_id: string
  p_id: string
  p_expected_version: number
  p_data: SaveSupplierData
}

export type AdminSaveSupplierResponse = {
  supplier: AdminSupplierRow
  replayed: boolean
}

export type AdminPurchaseSummaryResponse = {
  timezone: string
  as_of: string
  today: string
  counts: {
    draft: number
    ordered: number
    partially_received: number
    received: number
    cancelled: number
    closed_partial: number
    overdue: number
  }
  open_ordered_cost: number
  outstanding_cost: number
  outstanding_pieces: number
  received_cost: number
  received_pieces: number
  receipt_count: number
  active_suppliers: number
  known_cost_on_hand_pieces: number
  unknown_cost_on_hand_pieces: number
  known_cost_on_hand_value: number
}

export type SupplierSnapshot = {
  id: string
  name: string
  contact_person: string | null
  email: string | null
  phone: string | null
  address: string | null
}

export type AdminPurchaseOrderRow = {
  id: string
  purchase_order_number: string
  supplier_id: string
  supplier_name: string
  supplier_reference: string | null
  created_by: string | null
  status: PurchaseOrderStatus
  ordered_at: string | null
  expected_delivery_date: string | null
  notes: string | null
  created_at: string
  updated_at: string
  row_version: number
  supplier_snapshot: SupplierSnapshot | null
  closure_reason: string | null
  closed_at: string | null
  overdue: boolean
  line_count: number
  ordered_units: number
  ordered_pieces: number
  ordered_cost: number
  received_units: number
  received_pieces: number
  received_cost: number
  unreceived_units: number
  unreceived_pieces: number
  unreceived_cost: number
  receipt_count: number | null
}

export type AdminPurchaseListResponse = {
  timezone: string
  total_count: number
  limit: number
  offset: number
  orders: AdminPurchaseOrderRow[]
}

export type SupplierPriceSource = 'delivery' | 'manual' | 'demo'

function priceSource(value: unknown): SupplierPriceSource | null {
  return value === 'delivery' || value === 'manual' || value === 'demo' ? value : null
}

export type AdminPurchaseUnitOption = {
  supplier_cost: number | null
  price_source: SupplierPriceSource | null
  price_version: number
  selling_unit_id: string
  variant_id: string
  unit_name: 'pack' | 'box' | 'case'
  pieces_per_unit: number
  selling_price: number
  is_online_enabled: boolean
  sku: string
  variant_name: string
  size_label: string | null
  product_id: string
  product_name: string
  brand_name: string
  category_name: string
}

export type AdminPurchaseUnitsResponse = {
  total_count: number
  limit: number
  offset: number
  units: AdminPurchaseUnitOption[]
}

export type AdminPurchaseDetailItem = {
  supplier_price_source: SupplierPriceSource | null
  id: string
  purchase_order_id: string
  variant_id: string
  selling_unit_id: string
  product_name: string
  brand_name: string
  sku: string
  variant_name: string
  size_label: string | null
  unit_name: 'pack' | 'box' | 'case'
  pieces_per_unit: number
  quantity: number
  unit_cost: number
  total_pieces: number
  line_total: number
  created_at: string
  received_quantity: number
  received_pieces: number
  received_cost: number
  remaining_quantity: number
  remaining_pieces: number
  remaining_cost: number
  current_active: boolean
}

export type AdminPurchaseReceiptItem = {
  id: string
  receipt_id: string
  purchase_order_id: string
  purchase_order_item_id: string
  batch_id: string
  quantity: number
  unit_cost: number
  pieces_per_unit: number
  total_pieces: number
  line_total: number
  batch_number: string
  expiration_date: string
  product_name: string
  brand_name: string
  sku: string
  variant_name: string
  size_label: string | null
  unit_name: string
}

export type AdminPurchaseReceipt = {
  id: string
  purchase_order_id: string
  receipt_number: string
  supplier_delivery_reference: string | null
  notes: string | null
  received_by: string | null
  received_at: string
  received_by_name: string | null
  total_pieces: number
  total_cost: number
  items: AdminPurchaseReceiptItem[]
}

export type AdminPurchaseHistoryEntry = {
  id: string
  action: string
  description: string
  details: Record<string, unknown> | null
  created_at: string
  performed_by: string | null
  actor_name: string | null
}

export type AdminPurchaseTotals = {
  line_count: number
  ordered_units: number
  ordered_pieces: number
  ordered_cost: number
  received_units: number
  received_pieces: number
  received_cost: number
  unreceived_units: number
  unreceived_pieces: number
  unreceived_cost: number
}

export type AdminPurchaseDetailResponse = {
  order: Omit<
    AdminPurchaseOrderRow,
    | 'supplier_name'
    | 'overdue'
    | 'line_count'
    | 'ordered_units'
    | 'ordered_pieces'
    | 'ordered_cost'
    | 'received_units'
    | 'received_pieces'
    | 'received_cost'
    | 'unreceived_units'
    | 'unreceived_pieces'
    | 'unreceived_cost'
    | 'receipt_count'
  >
  supplier: SupplierSnapshot
  supplier_current_active: boolean
  totals: AdminPurchaseTotals
  items: AdminPurchaseDetailItem[]
  receipts: AdminPurchaseReceipt[]
  history: AdminPurchaseHistoryEntry[]
  allowed_actions: PurchaseAllowedAction[]
  timezone: string
  today: string
}

export type SavePurchaseItemInput = {
  selling_unit_id: string
  quantity: number
  unit_cost: number
}

export type SavePurchaseData = {
  supplier_id: string
  supplier_reference: string | null
  expected_delivery_date: string | null
  notes: string | null
  items: SavePurchaseItemInput[]
}

export type AdminSavePurchaseParams = {
  p_request_id: string
  p_id: string
  p_expected_version: number
  p_data: SavePurchaseData
}

export type AdminSavePurchaseResponse = {
  purchase: AdminPurchaseDetailResponse
  replayed: boolean
}

export type AdminAdvancePurchaseParams = {
  p_request_id: string
  p_id: string
  p_expected_version: number
  p_action: PurchaseAdvanceAction
  p_reason: string | null
}

export type AdminAdvancePurchaseResponse = {
  purchase: AdminPurchaseDetailResponse
  replayed: boolean
}

export type ReceivePurchaseLineInput = {
  purchase_order_item_id: string
  batch_number: string
  expiration_date: string
  quantity: number
}

export type ReceivePurchaseData = {
  supplier_delivery_reference: string | null
  notes: string | null
  lines: ReceivePurchaseLineInput[]
}

export type AdminReceivePurchaseParams = {
  p_request_id: string
  p_id: string
  p_expected_version: number
  p_data: ReceivePurchaseData
}

export type AdminReceivePurchaseResponse = {
  receipt_id: string
  receipt_number: string
  purchase: AdminPurchaseDetailResponse
  replayed: boolean
}

export type FrozenSupplierSubmission = {
  ownerId: string
  supplierId: string
  requestId: string
  expectedVersion: number
  payload: AdminSaveSupplierParams
}

export type FrozenPurchaseSubmission = {
  ownerId: string
  purchaseId: string
  requestId: string
  expectedVersion: number
  payload: AdminSavePurchaseParams
}

export type FrozenAdvancePurchaseSubmission = {
  ownerId: string
  purchaseId: string
  action: PurchaseAdvanceAction
  requestId: string
  expectedVersion: number
  payload: AdminAdvancePurchaseParams
}

export type FrozenReceivePurchaseSubmission = {
  ownerId: string
  purchaseId: string
  requestId: string
  expectedVersion: number
  payload: AdminReceivePurchaseParams
}

const MONEY_REGEX = /^\d+(?:\.\d{1,2})?$/
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i
const PHONE_REGEX = /^[0-9+\-().\s]{4,50}$/

const VALID_PURCHASE_STATUSES = new Set<PurchaseOrderStatus>([
  'draft',
  'ordered',
  'partially_received',
  'received',
  'cancelled',
  'closed_partial',
])

const VALID_ALLOWED_ACTIONS = new Set<PurchaseAllowedAction>([
  'save_draft',
  'mark_ordered',
  'receive',
  'cancel',
  'close_remaining',
])

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableStr(value: unknown): string | null {
  const cleaned = str(value)
  return cleaned.length > 0 ? cleaned : null
}

function boolVal(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

function nonNegInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

function nonNegNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function unwrapRecord(raw: unknown): Record<string, unknown> | null {
  if (Array.isArray(raw)) {
    return raw.length === 1 && isRecord(raw[0]) ? raw[0] : null
  }
  return isRecord(raw) ? raw : null
}

function parseSupplierSnapshot(raw: unknown): SupplierSnapshot | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const name = str(raw.name)
  if (!isValidCustomerUuid(id) || !name) return null
  return {
    id,
    name,
    contact_person: nullableStr(raw.contact_person),
    email: nullableStr(raw.email),
    phone: nullableStr(raw.phone),
    address: nullableStr(raw.address),
  }
}

function parseSupplierRow(raw: unknown): AdminSupplierRow | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const name = str(raw.name)
  const is_active = boolVal(raw.is_active)
  const created_at = str(raw.created_at)
  const updated_at = str(raw.updated_at) || created_at
  const row_version = nonNegInt(raw.row_version)
  const rating = raw.rating
  if (rating != null && (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 1 || rating > 5)) return null
  const brandIds = raw.brand_ids
  if (brandIds !== undefined && (!Array.isArray(brandIds) || !brandIds.every(isValidCustomerUuid))) return null
  const purchase_count =
    raw.purchase_count === undefined ? 0 : nonNegInt(raw.purchase_count)
  const open_purchase_count =
    raw.open_purchase_count === undefined ? 0 : nonNegInt(raw.open_purchase_count)

  if (
    !isValidCustomerUuid(id) ||
    !name ||
    is_active === null ||
    !created_at ||
    !updated_at ||
    row_version === null ||
    purchase_count === null ||
    open_purchase_count === null
  ) {
    return null
  }

  return {
    id,
    name,
    contact_person: nullableStr(raw.contact_person),
    email: nullableStr(raw.email),
    phone: nullableStr(raw.phone),
    address: nullableStr(raw.address),
    notes: nullableStr(raw.notes),
    is_active,
    created_at,
    updated_at,
    row_version,
    purchase_count,
    open_purchase_count,
    ...(rating !== undefined ? { rating, rating_is_demo: raw.rating_is_demo === true } : {}),
    ...(brandIds !== undefined ? { brand_ids: brandIds } : {}),
  }
}

export function parseAdminSupplierListResponse(
  raw: unknown
): AdminSupplierListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.suppliers) || !isRecord(root.counts)) {
    return null
  }

  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  const total = nonNegInt(root.counts.total)
  const active = nonNegInt(root.counts.active)
  const inactive = nonNegInt(root.counts.inactive)

  if (
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null ||
    total === null ||
    active === null ||
    inactive === null
  ) {
    return null
  }

  const brands: SupplierBrand[] = []
  if (root.brand_options !== undefined) {
    if (!Array.isArray(root.brand_options)) return null
    for (const brand of root.brand_options) {
      if (!isRecord(brand) || !isValidCustomerUuid(brand.id) ||
        !str(brand.name) || typeof brand.is_active !== 'boolean') return null
      brands.push({ id: brand.id, name: str(brand.name), is_active: brand.is_active })
    }
  }
  const suppliers: AdminSupplierRow[] = []
  for (const row of root.suppliers) {
    const parsed = parseSupplierRow(row)
    if (!parsed) return null
    suppliers.push(parsed)
  }

  return {
    total_count,
    limit,
    offset,
    suppliers,
    ...(root.brand_options !== undefined ? { brand_options: brands } : {}),
    counts: { total, active, inactive },
  }
}

export function parseAdminSaveSupplierResponse(
  raw: unknown
): AdminSaveSupplierResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const supplier = parseSupplierRow(root.supplier)
  const replayed = boolVal(root.replayed)
  if (!supplier || replayed === null) return null
  return { supplier, replayed }
}

export function parseAdminPurchaseSummaryResponse(
  raw: unknown
): AdminPurchaseSummaryResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !isRecord(root.counts)) return null

  const timezone = str(root.timezone)
  const as_of = str(root.as_of)
  const today = str(root.today)
  const draft = nonNegInt(root.counts.draft)
  const ordered = nonNegInt(root.counts.ordered)
  const partially_received = nonNegInt(root.counts.partially_received)
  const received = nonNegInt(root.counts.received)
  const cancelled = nonNegInt(root.counts.cancelled)
  const closed_partial = nonNegInt(root.counts.closed_partial)
  const overdue = nonNegInt(root.counts.overdue)

  const open_ordered_cost = nonNegNum(root.open_ordered_cost)
  const outstanding_cost = nonNegNum(root.outstanding_cost)
  const outstanding_pieces = nonNegInt(root.outstanding_pieces)
  const received_cost = nonNegNum(root.received_cost)
  const received_pieces = nonNegInt(root.received_pieces)
  const receipt_count = nonNegInt(root.receipt_count)
  const active_suppliers = nonNegInt(root.active_suppliers)
  const known_cost_on_hand_pieces = nonNegInt(root.known_cost_on_hand_pieces)
  const unknown_cost_on_hand_pieces = nonNegInt(root.unknown_cost_on_hand_pieces)
  const known_cost_on_hand_value = nonNegNum(root.known_cost_on_hand_value)

  if (
    !timezone ||
    !as_of ||
    !today ||
    draft === null ||
    ordered === null ||
    partially_received === null ||
    received === null ||
    cancelled === null ||
    closed_partial === null ||
    overdue === null ||
    open_ordered_cost === null ||
    outstanding_cost === null ||
    outstanding_pieces === null ||
    received_cost === null ||
    received_pieces === null ||
    receipt_count === null ||
    active_suppliers === null ||
    known_cost_on_hand_pieces === null ||
    unknown_cost_on_hand_pieces === null ||
    known_cost_on_hand_value === null
  ) {
    return null
  }

  return {
    timezone,
    as_of,
    today,
    counts: {
      draft,
      ordered,
      partially_received,
      received,
      cancelled,
      closed_partial,
      overdue,
    },
    open_ordered_cost,
    outstanding_cost,
    outstanding_pieces,
    received_cost,
    received_pieces,
    receipt_count,
    active_suppliers,
    known_cost_on_hand_pieces,
    unknown_cost_on_hand_pieces,
    known_cost_on_hand_value,
  }
}

function parsePurchaseOrderBase(raw: unknown) {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const purchase_order_number = str(raw.purchase_order_number)
  const supplier_id = str(raw.supplier_id).toLowerCase()
  const status = str(raw.status) as PurchaseOrderStatus
  const created_at = str(raw.created_at)
  const updated_at = str(raw.updated_at) || created_at
  const row_version = nonNegInt(raw.row_version)

  if (
    !isValidCustomerUuid(id) ||
    !purchase_order_number ||
    !isValidCustomerUuid(supplier_id) ||
    !VALID_PURCHASE_STATUSES.has(status) ||
    !created_at ||
    !updated_at ||
    row_version === null
  ) {
    return null
  }

  return {
    id,
    purchase_order_number,
    supplier_id,
    supplier_reference: nullableStr(raw.supplier_reference),
    created_by: nullableStr(raw.created_by),
    status,
    ordered_at: nullableStr(raw.ordered_at),
    expected_delivery_date: nullableStr(raw.expected_delivery_date),
    notes: nullableStr(raw.notes),
    created_at,
    updated_at,
    row_version,
    supplier_snapshot: parseSupplierSnapshot(raw.supplier_snapshot),
    closure_reason: nullableStr(raw.closure_reason),
    closed_at: nullableStr(raw.closed_at),
  }
}

export function parseAdminPurchaseListResponse(
  raw: unknown
): AdminPurchaseListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.orders)) return null

  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (!timezone || total_count === null || limit === null || limit < 1 || offset === null) {
    return null
  }

  const orders: AdminPurchaseOrderRow[] = []
  for (const row of root.orders) {
    const base = parsePurchaseOrderBase(row)
    if (!base || !isRecord(row)) return null

    const rowTotals = isRecord(row.totals) ? row.totals : null
    const supplier_name =
      str(row.supplier_name) || base.supplier_snapshot?.name || 'Supplier'
    const overdue = boolVal(row.overdue) ?? false
    const line_count =
      nonNegInt(rowTotals?.line_count) ?? nonNegInt(row.line_count) ?? 0
    const ordered_units =
      nonNegInt(rowTotals?.ordered_units) ?? nonNegInt(row.ordered_units) ?? 0
    const ordered_pieces =
      nonNegInt(rowTotals?.ordered_pieces) ??
      nonNegInt(row.ordered_pieces) ??
      0
    const ordered_cost =
      nonNegNum(rowTotals?.ordered_cost) ?? nonNegNum(row.ordered_cost) ?? 0
    const received_units =
      nonNegInt(rowTotals?.received_units) ??
      nonNegInt(row.received_units) ??
      0
    const received_pieces =
      nonNegInt(rowTotals?.received_pieces) ??
      nonNegInt(row.received_pieces) ??
      0
    const received_cost =
      nonNegNum(rowTotals?.received_cost) ?? nonNegNum(row.received_cost) ?? 0
    const unreceived_units =
      nonNegInt(rowTotals?.unreceived_units) ??
      nonNegInt(row.unreceived_units) ??
      0
    const unreceived_pieces =
      nonNegInt(rowTotals?.unreceived_pieces) ??
      nonNegInt(row.unreceived_pieces) ??
      0
    const unreceived_cost =
      nonNegNum(rowTotals?.unreceived_cost) ??
      nonNegNum(row.unreceived_cost) ??
      0
    const receipt_count =
      nonNegInt(row.receipt_count) ?? nonNegInt(rowTotals?.receipt_count)

    orders.push({
      ...base,
      supplier_name,
      overdue,
      line_count,
      ordered_units,
      ordered_pieces,
      ordered_cost,
      received_units,
      received_pieces,
      received_cost,
      unreceived_units,
      unreceived_pieces,
      unreceived_cost,
      receipt_count,
    })
  }

  return { timezone, total_count, limit, offset, orders }
}

export function parseAdminPurchaseUnitsResponse(
  raw: unknown
): AdminPurchaseUnitsResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.units)) return null

  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  if (total_count === null || limit === null || limit < 1 || offset === null) {
    return null
  }

  const units: AdminPurchaseUnitOption[] = []
  for (const row of root.units) {
    if (!isRecord(row)) return null
    const selling_unit_id = str(row.selling_unit_id).toLowerCase()
    const variant_id = str(row.variant_id).toLowerCase()
    const unit_name = str(row.unit_name).toLowerCase()
    const pieces_per_unit = nonNegInt(row.pieces_per_unit)
    const selling_price = nonNegNum(row.selling_price)
    const supplier_cost = nonNegNum(row.supplier_cost)
    const price_version = nonNegInt(row.price_version ?? 0)
    const price_source = priceSource(row.price_source)
    if (price_version === null) return null
    if (row.supplier_cost != null && (supplier_cost === null || supplier_cost <= 0 || !price_source || !price_version)) return null
    const is_online_enabled = boolVal(row.is_online_enabled)
    const sku = str(row.sku)
    const variant_name = str(row.variant_name)
    const product_id = str(row.product_id).toLowerCase()
    const product_name = str(row.product_name)
    const brand_name = str(row.brand_name)
    const category_name = str(row.category_name)

    if (
      !isValidCustomerUuid(selling_unit_id) ||
      !isValidCustomerUuid(variant_id) ||
      (unit_name !== 'pack' && unit_name !== 'box' && unit_name !== 'case') ||
      pieces_per_unit === null ||
      pieces_per_unit < 2 ||
      selling_price === null ||
      is_online_enabled === null ||
      !sku ||
      !variant_name ||
      !isValidCustomerUuid(product_id) ||
      !product_name ||
      !brand_name ||
      !category_name
    ) {
      return null
    }

    if (unit_name !== 'case') continue
    units.push({
      supplier_cost,
      price_version,
      price_source,
      selling_unit_id,
      variant_id,
      unit_name,
      pieces_per_unit,
      selling_price,
      is_online_enabled,
      sku,
      variant_name,
      size_label: nullableStr(row.size_label),
      product_id,
      product_name,
      brand_name,
      category_name,
    })
  }

  return { total_count, limit, offset, units }
}

export function parseAdminPurchaseDetailResponse(
  raw: unknown
): AdminPurchaseDetailResponse | null {
  const root = unwrapRecord(raw)
  if (
    !root ||
    !isRecord(root.totals) ||
    !Array.isArray(root.items) ||
    !Array.isArray(root.receipts) ||
    !Array.isArray(root.history) ||
    !Array.isArray(root.allowed_actions)
  ) {
    return null
  }

  const order = parsePurchaseOrderBase(root.order)
  const supplier = parseSupplierSnapshot(root.supplier)
  const supplier_current_active = boolVal(root.supplier_current_active)
  const timezone = str(root.timezone)
  const today = str(root.today)

  if (
    !order ||
    !supplier ||
    supplier_current_active === null ||
    !timezone ||
    !today
  ) {
    return null
  }

  const t = root.totals
  const line_count = nonNegInt(t.line_count)
  const ordered_units = nonNegInt(t.ordered_units)
  const ordered_pieces = nonNegInt(t.ordered_pieces)
  const ordered_cost = nonNegNum(t.ordered_cost)
  const received_units = nonNegInt(t.received_units)
  const received_pieces = nonNegInt(t.received_pieces)
  const received_cost = nonNegNum(t.received_cost)
  const unreceived_units = nonNegInt(t.unreceived_units)
  const unreceived_pieces = nonNegInt(t.unreceived_pieces)
  const unreceived_cost = nonNegNum(t.unreceived_cost)

  if (
    line_count === null ||
    ordered_units === null ||
    ordered_pieces === null ||
    ordered_cost === null ||
    received_units === null ||
    received_pieces === null ||
    received_cost === null ||
    unreceived_units === null ||
    unreceived_pieces === null ||
    unreceived_cost === null
  ) {
    return null
  }

  const items: AdminPurchaseDetailItem[] = []
  for (const row of root.items) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const purchase_order_id = str(row.purchase_order_id).toLowerCase()
    const variant_id = str(row.variant_id).toLowerCase()
    const selling_unit_id = str(row.selling_unit_id).toLowerCase()
    const product_name = str(row.product_name)
    const brand_name = str(row.brand_name)
    const sku = str(row.sku)
    const variant_name = str(row.variant_name)
    const unit_name = str(row.unit_name).toLowerCase()
    const pieces_per_unit = nonNegInt(row.pieces_per_unit)
    const quantity = nonNegInt(row.quantity)
    const unit_cost = nonNegNum(row.unit_cost)
    const total_pieces = nonNegInt(row.total_pieces)
    const line_total = nonNegNum(row.line_total)
    const created_at = str(row.created_at)
    const received_quantity = nonNegInt(row.received_quantity)
    const rPieces = nonNegInt(row.received_pieces)
    const rCost = nonNegNum(row.received_cost)
    const remaining_quantity = nonNegInt(row.remaining_quantity)
    const remPieces = nonNegInt(row.remaining_pieces)
    const remCost = nonNegNum(row.remaining_cost)
    const current_active = boolVal(row.current_active)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(purchase_order_id) ||
      !isValidCustomerUuid(variant_id) ||
      !isValidCustomerUuid(selling_unit_id) ||
      !product_name ||
      !brand_name ||
      !sku ||
      !variant_name ||
      (unit_name !== 'pack' && unit_name !== 'box' && unit_name !== 'case') ||
      pieces_per_unit === null ||
      pieces_per_unit < 2 ||
      quantity === null ||
      unit_cost === null ||
      total_pieces === null ||
      line_total === null ||
      !created_at ||
      received_quantity === null ||
      rPieces === null ||
      rCost === null ||
      remaining_quantity === null ||
      remPieces === null ||
      remCost === null ||
      current_active === null
    ) {
      return null
    }

    items.push({
      supplier_price_source: priceSource(row.supplier_price_source),
      id,
      purchase_order_id,
      variant_id,
      selling_unit_id,
      product_name,
      brand_name,
      sku,
      variant_name,
      size_label: nullableStr(row.size_label),
      unit_name,
      pieces_per_unit,
      quantity,
      unit_cost,
      total_pieces,
      line_total,
      created_at,
      received_quantity,
      received_pieces: rPieces,
      received_cost: rCost,
      remaining_quantity,
      remaining_pieces: remPieces,
      remaining_cost: remCost,
      current_active,
    })
  }

  const receipts: AdminPurchaseReceipt[] = []
  for (const rRow of root.receipts) {
    if (!isRecord(rRow) || !Array.isArray(rRow.items)) return null
    const id = str(rRow.id).toLowerCase()
    const purchase_order_id = str(rRow.purchase_order_id).toLowerCase()
    const receipt_number = str(rRow.receipt_number)
    const received_at = str(rRow.received_at)
    const total_pieces = nonNegInt(rRow.total_pieces)
    const total_cost = nonNegNum(rRow.total_cost)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(purchase_order_id) ||
      !receipt_number ||
      !received_at ||
      total_pieces === null ||
      total_cost === null
    ) {
      return null
    }

    const rItems: AdminPurchaseReceiptItem[] = []
    for (const ri of rRow.items) {
      if (!isRecord(ri)) return null
      const riId = str(ri.id).toLowerCase()
      const rId = str(ri.receipt_id).toLowerCase()
      const poId = str(ri.purchase_order_id).toLowerCase()
      const itemId = str(ri.purchase_order_item_id).toLowerCase()
      const batch_id = str(ri.batch_id).toLowerCase()
      const quantity = nonNegInt(ri.quantity)
      const unit_cost = nonNegNum(ri.unit_cost)
      const pieces_per_unit = nonNegInt(ri.pieces_per_unit)
      const itemTotalPieces = nonNegInt(ri.total_pieces)
      const line_total = nonNegNum(ri.line_total)
      const batch_number = str(ri.batch_number)
      const expiration_date = str(ri.expiration_date)
      const product_name = str(ri.product_name)
      const brand_name = str(ri.brand_name)
      const sku = str(ri.sku)
      const variant_name = str(ri.variant_name)
      const unit_name = str(ri.unit_name).toLowerCase()

      if (
        !isValidCustomerUuid(riId) ||
        !isValidCustomerUuid(rId) ||
        !isValidCustomerUuid(poId) ||
        !isValidCustomerUuid(itemId) ||
        !isValidCustomerUuid(batch_id) ||
        quantity === null ||
        unit_cost === null ||
        pieces_per_unit === null ||
        itemTotalPieces === null ||
        line_total === null ||
        !batch_number ||
        !expiration_date ||
        !product_name ||
        !brand_name ||
        !sku ||
        !variant_name ||
        !unit_name
      ) {
        return null
      }

      rItems.push({
        id: riId,
        receipt_id: rId,
        purchase_order_id: poId,
        purchase_order_item_id: itemId,
        batch_id,
        quantity,
        unit_cost,
        pieces_per_unit,
        total_pieces: itemTotalPieces,
        line_total,
        batch_number,
        expiration_date,
        product_name,
        brand_name,
        sku,
        variant_name,
        size_label: nullableStr(ri.size_label),
        unit_name,
      })
    }

    receipts.push({
      id,
      purchase_order_id,
      receipt_number,
      supplier_delivery_reference: nullableStr(rRow.supplier_delivery_reference),
      notes: nullableStr(rRow.notes),
      received_by: nullableStr(rRow.received_by),
      received_at,
      received_by_name: nullableStr(rRow.received_by_name),
      total_pieces,
      total_cost,
      items: rItems,
    })
  }

  const history: AdminPurchaseHistoryEntry[] = []
  for (const hRow of root.history) {
    if (!isRecord(hRow)) return null
    const id = str(hRow.id).toLowerCase()
    const action = str(hRow.action)
    const description = str(hRow.description)
    const created_at = str(hRow.created_at)
    if (!isValidCustomerUuid(id) || !action || !description || !created_at) {
      return null
    }
    history.push({
      id,
      action,
      description,
      details: isRecord(hRow.details) ? hRow.details : null,
      created_at,
      performed_by: nullableStr(hRow.performed_by),
      actor_name: nullableStr(hRow.actor_name),
    })
  }

  const allowed_actions: PurchaseAllowedAction[] = []
  for (const rawAct of root.allowed_actions) {
    const act = str(rawAct) as PurchaseAllowedAction
    if (VALID_ALLOWED_ACTIONS.has(act) && !allowed_actions.includes(act)) {
      allowed_actions.push(act)
    }
  }

  return {
    order,
    supplier,
    supplier_current_active,
    totals: {
      line_count,
      ordered_units,
      ordered_pieces,
      ordered_cost,
      received_units,
      received_pieces,
      received_cost,
      unreceived_units,
      unreceived_pieces,
      unreceived_cost,
    },
    items,
    receipts,
    history,
    allowed_actions,
    timezone,
    today,
  }
}

export function parseAdminSavePurchaseResponse(
  raw: unknown
): AdminSavePurchaseResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const purchase = parseAdminPurchaseDetailResponse(root.purchase)
  const replayed = boolVal(root.replayed)
  if (!purchase || replayed === null) return null
  return { purchase, replayed }
}

export function parseAdminAdvancePurchaseResponse(
  raw: unknown
): AdminAdvancePurchaseResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const purchase = parseAdminPurchaseDetailResponse(root.purchase)
  const replayed = boolVal(root.replayed)
  if (!purchase || replayed === null) return null
  return { purchase, replayed }
}

export function parseAdminReceivePurchaseResponse(
  raw: unknown
): AdminReceivePurchaseResponse | null {
  const root = unwrapRecord(raw)
  if (!root) return null
  const receipt_id = str(root.receipt_id).toLowerCase()
  const receipt_number = str(root.receipt_number)
  const purchase = parseAdminPurchaseDetailResponse(root.purchase)
  const replayed = boolVal(root.replayed)
  if (
    !isValidCustomerUuid(receipt_id) ||
    !receipt_number ||
    !purchase ||
    replayed === null
  ) {
    return null
  }
  return { receipt_id, receipt_number, purchase, replayed }
}

/** Parses positive PHP monetary input strictly into exact integer cents. */
export function parsePositiveMoneyToCents(raw: string | number): number | null {
  const cleaned =
    typeof raw === 'number' ? raw.toFixed(2) : str(raw)
  if (!MONEY_REGEX.test(cleaned)) return null
  const cents = Math.round(Number(cleaned) * 100)
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > PURCHASING_LIMITS.maxPriceCents) {
    return null
  }
  return cents
}

export function computePurchaseDraftTotals(
  lines: readonly {
    quantityRaw: string | number
    unitCostRaw: string | number
    piecesPerUnit: number
  }[]
): {
  totalPieces: number
  totalCents: number
  totalCost: number
  hasInvalidLine: boolean
} {
  let totalPieces = 0
  let totalCents = 0
  let hasInvalidLine = false

  for (const line of lines) {
    const qty =
      typeof line.quantityRaw === 'number'
        ? line.quantityRaw
        : Number(str(line.quantityRaw))
    const cents = parsePositiveMoneyToCents(line.unitCostRaw)
    if (
      !Number.isInteger(qty) ||
      qty <= 0 ||
      cents === null ||
      !Number.isInteger(line.piecesPerUnit) ||
      line.piecesPerUnit < 2
    ) {
      hasInvalidLine = true
      continue
    }
    const linePieces = qty * line.piecesPerUnit
    const lineCents = qty * cents
    if (
      !Number.isSafeInteger(linePieces) ||
      !Number.isSafeInteger(lineCents) ||
      linePieces > PURCHASING_LIMITS.maxPiecesPerLine
    ) {
      hasInvalidLine = true
      continue
    }
    totalPieces += linePieces
    totalCents += lineCents
  }

  return {
    totalPieces,
    totalCents,
    totalCost: totalCents / 100,
    hasInvalidLine,
  }
}

export function computeReceiptPreviewTotals(
  lines: readonly {
    quantityRaw: string | number
    piecesPerUnit: number
    unitCost: number
  }[]
): {
  totalPieces: number
  totalCents: number
  totalCost: number
} {
  let totalPieces = 0
  let totalCents = 0

  for (const line of lines) {
    const qty =
      typeof line.quantityRaw === 'number'
        ? line.quantityRaw
        : Number(str(line.quantityRaw))
    if (!Number.isInteger(qty) || qty <= 0) continue
    const unitCents = Math.round(line.unitCost * 100)
    totalPieces += qty * line.piecesPerUnit
    totalCents += qty * unitCents
  }

  return {
    totalPieces,
    totalCents,
    totalCost: totalCents / 100,
  }
}

type ValidationResult<T> = { ok: true; data: T } | { ok: false; message: string }

function validateOptionalText(
  raw: string,
  label: string,
  maxLength: number,
  allowNewlines: boolean
): ValidationResult<string | null> {
  if (hasDisallowedControlCharacters(raw, allowNewlines)) {
    return {
      ok: false,
      message: `${label} contains unsupported control characters.`,
    }
  }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, data: null }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      message: `${label} cannot exceed ${maxLength.toLocaleString()} characters.`,
    }
  }
  return { ok: true, data: trimmed }
}

export function validateSupplierForm(input: {
  name: string
  contactPerson: string
  email: string
  phone: string
  address: string
  notes: string
  isActive: boolean
}): ValidationResult<SaveSupplierData> {
  if (hasDisallowedControlCharacters(input.name, false)) {
    return {
      ok: false,
      message: 'Supplier name cannot contain line breaks or control characters.',
    }
  }
  const name = input.name.trim()
  if (!name) {
    return { ok: false, message: 'Supplier name is required.' }
  }
  if (name.length > PURCHASING_LIMITS.supplierNameMax) {
    return {
      ok: false,
      message: `Supplier name cannot exceed ${PURCHASING_LIMITS.supplierNameMax} characters.`,
    }
  }

  const contact = validateOptionalText(
    input.contactPerson,
    'Contact person',
    PURCHASING_LIMITS.contactPersonMax,
    false
  )
  if (!contact.ok) return contact

  const emailCheck = validateOptionalText(
    input.email,
    'Email address',
    PURCHASING_LIMITS.emailMax,
    false
  )
  if (!emailCheck.ok) return emailCheck
  if (emailCheck.data !== null && !EMAIL_REGEX.test(emailCheck.data)) {
    return { ok: false, message: 'Enter a valid supplier email address.' }
  }

  const phoneCheck = validateOptionalText(
    input.phone,
    'Phone number',
    PURCHASING_LIMITS.phoneMax,
    false
  )
  if (!phoneCheck.ok) return phoneCheck
  if (
    phoneCheck.data !== null &&
    (!PHONE_REGEX.test(phoneCheck.data) || !/\d/.test(phoneCheck.data))
  ) {
    return {
      ok: false,
      message:
        'Enter a valid phone number containing digits and standard punctuation only.',
    }
  }

  const addressCheck = validateOptionalText(
    input.address,
    'Business address',
    PURCHASING_LIMITS.addressMax,
    true
  )
  if (!addressCheck.ok) return addressCheck

  const notesCheck = validateOptionalText(
    input.notes,
    'Notes',
    PURCHASING_LIMITS.supplierNotesMax,
    true
  )
  if (!notesCheck.ok) return notesCheck

  return {
    ok: true,
    data: {
      name,
      contact_person: contact.data,
      email: emailCheck.data,
      phone: phoneCheck.data,
      address: addressCheck.data,
      notes: notesCheck.data,
      is_active: Boolean(input.isActive),
    },
  }
}

export function validatePurchaseDraftForm(input: {
  supplierId: string
  supplierReference: string
  expectedDeliveryDate: string
  notes: string
  manilaToday: string
  lines: readonly {
    sellingUnitId: string
    piecesPerUnit: number
    quantityRaw: string | number
    unitCostRaw: string | number
  }[]
}): ValidationResult<SavePurchaseData> {
  const supplier_id = str(input.supplierId).toLowerCase()
  if (!isValidCustomerUuid(supplier_id)) {
    return { ok: false, message: 'Select an active supplier.' }
  }

  const refCheck = validateOptionalText(
    input.supplierReference,
    'Supplier reference',
    PURCHASING_LIMITS.supplierReferenceMax,
    false
  )
  if (!refCheck.ok) return refCheck

  const expectedRaw = str(input.expectedDeliveryDate)
  let expected_delivery_date: string | null = null
  if (expectedRaw) {
    if (!isValidIsoDateString(expectedRaw)) {
      return {
        ok: false,
        message: 'Expected delivery date must be formatted YYYY-MM-DD.',
      }
    }
    if (input.manilaToday && expectedRaw < str(input.manilaToday)) {
      return {
        ok: false,
        message:
          'Expected delivery date must be today or a future date in Manila time.',
      }
    }
    expected_delivery_date = expectedRaw
  }

  const notesCheck = validateOptionalText(
    input.notes,
    'Purchase notes',
    PURCHASING_LIMITS.purchaseNotesMax,
    true
  )
  if (!notesCheck.ok) return notesCheck

  if (
    input.lines.length < 1 ||
    input.lines.length > PURCHASING_LIMITS.maxItemsPerPurchase
  ) {
    return {
      ok: false,
      message: `Add between 1 and ${PURCHASING_LIMITS.maxItemsPerPurchase} wholesale line items.`,
    }
  }

  const seenUnits = new Set<string>()
  const parsedItems: SavePurchaseItemInput[] = []
  let totalOrderCents = 0

  for (let idx = 0; idx < input.lines.length; idx += 1) {
    const line = input.lines[idx]
    const selling_unit_id = str(line.sellingUnitId).toLowerCase()
    if (!isValidCustomerUuid(selling_unit_id)) {
      return {
        ok: false,
        message: `Line ${idx + 1}: Select a valid wholesale selling unit.`,
      }
    }
    if (seenUnits.has(selling_unit_id)) {
      return {
        ok: false,
        message: 'Duplicate wholesale selling units cannot appear in the same purchase order.',
      }
    }
    seenUnits.add(selling_unit_id)

    const quantity =
      typeof line.quantityRaw === 'number'
        ? line.quantityRaw
        : Number(str(line.quantityRaw))
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return {
        ok: false,
        message: `Line ${idx + 1}: Quantity must be a positive whole number of wholesale units.`,
      }
    }

    const totalPieces = quantity * line.piecesPerUnit
    if (
      !Number.isSafeInteger(totalPieces) ||
      totalPieces > PURCHASING_LIMITS.maxPiecesPerLine
    ) {
      return {
        ok: false,
        message: `Line ${idx + 1}: Converted pieces exceed the maximum supported piece count.`,
      }
    }

    const unitCents = parsePositiveMoneyToCents(line.unitCostRaw)
    if (unitCents === null) {
      return {
        ok: false,
        message: `Line ${idx + 1}: Enter a valid positive supplier unit cost (PHP, max 2 decimals).`,
      }
    }

    const lineCents = quantity * unitCents
    if (
      !Number.isSafeInteger(lineCents) ||
      totalOrderCents + lineCents > PURCHASING_LIMITS.maxPriceCents
    ) {
      return {
        ok: false,
        message: 'Total purchase order value cannot exceed ₱9,999,999,999.99.',
      }
    }

    totalOrderCents += lineCents
    parsedItems.push({
      selling_unit_id,
      quantity,
      unit_cost: unitCents / 100,
    })
  }

  return {
    ok: true,
    data: {
      supplier_id,
      supplier_reference: refCheck.data,
      expected_delivery_date,
      notes: notesCheck.data,
      items: parsedItems,
    },
  }
}

export function validatePurchaseAdvanceAction(
  action: PurchaseAdvanceAction,
  rawReason: string
): ValidationResult<string | null> {
  if (action === 'mark_ordered') {
    return { ok: true, data: null }
  }
  if (hasDisallowedControlCharacters(rawReason, false)) {
    return {
      ok: false,
      message: 'Reason must be a single line without control characters.',
    }
  }
  const trimmed = rawReason.trim()
  if (!trimmed) {
    return {
      ok: false,
      message:
        action === 'cancel'
          ? 'Enter a cancellation reason.'
          : 'Enter a reason for closing the remaining balance.',
    }
  }
  if (trimmed.length > PURCHASING_LIMITS.maxReasonLength) {
    return {
      ok: false,
      message: `Reason cannot exceed ${PURCHASING_LIMITS.maxReasonLength} characters.`,
    }
  }
  return { ok: true, data: trimmed }
}

export function validateReceivePurchaseForm(input: {
  supplierDeliveryReference: string
  notes: string
  manilaToday: string
  remainingByItemId: ReadonlyMap<string, number>
  lines: readonly {
    purchaseOrderItemId: string
    batchNumber: string
    expirationDate: string
    quantityRaw: string | number
  }[]
}): ValidationResult<ReceivePurchaseData> {
  const refCheck = validateOptionalText(
    input.supplierDeliveryReference,
    'Supplier delivery reference',
    PURCHASING_LIMITS.supplierReferenceMax,
    false
  )
  if (!refCheck.ok) return refCheck

  const notesCheck = validateOptionalText(
    input.notes,
    'Receiving notes',
    PURCHASING_LIMITS.purchaseNotesMax,
    true
  )
  if (!notesCheck.ok) return notesCheck

  if (
    input.lines.length < 1 ||
    input.lines.length > PURCHASING_LIMITS.maxLinesPerReceipt
  ) {
    return {
      ok: false,
      message: `Enter between 1 and ${PURCHASING_LIMITS.maxLinesPerReceipt} accepted delivery lots.`,
    }
  }

  const cumulativeByItem = new Map<string, number>()
  const seenLots = new Set<string>()
  const parsedLines: ReceivePurchaseLineInput[] = []

  for (let idx = 0; idx < input.lines.length; idx += 1) {
    const lot = input.lines[idx]
    const purchase_order_item_id = str(lot.purchaseOrderItemId).toLowerCase()
    const remainingAllowed = input.remainingByItemId.get(purchase_order_item_id)
    if (
      !isValidCustomerUuid(purchase_order_item_id) ||
      remainingAllowed === undefined
    ) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Select a valid outstanding purchase order line.`,
      }
    }

    if (hasDisallowedControlCharacters(lot.batchNumber, false)) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Batch number cannot contain line breaks or control characters.`,
      }
    }
    const batch_number = lot.batchNumber.trim()
    if (!batch_number || batch_number.length > INVENTORY_LIMITS.batchNumberMax) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Batch number is required (maximum ${INVENTORY_LIMITS.batchNumberMax} characters).`,
      }
    }

    const expiration_date = str(lot.expirationDate)
    if (!isValidIsoDateString(expiration_date)) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Enter a valid expiration date (YYYY-MM-DD).`,
      }
    }
    if (expiration_date <= str(input.manilaToday)) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Expiration date must be strictly after today in Manila time (expired goods must not be received into sellable stock).`,
      }
    }

    const quantity =
      typeof lot.quantityRaw === 'number'
        ? lot.quantityRaw
        : Number(str(lot.quantityRaw))
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Accepted quantity must be a positive whole number in the ordered wholesale unit.`,
      }
    }

    const lotKey = `${purchase_order_item_id}|${batch_number.toLowerCase()}|${expiration_date}`
    if (seenLots.has(lotKey)) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Duplicate identical lot (PO line + batch number + expiration date) in the same receipt.`,
      }
    }
    seenLots.add(lotKey)

    const nextCum = (cumulativeByItem.get(purchase_order_item_id) ?? 0) + quantity
    if (nextCum > remainingAllowed) {
      return {
        ok: false,
        message: `Lot ${idx + 1}: Cumulative accepted quantity (${nextCum}) exceeds remaining unreceived units (${remainingAllowed}).`,
      }
    }
    cumulativeByItem.set(purchase_order_item_id, nextCum)

    parsedLines.push({
      purchase_order_item_id,
      batch_number,
      expiration_date,
      quantity,
    })
  }

  const data: ReceivePurchaseData = {
    supplier_delivery_reference: refCheck.data,
    notes: notesCheck.data,
    lines: parsedLines,
  }

  const payloadBytes = new TextEncoder().encode(JSON.stringify(data)).length
  if (payloadBytes > PURCHASING_LIMITS.maxReceiptJsonBytes) {
    return {
      ok: false,
      message: 'Receipt payload exceeds the 20,000-byte limit. Split large deliveries into smaller receipts.',
    }
  }

  return { ok: true, data }
}

export function createFrozenSupplierSubmission(params: {
  ownerId: string
  supplierId?: string
  expectedVersion: number
  data: SaveSupplierData
  requestId?: string
}): FrozenSupplierSubmission {
  const supplierId = str(
    params.supplierId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()
  const requestId = str(
    params.requestId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()

  return {
    ownerId: str(params.ownerId).toLowerCase(),
    supplierId,
    requestId,
    expectedVersion: params.expectedVersion,
    payload: {
      p_request_id: requestId,
      p_id: supplierId,
      p_expected_version: params.expectedVersion,
      p_data: params.data,
    },
  }
}

export function createFrozenPurchaseSubmission(params: {
  ownerId: string
  purchaseId?: string
  expectedVersion: number
  data: SavePurchaseData
  requestId?: string
}): FrozenPurchaseSubmission {
  const purchaseId = str(
    params.purchaseId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()
  const requestId = str(
    params.requestId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()

  return {
    ownerId: str(params.ownerId).toLowerCase(),
    purchaseId,
    requestId,
    expectedVersion: params.expectedVersion,
    payload: {
      p_request_id: requestId,
      p_id: purchaseId,
      p_expected_version: params.expectedVersion,
      p_data: params.data,
    },
  }
}

export function createFrozenAdvancePurchaseSubmission(params: {
  ownerId: string
  purchaseId: string
  expectedVersion: number
  action: PurchaseAdvanceAction
  reason: string | null
  requestId?: string
}): FrozenAdvancePurchaseSubmission {
  const purchaseId = str(params.purchaseId).toLowerCase()
  const requestId = str(
    params.requestId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()

  return {
    ownerId: str(params.ownerId).toLowerCase(),
    purchaseId,
    action: params.action,
    requestId,
    expectedVersion: params.expectedVersion,
    payload: {
      p_request_id: requestId,
      p_id: purchaseId,
      p_expected_version: params.expectedVersion,
      p_action: params.action,
      p_reason: params.action === 'mark_ordered' ? null : params.reason,
    },
  }
}

export function createFrozenReceivePurchaseSubmission(params: {
  ownerId: string
  purchaseId: string
  expectedVersion: number
  data: ReceivePurchaseData
  requestId?: string
}): FrozenReceivePurchaseSubmission {
  const purchaseId = str(params.purchaseId).toLowerCase()
  const requestId = str(
    params.requestId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()

  return {
    ownerId: str(params.ownerId).toLowerCase(),
    purchaseId,
    requestId,
    expectedVersion: params.expectedVersion,
    payload: {
      p_request_id: requestId,
      p_id: purchaseId,
      p_expected_version: params.expectedVersion,
      p_data: params.data,
    },
  }
}

export function formatPurchaseStatus(
  status: string,
  overdue: boolean = false
): { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' } {
  const normalized = status.trim().toLowerCase()
  switch (normalized) {
    case 'draft':
      return { label: 'Draft', tone: 'neutral' }
    case 'ordered':
      return { label: overdue ? 'Pending (Overdue)' : 'Pending', tone: overdue ? 'warning' : 'info' }
    case 'partially_received':
      return {
        label: overdue ? 'Partially Received (Overdue)' : 'Partially Received',
        tone: 'warning',
      }
    case 'received':
      return { label: 'Received', tone: 'success' }
    case 'closed_partial':
      return { label: 'Closed Partial', tone: 'neutral' }
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' }
    default:
      return { label: status || 'Unknown', tone: 'neutral' }
  }
}

export function hasAllowedPurchaseAction(
  detail: AdminPurchaseDetailResponse | null,
  action: PurchaseAllowedAction
): boolean {
  if (!detail) return false
  return detail.allowed_actions.includes(action)
}

export function formatPurchaseActor(
  actorName: string | null,
  performedBy: string | null
): string {
  if (actorName && actorName.trim()) return actorName.trim()
  if (performedBy && performedBy.trim()) return 'Administrator'
  return 'System'
}
