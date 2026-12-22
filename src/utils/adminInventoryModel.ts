import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import { hasDisallowedControlCharacters } from './adminCatalogModel.ts'

export const INVENTORY_LIMITS = {
  batchNumberMax: 120,
  reasonMax: 500,
  quantityMax: 2_147_483_647,
} as const

export type InventoryListStatusFilter =
  | 'active'
  | 'all'
  | 'in_stock'
  | 'low_stock'
  | 'out_of_stock'
  | 'expired'
  | 'expiring'
  | 'reserved'
  | 'in_transit'
  | 'inactive'
  | 'no_selling_unit'

export type InventoryBatchStatusFilter =
  | 'all'
  | 'available'
  | 'expired'
  | 'expiring'
  | 'depleted'
  | 'reserved'
  | 'in_transit'
  | 'unknown_expiry'
  | 'review_required'

export type StockMovementFilterType =
  | 'all'
  | 'receipt'
  | 'sale'
  | 'return'
  | 'adjustment'
  | 'expired'
  | 'damaged'
  | 'reservation'
  | 'release'
  | 'dispatch'

export type StockChangeAction = 'open_batch' | 'adjustment' | 'damaged' | 'expired'
export type BatchExpiryStatus = 'valid' | 'expiring' | 'expired' | 'unknown'

export type AdminInventoryVariantRow = {
  variant_id: string
  sku: string
  variant_name: string
  size_label: string | null
  variant_image_path: string | null
  product_id: string
  product_name: string
  product_image_path: string | null
  category_id: string
  category_name: string
  brand_id: string
  brand_name: string
  effective_active: boolean
  on_hand: number
  reserved: number
  available_unexpired: number
  expired_on_hand: number
  expiring_pieces: number
  expiring_batches: number
  unknown_expiry_pieces: number
  batch_count: number
  in_transit: number
  expired_in_transit: number
  smallest_unit_pieces: number | null
  stock_status: string
}

export type AdminInventoryListResponse = {
  as_of: string
  today: string
  timezone: string
  total_count: number
  limit: number
  offset: number
  variants: AdminInventoryVariantRow[]
}

export type AdminInventoryBatchRow = {
  id: string
  variant_id: string
  batch_number: string
  quantity_on_hand: number
  quantity_reserved: number
  expiration_date: string | null
  received_at: string | null
  created_at: string
  purchase_order_item_id: string | null
  purchase_receipt_id: string | null
  purchase_unit_cost: number | null
  purchase_pieces_per_unit: number | null
  row_version: number
  unreserved_pieces: number
  available_unexpired: number
  expiry_status: BatchExpiryStatus
  in_transit: number
  allocated_reserved: number
  ledger_on_hand: number
  ledger_reserved: number
  review_required: boolean
}

export type AdminInventoryBatchesResponse = {
  variant: {
    id: string
    sku: string
    variant_name: string
    size_label: string | null
    image_path: string | null
    is_active: boolean
  }
  product: {
    id: string
    name: string
    image_path: string | null
    is_active: boolean
  }
  category: {
    id: string
    name: string
    is_active: boolean
  }
  brand: {
    id: string
    name: string
    is_active: boolean
  }
  effective_active: boolean
  as_of: string
  today: string
  timezone: string
  total_count: number
  limit: number
  offset: number
  batches: AdminInventoryBatchRow[]
}

export type OpenBatchData = {
  variant_id: string
  batch_number: string
  expiration_date: string
  quantity_pieces: number
  reason: string
}

export type BatchDeltaData = {
  quantity_delta: number
  reason: string
}

export type AdminChangeStockParams = {
  p_request_id: string
  p_action: StockChangeAction
  p_batch_id: string
  p_expected_version: number
  p_data: OpenBatchData | BatchDeltaData
}

export type FrozenStockSubmission = {
  ownerId: string
  action: StockChangeAction
  batchId: string
  requestId: string
  expectedVersion: number
  payload: AdminChangeStockParams
}

export type AdminChangeStockResponse = {
  action: StockChangeAction
  batch: Record<string, unknown>
  movement_id: string
  quantity_delta: number
  replayed: boolean
}

export type AdminStockMovementRow = {
  id: string
  batch_id: string
  movement_type: string
  quantity_change: number
  reserved_change: number
  remarks: string | null
  performed_by: string | null
  created_at: string
  order_id: string | null
  workflow_event_id: string | null
  variant_id: string
  batch_number: string
  expiration_date: string | null
  sku: string
  variant_name: string
  size_label: string | null
  product_id: string
  product_name: string
  brand_name: string
  order_number: string | null
  actor_name: string | null
}

export type AdminStockMovementsResponse = {
  timezone: string
  total_count: number
  limit: number
  offset: number
  movements: AdminStockMovementRow[]
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/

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

function intVal(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(parsed) ? parsed : null
}

function posNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function nonNegInt(value: unknown): number | null {
  const parsed = intVal(value)
  return parsed !== null && parsed >= 0 ? parsed : null
}

function unwrapRecord(raw: unknown): Record<string, unknown> | null {
  if (Array.isArray(raw)) {
    return raw.length === 1 && isRecord(raw[0]) ? raw[0] : null
  }
  return isRecord(raw) ? raw : null
}

export function isValidIsoDateString(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false
  const [y, m, d] = dateStr.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return (
    utc.getUTCFullYear() === y &&
    utc.getUTCMonth() === m - 1 &&
    utc.getUTCDate() === d
  )
}

export function parseAdminInventoryListResponse(
  raw: unknown
): AdminInventoryListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.variants)) return null

  const as_of = str(root.as_of)
  const today = str(root.today)
  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (
    !as_of ||
    !today ||
    !timezone ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null
  ) {
    return null
  }

  const variants: AdminInventoryVariantRow[] = []
  for (const row of root.variants) {
    if (!isRecord(row)) return null
    const variant_id = str(row.variant_id).toLowerCase()
    const sku = str(row.sku)
    const variant_name = str(row.variant_name)
    const product_id = str(row.product_id).toLowerCase()
    const product_name = str(row.product_name)
    const category_id = str(row.category_id).toLowerCase()
    const category_name = str(row.category_name)
    const brand_id = str(row.brand_id).toLowerCase()
    const brand_name = str(row.brand_name)
    const effective_active = boolVal(row.effective_active)
    const on_hand = nonNegInt(row.on_hand)
    const reserved = nonNegInt(row.reserved)
    const available_unexpired = nonNegInt(row.available_unexpired)
    const expired_on_hand = nonNegInt(row.expired_on_hand)
    const expiring_pieces = nonNegInt(row.expiring_pieces)
    const expiring_batches = nonNegInt(row.expiring_batches)
    const unknown_expiry_pieces = nonNegInt(row.unknown_expiry_pieces)
    const batch_count = nonNegInt(row.batch_count)
    const in_transit = nonNegInt(row.in_transit)
    const expired_in_transit = nonNegInt(row.expired_in_transit)
    const smallest_unit_pieces =
      row.smallest_unit_pieces === null || row.smallest_unit_pieces === undefined
        ? null
        : nonNegInt(row.smallest_unit_pieces)
    const stock_status = str(row.stock_status)

    if (
      !isValidCustomerUuid(variant_id) ||
      !sku ||
      !variant_name ||
      !isValidCustomerUuid(product_id) ||
      !product_name ||
      !isValidCustomerUuid(category_id) ||
      !category_name ||
      !isValidCustomerUuid(brand_id) ||
      !brand_name ||
      effective_active === null ||
      on_hand === null ||
      reserved === null ||
      available_unexpired === null ||
      expired_on_hand === null ||
      expiring_pieces === null ||
      expiring_batches === null ||
      unknown_expiry_pieces === null ||
      batch_count === null ||
      in_transit === null ||
      expired_in_transit === null ||
      (row.smallest_unit_pieces !== null &&
        row.smallest_unit_pieces !== undefined &&
        smallest_unit_pieces === null) ||
      !stock_status
    ) {
      return null
    }

    variants.push({
      variant_id,
      sku,
      variant_name,
      size_label: nullableStr(row.size_label),
      variant_image_path: nullableStr(row.variant_image_path),
      product_id,
      product_name,
      product_image_path: nullableStr(row.product_image_path),
      category_id,
      category_name,
      brand_id,
      brand_name,
      effective_active,
      on_hand,
      reserved,
      available_unexpired,
      expired_on_hand,
      expiring_pieces,
      expiring_batches,
      unknown_expiry_pieces,
      batch_count,
      in_transit,
      expired_in_transit,
      smallest_unit_pieces,
      stock_status,
    })
  }

  return { as_of, today, timezone, total_count, limit, offset, variants }
}

export function parseAdminInventoryBatchesResponse(
  raw: unknown
): AdminInventoryBatchesResponse | null {
  const root = unwrapRecord(raw)
  if (
    !root ||
    !isRecord(root.variant) ||
    !isRecord(root.product) ||
    !isRecord(root.category) ||
    !isRecord(root.brand) ||
    !Array.isArray(root.batches)
  ) {
    return null
  }

  const vId = str(root.variant.id).toLowerCase()
  const vSku = str(root.variant.sku)
  const vName = str(root.variant.variant_name)
  const vActive = boolVal(root.variant.is_active)

  const pId = str(root.product.id).toLowerCase()
  const pName = str(root.product.name)
  const pActive = boolVal(root.product.is_active)

  const cId = str(root.category.id).toLowerCase()
  const cName = str(root.category.name)
  const cActive = boolVal(root.category.is_active)

  const bId = str(root.brand.id).toLowerCase()
  const bName = str(root.brand.name)
  const bActive = boolVal(root.brand.is_active)

  const effective_active = boolVal(root.effective_active)
  const as_of = str(root.as_of)
  const today = str(root.today)
  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (
    !isValidCustomerUuid(vId) ||
    !vSku ||
    !vName ||
    vActive === null ||
    !isValidCustomerUuid(pId) ||
    !pName ||
    pActive === null ||
    !isValidCustomerUuid(cId) ||
    !cName ||
    cActive === null ||
    !isValidCustomerUuid(bId) ||
    !bName ||
    bActive === null ||
    effective_active === null ||
    !as_of ||
    !today ||
    !timezone ||
    total_count === null ||
    limit === null ||
    limit < 1 ||
    offset === null
  ) {
    return null
  }

  const batches: AdminInventoryBatchRow[] = []
  for (const bRow of root.batches) {
    if (!isRecord(bRow)) return null
    const id = str(bRow.id).toLowerCase()
    const variant_id = str(bRow.variant_id).toLowerCase()
    const batch_number = str(bRow.batch_number)
    const quantity_on_hand = nonNegInt(bRow.quantity_on_hand)
    const quantity_reserved = nonNegInt(bRow.quantity_reserved)
    const created_at = str(bRow.created_at)
    const row_version = nonNegInt(bRow.row_version)
    const unreserved_pieces = nonNegInt(bRow.unreserved_pieces)
    const available_unexpired = nonNegInt(bRow.available_unexpired)
    const expiry_status = str(bRow.expiry_status)
    const in_transit = nonNegInt(bRow.in_transit)
    const allocated_reserved = nonNegInt(bRow.allocated_reserved)
    const ledger_on_hand = intVal(bRow.ledger_on_hand)
    const ledger_reserved = intVal(bRow.ledger_reserved)
    const review_required = boolVal(bRow.review_required)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(variant_id) ||
      !batch_number ||
      quantity_on_hand === null ||
      quantity_reserved === null ||
      !created_at ||
      row_version === null ||
      unreserved_pieces === null ||
      available_unexpired === null ||
      (expiry_status !== 'valid' &&
        expiry_status !== 'expiring' &&
        expiry_status !== 'expired' &&
        expiry_status !== 'unknown') ||
      in_transit === null ||
      allocated_reserved === null ||
      ledger_on_hand === null ||
      ledger_reserved === null ||
      review_required === null
    ) {
      return null
    }

    batches.push({
      id,
      variant_id,
      batch_number,
      quantity_on_hand,
      quantity_reserved,
      expiration_date: nullableStr(bRow.expiration_date),
      received_at: nullableStr(bRow.received_at),
      created_at,
      purchase_order_item_id: nullableStr(bRow.purchase_order_item_id),
      purchase_receipt_id: nullableStr(bRow.purchase_receipt_id),
      purchase_unit_cost:
        bRow.purchase_unit_cost === null || bRow.purchase_unit_cost === undefined
          ? null
          : posNum(bRow.purchase_unit_cost),
      purchase_pieces_per_unit:
        bRow.purchase_pieces_per_unit === null ||
        bRow.purchase_pieces_per_unit === undefined
          ? null
          : nonNegInt(bRow.purchase_pieces_per_unit),
      row_version,
      unreserved_pieces,
      available_unexpired,
      expiry_status,
      in_transit,
      allocated_reserved,
      ledger_on_hand,
      ledger_reserved,
      review_required,
    })
  }

  return {
    variant: {
      id: vId,
      sku: vSku,
      variant_name: vName,
      size_label: nullableStr(root.variant.size_label),
      image_path: nullableStr(root.variant.image_path),
      is_active: vActive,
    },
    product: {
      id: pId,
      name: pName,
      image_path: nullableStr(root.product.image_path),
      is_active: pActive,
    },
    category: { id: cId, name: cName, is_active: cActive },
    brand: { id: bId, name: bName, is_active: bActive },
    effective_active,
    as_of,
    today,
    timezone,
    total_count,
    limit,
    offset,
    batches,
  }
}

export function parseAdminChangeStockResponse(
  raw: unknown
): AdminChangeStockResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !isRecord(root.batch)) return null

  const action = str(root.action)
  const movement_id = str(root.movement_id).toLowerCase()
  const quantity_delta = intVal(root.quantity_delta)
  const replayed = boolVal(root.replayed)

  if (
    (action !== 'open_batch' &&
      action !== 'adjustment' &&
      action !== 'damaged' &&
      action !== 'expired') ||
    !isValidCustomerUuid(movement_id) ||
    quantity_delta === null ||
    replayed === null
  ) {
    return null
  }

  return {
    action,
    batch: root.batch,
    movement_id,
    quantity_delta,
    replayed,
  }
}

export function parseAdminStockMovementsResponse(
  raw: unknown
): AdminStockMovementsResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.movements)) return null

  const timezone = str(root.timezone)
  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)

  if (!timezone || total_count === null || limit === null || limit < 1 || offset === null) {
    return null
  }

  const movements: AdminStockMovementRow[] = []
  for (const row of root.movements) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const batch_id = str(row.batch_id).toLowerCase()
    const movement_type = str(row.movement_type)
    const quantity_change = intVal(row.quantity_change)
    const reserved_change = intVal(row.reserved_change)
    const created_at = str(row.created_at)
    const variant_id = str(row.variant_id).toLowerCase()
    const batch_number = str(row.batch_number)
    const sku = str(row.sku)
    const variant_name = str(row.variant_name)
    const product_id = str(row.product_id).toLowerCase()
    const product_name = str(row.product_name)
    const brand_name = str(row.brand_name)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(batch_id) ||
      !movement_type ||
      quantity_change === null ||
      reserved_change === null ||
      !created_at ||
      !isValidCustomerUuid(variant_id) ||
      !batch_number ||
      !sku ||
      !variant_name ||
      !isValidCustomerUuid(product_id) ||
      !product_name ||
      !brand_name
    ) {
      return null
    }

    movements.push({
      id,
      batch_id,
      movement_type,
      quantity_change,
      reserved_change,
      remarks: nullableStr(row.remarks),
      performed_by: nullableStr(row.performed_by),
      created_at,
      order_id: nullableStr(row.order_id),
      workflow_event_id: nullableStr(row.workflow_event_id),
      variant_id,
      batch_number,
      expiration_date: nullableStr(row.expiration_date),
      sku,
      variant_name,
      size_label: nullableStr(row.size_label),
      product_id,
      product_name,
      brand_name,
      order_number: nullableStr(row.order_number),
      actor_name: nullableStr(row.actor_name),
    })
  }

  return { timezone, total_count, limit, offset, movements }
}

/** Converts a whole-unit wholesale count into exact internal pieces. */
export function convertWholesaleToPieces(
  unitsRaw: string | number,
  piecesPerUnit: number
): { ok: true; units: number; pieces: number } | { ok: false; message: string } {
  const units =
    typeof unitsRaw === 'number' ? unitsRaw : Number(str(unitsRaw))

  if (!Number.isInteger(piecesPerUnit) || piecesPerUnit < 2) {
    return {
      ok: false,
      message: 'Selected wholesale unit must contain at least 2 pieces.',
    }
  }
  if (!Number.isInteger(units) || units <= 0) {
    return {
      ok: false,
      message: 'Wholesale unit quantity must be a positive whole number.',
    }
  }

  const pieces = units * piecesPerUnit
  if (!Number.isSafeInteger(pieces) || pieces > INVENTORY_LIMITS.quantityMax) {
    return {
      ok: false,
      message: 'Converted piece quantity exceeds inventory bounds.',
    }
  }

  return { ok: true, units, pieces }
}

export function validateStockReason(
  raw: string
): { ok: true; reason: string } | { ok: false; message: string } {
  if (hasDisallowedControlCharacters(raw, false)) {
    return {
      ok: false,
      message: 'Reason must be a single line without control characters.',
    }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, message: 'A clear reason is required for the inventory log.' }
  }
  if (trimmed.length > INVENTORY_LIMITS.reasonMax) {
    return {
      ok: false,
      message: `Reason cannot exceed ${INVENTORY_LIMITS.reasonMax} characters.`,
    }
  }
  return { ok: true, reason: trimmed }
}

export function validateOpenBatchForm(input: {
  variantId: string
  batchNumber: string
  expirationDate: string
  quantityPiecesRaw: string | number
  reason: string
  manilaToday: string
  existingBatchNumbers?: readonly string[]
}): { ok: true; data: OpenBatchData } | { ok: false; message: string } {
  const variant_id = str(input.variantId).toLowerCase()
  if (!isValidCustomerUuid(variant_id)) {
    return { ok: false, message: 'A valid variant ID is required.' }
  }

  if (hasDisallowedControlCharacters(input.batchNumber, false)) {
    return {
      ok: false,
      message: 'Batch number cannot contain line breaks or control characters.',
    }
  }
  const batch_number = input.batchNumber.trim()
  if (!batch_number) {
    return { ok: false, message: 'Batch number is required.' }
  }
  if (batch_number.length > INVENTORY_LIMITS.batchNumberMax) {
    return {
      ok: false,
      message: `Batch number cannot exceed ${INVENTORY_LIMITS.batchNumberMax} characters.`,
    }
  }

  if (input.existingBatchNumbers) {
    const normalizedNew = batch_number.toLowerCase()
    if (
      input.existingBatchNumbers.some(
        (existing) => existing.trim().toLowerCase() === normalizedNew
      )
    ) {
      return {
        ok: false,
        message: 'A batch with this batch number already exists for this variant.',
      }
    }
  }

  const expiration_date = str(input.expirationDate)
  if (!isValidIsoDateString(expiration_date)) {
    return { ok: false, message: 'Enter a valid expiration date (YYYY-MM-DD).' }
  }
  if (expiration_date <= str(input.manilaToday)) {
    return {
      ok: false,
      message:
        'Opening stock requires a future expiration date strictly after today in Manila time (expiration equal to today counts as expired).',
    }
  }

  const quantity_pieces =
    typeof input.quantityPiecesRaw === 'number'
      ? input.quantityPiecesRaw
      : Number(str(input.quantityPiecesRaw))
  if (
    !Number.isInteger(quantity_pieces) ||
    quantity_pieces <= 0 ||
    quantity_pieces > INVENTORY_LIMITS.quantityMax
  ) {
    return {
      ok: false,
      message: 'Opening quantity must be a positive whole number of pieces.',
    }
  }

  const reasonCheck = validateStockReason(input.reason)
  if (!reasonCheck.ok) return reasonCheck

  return {
    ok: true,
    data: {
      variant_id,
      batch_number,
      expiration_date,
      quantity_pieces,
      reason: reasonCheck.reason,
    },
  }
}

export function validateBatchStockAdjustment(input: {
  action: 'adjustment' | 'damaged' | 'expired'
  batch: Pick<
    AdminInventoryBatchRow,
    | 'quantity_on_hand'
    | 'quantity_reserved'
    | 'unreserved_pieces'
    | 'expiry_status'
    | 'review_required'
  > & {
    purchase_order_item_id?: string | null
    purchase_receipt_id?: string | null
  }
  quantityDeltaRaw: string | number
  reason: string
}):
  | { ok: true; data: BatchDeltaData; expectedRemainingOnHand: number }
  | { ok: false; message: string } {
  const { action, batch } = input

  if (batch.review_required) {
    return {
      ok: false,
      message:
        'This batch requires reconciliation review before normal stock adjustments can run.',
    }
  }

  const quantity_delta =
    typeof input.quantityDeltaRaw === 'number'
      ? input.quantityDeltaRaw
      : Number(str(input.quantityDeltaRaw))

  if (!Number.isInteger(quantity_delta) || quantity_delta === 0) {
    return {
      ok: false,
      message: 'Quantity change must be a non-zero whole number of pieces.',
    }
  }

  const isPurchaseLinked = Boolean(
    batch.purchase_order_item_id || batch.purchase_receipt_id
  )
  if (isPurchaseLinked && quantity_delta > 0) {
    return {
      ok: false,
      message:
        'Positive manual stock adjustments are prohibited on purchase-linked batches. Receive a new purchase lot instead.',
    }
  }

  if (action === 'damaged' && quantity_delta >= 0) {
    return {
      ok: false,
      message: 'Damaged-stock disposal must enter a negative piece change (or positive pieces to deduct via negative delta).',
    }
  }

  if (action === 'expired') {
    if (batch.expiry_status !== 'expired') {
      return {
        ok: false,
        message:
          'Expired-stock disposal is only allowed on batches whose expiration date has passed.',
      }
    }
    if (quantity_delta >= 0) {
      return {
        ok: false,
        message: 'Expired-stock disposal requires a negative piece adjustment.',
      }
    }
  }

  if (
    quantity_delta > 0 &&
    (batch.expiry_status === 'expired' || batch.expiry_status === 'unknown')
  ) {
    return {
      ok: false,
      message:
        'Cannot increase stock on an expired or unknown-expiry batch. Record a new unexpired batch instead.',
    }
  }

  if (quantity_delta < 0) {
    const deductAmount = Math.abs(quantity_delta)
    if (deductAmount > batch.unreserved_pieces) {
      return {
        ok: false,
        message: `Only ${batch.unreserved_pieces} unreserved piece(s) can be deducted; ${batch.quantity_reserved} reserved piece(s) are protected for orders.`,
      }
    }
  }

  const expectedRemainingOnHand = batch.quantity_on_hand + quantity_delta
  if (
    expectedRemainingOnHand < batch.quantity_reserved ||
    expectedRemainingOnHand < 0 ||
    expectedRemainingOnHand > INVENTORY_LIMITS.quantityMax
  ) {
    return {
      ok: false,
      message: 'Resulting warehouse balance cannot drop below reserved stock or exceed bounds.',
    }
  }

  const reasonCheck = validateStockReason(input.reason)
  if (!reasonCheck.ok) return reasonCheck

  return {
    ok: true,
    data: {
      quantity_delta,
      reason: reasonCheck.reason,
    },
    expectedRemainingOnHand,
  }
}

export function createFrozenStockSubmission(params: {
  ownerId: string
  action: StockChangeAction
  batchId?: string
  expectedVersion: number
  data: OpenBatchData | BatchDeltaData
  requestId?: string
}): FrozenStockSubmission {
  const batchId = str(
    params.batchId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()
  const requestId = str(
    params.requestId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()

  return {
    ownerId: str(params.ownerId).toLowerCase(),
    action: params.action,
    batchId,
    requestId,
    expectedVersion: params.expectedVersion,
    payload: {
      p_request_id: requestId,
      p_action: params.action,
      p_batch_id: batchId,
      p_expected_version: params.expectedVersion,
      p_data: params.data,
    },
  }
}

export function formatInventoryStockStatus(status: string): {
  label: string
  tone: 'success' | 'warning' | 'danger' | 'neutral'
} {
  switch (status.trim().toLowerCase()) {
    case 'in_stock':
      return { label: 'In stock', tone: 'success' }
    case 'low_stock':
      return { label: 'Low stock', tone: 'warning' }
    case 'out_of_stock':
      return { label: 'Out of stock', tone: 'danger' }
    case 'no_selling_unit':
      return { label: 'No selling unit', tone: 'neutral' }
    default:
      return { label: status || 'Unknown', tone: 'neutral' }
  }
}

export function formatExpiryStatus(status: BatchExpiryStatus): {
  label: string
  tone: 'success' | 'warning' | 'danger' | 'neutral'
} {
  switch (status) {
    case 'valid':
      return { label: 'Valid', tone: 'success' }
    case 'expiring':
      return { label: 'Expiring ≤30d', tone: 'warning' }
    case 'expired':
      return { label: 'Expired', tone: 'danger' }
    case 'unknown':
      return { label: 'Unknown expiry', tone: 'warning' }
  }
}

export function formatSignedQuantityDelta(delta: number): string {
  if (delta > 0) return `+${delta.toLocaleString('en-US')}`
  if (delta < 0) return `-${Math.abs(delta).toLocaleString('en-US')}`
  return '0'
}

export function formatMovementTypeLabel(type: string): string {
  switch (type.trim().toLowerCase()) {
    case 'receipt':
      return 'Opening / Receipt'
    case 'sale':
      return 'Sale Fulfillment'
    case 'return':
      return 'Delivery Return'
    case 'adjustment':
      return 'Adjustment'
    case 'expired':
      return 'Expired Disposal'
    case 'damaged':
      return 'Damaged Deduction'
    case 'reservation':
      return 'Order Reservation'
    case 'release':
      return 'Reservation Release'
    case 'dispatch':
      return 'In-Transit Dispatch'
    default:
      return type || 'Movement'
  }
}

export type BatchAcquisitionCostSummary =
  | {
      known: true
      isPurchaseLinked: boolean
      unitCost: number
      piecesPerUnit: number
      approxCostPerPiece: number
      remainingCostBasis: number
    }
  | {
      known: false
      isPurchaseLinked: boolean
    }

/**
 * Computes acquisition cost metadata for an inventory batch preserving the exact
 * purchase_unit_cost / purchase_pieces_per_unit ratio without premature rounding.
 * Legacy/manual batches explicitly report unknown cost (never ₱0.00).
 */
export function computeBatchAcquisitionCost(
  batch: Pick<
    AdminInventoryBatchRow,
    | 'quantity_on_hand'
    | 'purchase_order_item_id'
    | 'purchase_receipt_id'
    | 'purchase_unit_cost'
    | 'purchase_pieces_per_unit'
  >
): BatchAcquisitionCostSummary {
  const isPurchaseLinked = Boolean(
    batch.purchase_order_item_id || batch.purchase_receipt_id
  )
  const unitCost = batch.purchase_unit_cost
  const piecesPerUnit = batch.purchase_pieces_per_unit

  if (
    unitCost === null ||
    piecesPerUnit === null ||
    !Number.isFinite(unitCost) ||
    unitCost <= 0 ||
    !Number.isInteger(piecesPerUnit) ||
    piecesPerUnit < 2
  ) {
    return { known: false, isPurchaseLinked }
  }

  const approxCostPerPiece = unitCost / piecesPerUnit
  const exactTotalCents = Math.round(
    ((batch.quantity_on_hand * Math.round(unitCost * 100)) / piecesPerUnit)
  )
  return {
    known: true,
    isPurchaseLinked,
    unitCost,
    piecesPerUnit,
    approxCostPerPiece,
    remainingCostBasis: exactTotalCents / 100,
  }
}

export function formatMovementActor(
  actorName: string | null,
  performedBy: string | null
): string {
  if (actorName && actorName.trim()) return actorName.trim()
  if (performedBy && performedBy.trim()) return 'Administrator'
  return 'System / Historical'
}
