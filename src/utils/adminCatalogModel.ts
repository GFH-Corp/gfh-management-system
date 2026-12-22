import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import { isValidProductImagePath } from './productImageModel.ts'

export const CATALOG_LIMITS = {
  categoryBrandNameMax: 120,
  productNameMax: 180,
  descriptionMax: 3000,
  skuMax: 100,
  variantNameMax: 150,
  sizeLabelMax: 100,
  sortOrderMax: 1_000_000,
  priceMax: 9_999_999_999.99,
  piecesPerUnitMin: 2,
  piecesPerUnitMax: 2_147_483_647,
} as const

export type CatalogEntityType =
  | 'category'
  | 'brand'
  | 'product'
  | 'variant'
  | 'selling_unit'

export type CatalogListStatusFilter =
  | 'all'
  | 'active'
  | 'inactive'
  | 'online'
  | 'offline'

export type WholesaleUnitName = 'pack' | 'box' | 'case'

export type AdminCatalogCategory = {
  id: string
  name: string
  sort_order: number
  is_active: boolean
  created_at: string
  row_version: number
}

export type AdminCatalogBrand = {
  id: string
  name: string
  is_active: boolean
  created_at: string
  row_version: number
}

export type AdminCatalogCounts = {
  products: number
  variants: number
  selling_units: number
  categories: number
  brands: number
  active_products: number
  active_variants?: number
  active_selling_units?: number
  online_products: number
}

export type AdminCatalogOptionsResponse = {
  categories: AdminCatalogCategory[]
  brands: AdminCatalogBrand[]
  counts: AdminCatalogCounts
}

export type AdminCatalogListProduct = {
  id: string
  category_id: string
  brand_id: string
  name: string
  description: string | null
  image_path: string | null
  is_active: boolean
  created_at: string
  row_version: number
  category_name: string
  brand_name: string
  effective_active: boolean
  variant_count: number
  unit_count: number
  online_unit_count: number
}

export type AdminCatalogListResponse = {
  total_count: number
  limit: number
  offset: number
  products: AdminCatalogListProduct[]
}

export type AdminCatalogSellingUnit = {
  id: string
  variant_id: string
  unit_name: WholesaleUnitName
  pieces_per_unit: number
  price: number
  is_active: boolean
  is_online_enabled: boolean
  effective_online: boolean
  created_at: string
  row_version: number
}

export type AdminCatalogVariant = {
  id: string
  product_id: string
  sku: string
  variant_name: string
  size_label: string | null
  image_path: string | null
  is_active: boolean
  identity_locked: boolean
  effective_active: boolean
  created_at: string
  row_version: number
  selling_units: AdminCatalogSellingUnit[]
}

export type AdminCatalogProductRow = {
  id: string
  category_id: string
  brand_id: string
  name: string
  description: string | null
  image_path: string | null
  is_active: boolean
  created_at: string
  row_version: number
}

export type AdminCatalogDetailResponse = {
  product: AdminCatalogProductRow
  category: AdminCatalogCategory
  brand: AdminCatalogBrand
  effective_active: boolean
  variants: AdminCatalogVariant[]
}

export type AdminSaveCatalogDataByEntity = {
  category: {
    name: string
    sort_order: number
    is_active: boolean
  }
  brand: {
    name: string
    is_active: boolean
  }
  product: {
    name: string
    category_id: string
    brand_id: string
    description: string | null
    image_path: string | null
    is_active: boolean
  }
  variant: {
    product_id: string
    sku: string
    variant_name: string
    size_label: string | null
    image_path: string | null
    is_active: boolean
  }
  selling_unit: {
    variant_id: string
    unit_name: WholesaleUnitName
    pieces_per_unit: number
    price: number
    is_active: boolean
    is_online_enabled: boolean
  }
}

export type AdminSaveCatalogParams<E extends CatalogEntityType = CatalogEntityType> = {
  p_request_id: string
  p_entity: E
  p_id: string
  p_expected_version: number
  p_data: AdminSaveCatalogDataByEntity[E]
}

export type FrozenCatalogSubmission<E extends CatalogEntityType = CatalogEntityType> = {
  ownerId: string
  entity: E
  entityId: string
  requestId: string
  expectedVersion: number
  payload: AdminSaveCatalogParams<E>
}

export type AdminSaveCatalogResponse = {
  entity: CatalogEntityType
  row: Record<string, unknown>
  replayed: boolean
}

export type AdminCatalogInventoryErrorCode =
  | 'GFH_AUTH_REQUIRED'
  | 'GFH_ADMIN_REQUIRED'
  | 'GFH_WORKFLOW_ACCESS_DENIED'
  | 'GFH_INVALID_ADMIN_REQUEST'
  | 'GFH_INVALID_ADMIN_DATA'
  | 'GFH_ADMIN_REQUEST_CONFLICT'
  | 'GFH_ADMIN_VERSION_CHANGED'
  | 'GFH_CATALOG_DUPLICATE'
  | 'GFH_CATALOG_PARENT_NOT_FOUND'
  | 'GFH_CATALOG_IDENTITY_IMMUTABLE'
  | 'GFH_CATALOG_NOT_FOUND'
  | 'GFH_INVALID_WHOLESALE_UNIT'
  | 'GFH_INVALID_PRODUCT_IMAGE'
  | 'GFH_INVALID_ADMIN_FILTER'
  | 'GFH_BATCH_DUPLICATE'
  | 'GFH_BATCH_NOT_FOUND'
  | 'GFH_INVALID_EXPIRATION_DATE'
  | 'GFH_INVALID_STOCK_DELTA'
  | 'GFH_BATCH_NOT_EXPIRED'
  | 'GFH_STOCK_RESERVED_OR_INSUFFICIENT'
  | 'GFH_STOCK_LIMIT'
  | 'GFH_INVENTORY_INCONSISTENT'
  | 'GFH_SUPPLIER_DUPLICATE'
  | 'GFH_SUPPLIER_UNAVAILABLE'
  | 'GFH_INVALID_SUPPLIER_EMAIL'
  | 'GFH_INVALID_SUPPLIER_PHONE'
  | 'GFH_INVALID_PURCHASE_DATE'
  | 'GFH_INVALID_PURCHASE_ITEMS'
  | 'GFH_DUPLICATE_PURCHASE_UNIT'
  | 'GFH_SUPPLIER_PRICE_MISSING'
  | 'GFH_SUPPLIER_PRICE_CHANGED'
  | 'GFH_SUPPLIER_PRODUCT_MISMATCH'
  | 'GFH_PURCHASE_UNIT_UNAVAILABLE'
  | 'GFH_PURCHASE_AMOUNT_TOO_LARGE'
  | 'GFH_PURCHASE_DUPLICATE'
  | 'GFH_PURCHASE_NOT_FOUND'
  | 'GFH_INVALID_PURCHASE_TRANSITION'
  | 'GFH_INVALID_RECEIPT_ITEMS'
  | 'GFH_PURCHASE_LINE_NOT_FOUND'
  | 'GFH_DUPLICATE_RECEIPT_LOT'
  | 'GFH_PURCHASE_OVER_RECEIPT'
  | 'GFH_PURCHASE_STOCK_INCREASE_FORBIDDEN'
  | 'GFH_BATCH_IDENTITY_IMMUTABLE'
  | 'STORAGE_UPLOAD_DENIED'
  | 'STORAGE_UPLOAD_FAILED'
  | 'RPC_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'NETWORK_UNCERTAIN'

export type ClassifiedAdminCatalogInventoryError = {
  code: AdminCatalogInventoryErrorCode
  userMessage: string
  requiresAuthRecheck?: boolean
  shouldRefresh?: boolean
  isUncertain?: boolean
  isConflictStop?: boolean
  isVersionConflict?: boolean
  isNotFound?: boolean
}

const PRICE_REGEX = /^\d+(?:\.\d{1,2})?$/

export function hasDisallowedControlCharacters(
  raw: string,
  allowNewlines: boolean = false
): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 127) return true
    if (code < 32) {
      if (allowNewlines && (code === 9 || code === 10 || code === 13)) {
        continue
      }
      return true
    }
  }
  return false
}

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

function parseCategoryRow(raw: unknown): AdminCatalogCategory | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const name = str(raw.name)
  const sort_order = nonNegInt(raw.sort_order)
  const is_active = boolVal(raw.is_active)
  const created_at = str(raw.created_at)
  const row_version = nonNegInt(raw.row_version)

  if (
    !isValidCustomerUuid(id) ||
    !name ||
    sort_order === null ||
    is_active === null ||
    !created_at ||
    row_version === null
  ) {
    return null
  }

  return { id, name, sort_order, is_active, created_at, row_version }
}

function parseBrandRow(raw: unknown): AdminCatalogBrand | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const name = str(raw.name)
  const is_active = boolVal(raw.is_active)
  const created_at = str(raw.created_at)
  const row_version = nonNegInt(raw.row_version)

  if (
    !isValidCustomerUuid(id) ||
    !name ||
    is_active === null ||
    !created_at ||
    row_version === null
  ) {
    return null
  }

  return { id, name, is_active, created_at, row_version }
}

function parseSellingUnitRow(raw: unknown): AdminCatalogSellingUnit | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id).toLowerCase()
  const variant_id = str(raw.variant_id).toLowerCase()
  const unitNameRaw = str(raw.unit_name).toLowerCase()
  const pieces_per_unit = nonNegInt(raw.pieces_per_unit)
  const price = nonNegNum(raw.price)
  const is_active = boolVal(raw.is_active)
  const is_online_enabled = boolVal(raw.is_online_enabled)
  const effective_online = boolVal(raw.effective_online)
  const created_at = str(raw.created_at)
  const row_version = nonNegInt(raw.row_version)

  if (
    !isValidCustomerUuid(id) ||
    !isValidCustomerUuid(variant_id) ||
    (unitNameRaw !== 'pack' && unitNameRaw !== 'box' && unitNameRaw !== 'case') ||
    pieces_per_unit === null ||
    pieces_per_unit < 2 ||
    price === null ||
    price <= 0 ||
    is_active === null ||
    is_online_enabled === null ||
    effective_online === null ||
    !created_at ||
    row_version === null
  ) {
    return null
  }

  return {
    id,
    variant_id,
    unit_name: unitNameRaw,
    pieces_per_unit,
    price,
    is_active,
    is_online_enabled,
    effective_online,
    created_at,
    row_version,
  }
}

export function parseAdminCatalogOptionsResponse(
  raw: unknown
): AdminCatalogOptionsResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.categories) || !Array.isArray(root.brands)) {
    return null
  }
  if (!isRecord(root.counts)) return null

  const categories: AdminCatalogCategory[] = []
  for (const row of root.categories) {
    const parsed = parseCategoryRow(row)
    if (!parsed) return null
    categories.push(parsed)
  }

  const brands: AdminCatalogBrand[] = []
  for (const row of root.brands) {
    const parsed = parseBrandRow(row)
    if (!parsed) return null
    brands.push(parsed)
  }

  const products = nonNegInt(root.counts.products)
  const variants = nonNegInt(root.counts.variants)
  const selling_units = nonNegInt(root.counts.selling_units)
  const catCount = nonNegInt(root.counts.categories)
  const brandCount = nonNegInt(root.counts.brands)
  const active_products = nonNegInt(root.counts.active_products)
  const online_products = nonNegInt(root.counts.online_products)

  if (
    products === null ||
    variants === null ||
    selling_units === null ||
    catCount === null ||
    brandCount === null ||
    active_products === null ||
    online_products === null
  ) {
    return null
  }

  return {
    categories,
    brands,
    counts: {
      products,
      variants,
      selling_units,
      categories: catCount,
      brands: brandCount,
      active_products,
      active_variants: nonNegInt(root.counts.active_variants) ?? undefined,
      active_selling_units: nonNegInt(root.counts.active_selling_units) ?? undefined,
      online_products,
    },
  }
}

export function parseAdminCatalogListResponse(
  raw: unknown
): AdminCatalogListResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !Array.isArray(root.products)) return null

  const total_count = nonNegInt(root.total_count)
  const limit = nonNegInt(root.limit)
  const offset = nonNegInt(root.offset)
  if (total_count === null || limit === null || limit < 1 || offset === null) {
    return null
  }

  const products: AdminCatalogListProduct[] = []
  for (const row of root.products) {
    if (!isRecord(row)) return null
    const id = str(row.id).toLowerCase()
    const category_id = str(row.category_id).toLowerCase()
    const brand_id = str(row.brand_id).toLowerCase()
    const name = str(row.name)
    const is_active = boolVal(row.is_active)
    const created_at = str(row.created_at)
    const row_version = nonNegInt(row.row_version)
    const category_name = str(row.category_name)
    const brand_name = str(row.brand_name)
    const effective_active = boolVal(row.effective_active)
    const variant_count = nonNegInt(row.variant_count)
    const unit_count = nonNegInt(row.unit_count)
    const online_unit_count = nonNegInt(row.online_unit_count)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(category_id) ||
      !isValidCustomerUuid(brand_id) ||
      !name ||
      is_active === null ||
      !created_at ||
      row_version === null ||
      !category_name ||
      !brand_name ||
      effective_active === null ||
      variant_count === null ||
      unit_count === null ||
      online_unit_count === null
    ) {
      return null
    }

    products.push({
      id,
      category_id,
      brand_id,
      name,
      description: nullableStr(row.description),
      image_path: nullableStr(row.image_path),
      is_active,
      created_at,
      row_version,
      category_name,
      brand_name,
      effective_active,
      variant_count,
      unit_count,
      online_unit_count,
    })
  }

  return { total_count, limit, offset, products }
}

export function parseAdminCatalogDetailResponse(
  raw: unknown
): AdminCatalogDetailResponse | null {
  const root = unwrapRecord(raw)
  if (
    !root ||
    !isRecord(root.product) ||
    !isRecord(root.category) ||
    !isRecord(root.brand) ||
    !Array.isArray(root.variants)
  ) {
    return null
  }

  const p = root.product
  const pId = str(p.id).toLowerCase()
  const pCategoryId = str(p.category_id).toLowerCase()
  const pBrandId = str(p.brand_id).toLowerCase()
  const pName = str(p.name)
  const pActive = boolVal(p.is_active)
  const pCreatedAt = str(p.created_at)
  const pRowVersion = nonNegInt(p.row_version)
  const effective_active = boolVal(root.effective_active)

  const category = parseCategoryRow(root.category)
  const brand = parseBrandRow(root.brand)

  if (
    !isValidCustomerUuid(pId) ||
    !isValidCustomerUuid(pCategoryId) ||
    !isValidCustomerUuid(pBrandId) ||
    !pName ||
    pActive === null ||
    !pCreatedAt ||
    pRowVersion === null ||
    effective_active === null ||
    !category ||
    !brand
  ) {
    return null
  }

  const variants: AdminCatalogVariant[] = []
  for (const vRow of root.variants) {
    if (!isRecord(vRow) || !Array.isArray(vRow.selling_units)) return null
    const id = str(vRow.id).toLowerCase()
    const product_id = str(vRow.product_id).toLowerCase()
    const sku = str(vRow.sku)
    const variant_name = str(vRow.variant_name)
    const is_active = boolVal(vRow.is_active)
    const identity_locked = boolVal(vRow.identity_locked)
    const vEffectiveActive = boolVal(vRow.effective_active)
    const created_at = str(vRow.created_at)
    const row_version = nonNegInt(vRow.row_version)

    if (
      !isValidCustomerUuid(id) ||
      !isValidCustomerUuid(product_id) ||
      !sku ||
      !variant_name ||
      is_active === null ||
      identity_locked === null ||
      vEffectiveActive === null ||
      !created_at ||
      row_version === null
    ) {
      return null
    }

    const selling_units: AdminCatalogSellingUnit[] = []
    for (const uRow of vRow.selling_units) {
      const unit = parseSellingUnitRow(uRow)
      if (!unit) return null
      if (unit.unit_name === 'case') selling_units.push(unit)
    }

    variants.push({
      id,
      product_id,
      sku,
      variant_name,
      size_label: nullableStr(vRow.size_label),
      image_path: nullableStr(vRow.image_path),
      is_active,
      identity_locked,
      effective_active: vEffectiveActive,
      created_at,
      row_version,
      selling_units,
    })
  }

  return {
    product: {
      id: pId,
      category_id: pCategoryId,
      brand_id: pBrandId,
      name: pName,
      description: nullableStr(p.description),
      image_path: nullableStr(p.image_path),
      is_active: pActive,
      created_at: pCreatedAt,
      row_version: pRowVersion,
    },
    category,
    brand,
    effective_active,
    variants,
  }
}

export function parseAdminSaveCatalogResponse(
  raw: unknown
): AdminSaveCatalogResponse | null {
  const root = unwrapRecord(raw)
  if (!root || !isRecord(root.row)) return null

  const entity = str(root.entity)
  if (
    entity !== 'category' &&
    entity !== 'brand' &&
    entity !== 'product' &&
    entity !== 'variant' &&
    entity !== 'selling_unit'
  ) {
    return null
  }

  const replayed = boolVal(root.replayed)
  if (replayed === null) return null

  return { entity, row: root.row, replayed }
}

type ValidationResult<T> = { ok: true; data: T } | { ok: false; message: string }

function validateSingleLineRequired(
  raw: string,
  label: string,
  maxLength: number
): ValidationResult<string> {
  if (hasDisallowedControlCharacters(raw, false)) {
    return {
      ok: false,
      message: `${label} cannot contain line breaks or control characters.`,
    }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, message: `${label} is required.` }
  }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      message: `${label} cannot exceed ${maxLength} characters.`,
    }
  }
  return { ok: true, data: trimmed }
}

function validateSingleLineOptional(
  raw: string,
  label: string,
  maxLength: number
): ValidationResult<string | null> {
  if (hasDisallowedControlCharacters(raw, false)) {
    return {
      ok: false,
      message: `${label} cannot contain line breaks or control characters.`,
    }
  }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, data: null }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      message: `${label} cannot exceed ${maxLength} characters.`,
    }
  }
  return { ok: true, data: trimmed }
}

export function validateCategoryForm(input: {
  name: string
  sortOrderRaw: string | number
  isActive: boolean
}): ValidationResult<AdminSaveCatalogDataByEntity['category']> {
  const nameCheck = validateSingleLineRequired(
    input.name,
    'Category name',
    CATALOG_LIMITS.categoryBrandNameMax
  )
  if (!nameCheck.ok) return nameCheck

  if (nameCheck.data.toLowerCase() === 'all products') {
    return {
      ok: false,
      message:
        '"All Products" is a built-in storefront filter and cannot be added as a database category.',
    }
  }

  const sortOrderNum =
    typeof input.sortOrderRaw === 'number'
      ? input.sortOrderRaw
      : Number(str(input.sortOrderRaw))
  if (
    !Number.isInteger(sortOrderNum) ||
    sortOrderNum < 0 ||
    sortOrderNum > CATALOG_LIMITS.sortOrderMax
  ) {
    return {
      ok: false,
      message: `Sort order must be a whole number from 0 to ${CATALOG_LIMITS.sortOrderMax.toLocaleString()}.`,
    }
  }

  return {
    ok: true,
    data: {
      name: nameCheck.data,
      sort_order: sortOrderNum,
      is_active: Boolean(input.isActive),
    },
  }
}

export function validateBrandForm(input: {
  name: string
  isActive: boolean
}): ValidationResult<AdminSaveCatalogDataByEntity['brand']> {
  const nameCheck = validateSingleLineRequired(
    input.name,
    'Brand name',
    CATALOG_LIMITS.categoryBrandNameMax
  )
  if (!nameCheck.ok) return nameCheck

  return {
    ok: true,
    data: {
      name: nameCheck.data,
      is_active: Boolean(input.isActive),
    },
  }
}

export function validateProductForm(input: {
  name: string
  categoryId: string
  brandId: string
  description: string
  imagePath: string | null
  isActive: boolean
}): ValidationResult<AdminSaveCatalogDataByEntity['product']> {
  const nameCheck = validateSingleLineRequired(
    input.name,
    'Product name',
    CATALOG_LIMITS.productNameMax
  )
  if (!nameCheck.ok) return nameCheck

  const category_id = str(input.categoryId).toLowerCase()
  if (!isValidCustomerUuid(category_id)) {
    return { ok: false, message: 'Select a valid product category.' }
  }

  const brand_id = str(input.brandId).toLowerCase()
  if (!isValidCustomerUuid(brand_id)) {
    return { ok: false, message: 'Select a valid product brand.' }
  }

  if (hasDisallowedControlCharacters(input.description, true)) {
    return {
      ok: false,
      message: 'Description contains unsupported control characters.',
    }
  }
  const trimmedDescription = input.description.trim()
  if (trimmedDescription.length > CATALOG_LIMITS.descriptionMax) {
    return {
      ok: false,
      message: `Description cannot exceed ${CATALOG_LIMITS.descriptionMax.toLocaleString()} characters.`,
    }
  }

  const cleanedImagePath = nullableStr(input.imagePath)
  if (cleanedImagePath !== null && !isValidProductImagePath(cleanedImagePath)) {
    return {
      ok: false,
      message: 'Product image path is invalid for gfh-product-images.',
    }
  }

  return {
    ok: true,
    data: {
      name: nameCheck.data,
      category_id,
      brand_id,
      description: trimmedDescription || null,
      image_path: cleanedImagePath,
      is_active: Boolean(input.isActive),
    },
  }
}

export function validateVariantForm(input: {
  productId: string
  sku: string
  variantName: string
  sizeLabel: string
  imagePath: string | null
  isActive: boolean
}): ValidationResult<AdminSaveCatalogDataByEntity['variant']> {
  const product_id = str(input.productId).toLowerCase()
  if (!isValidCustomerUuid(product_id)) {
    return { ok: false, message: 'A valid parent product ID is required.' }
  }

  const skuCheck = validateSingleLineRequired(
    input.sku,
    'SKU',
    CATALOG_LIMITS.skuMax
  )
  if (!skuCheck.ok) return skuCheck

  const variantNameCheck = validateSingleLineRequired(
    input.variantName,
    'Variant name',
    CATALOG_LIMITS.variantNameMax
  )
  if (!variantNameCheck.ok) return variantNameCheck

  const sizeCheck = validateSingleLineOptional(
    input.sizeLabel,
    'Size label',
    CATALOG_LIMITS.sizeLabelMax
  )
  if (!sizeCheck.ok) return sizeCheck

  const cleanedImagePath = nullableStr(input.imagePath)
  if (cleanedImagePath !== null && !isValidProductImagePath(cleanedImagePath)) {
    return {
      ok: false,
      message: 'Variant image path is invalid for gfh-product-images.',
    }
  }

  return {
    ok: true,
    data: {
      product_id,
      sku: skuCheck.data,
      variant_name: variantNameCheck.data,
      size_label: sizeCheck.data,
      image_path: cleanedImagePath,
      is_active: Boolean(input.isActive),
    },
  }
}

export function validateSellingUnitForm(input: {
  variantId: string
  unitName: string
  piecesPerUnitRaw: string | number
  priceRaw: string | number
  isActive: boolean
  isOnlineEnabled: boolean
}): ValidationResult<AdminSaveCatalogDataByEntity['selling_unit']> {
  const variant_id = str(input.variantId).toLowerCase()
  if (!isValidCustomerUuid(variant_id)) {
    return { ok: false, message: 'A valid variant ID is required.' }
  }

  const normalizedUnit = str(input.unitName).toLowerCase()
  if (normalizedUnit !== 'case') {
    return {
      ok: false,
      message: 'Choose case packaging for new sales.',
    }
  }

  const pieces =
    typeof input.piecesPerUnitRaw === 'number'
      ? input.piecesPerUnitRaw
      : Number(str(input.piecesPerUnitRaw))
  if (
    !Number.isInteger(pieces) ||
    pieces < CATALOG_LIMITS.piecesPerUnitMin ||
    pieces > CATALOG_LIMITS.piecesPerUnitMax
  ) {
    return {
      ok: false,
      message:
        'Pieces per wholesale unit must be a whole number of at least 2. Retail single-piece selling units are not permitted.',
    }
  }

  const rawPriceText =
    typeof input.priceRaw === 'number'
      ? String(input.priceRaw)
      : str(input.priceRaw)
  if (!PRICE_REGEX.test(rawPriceText)) {
    return {
      ok: false,
      message: 'Enter a valid wholesale price in PHP with at most two decimal places.',
    }
  }

  const price = Math.round(Number(rawPriceText) * 100) / 100
  if (!Number.isFinite(price) || price <= 0 || price > CATALOG_LIMITS.priceMax) {
    return {
      ok: false,
      message: `Wholesale price must be greater than ₱0.00 and at most ₱${CATALOG_LIMITS.priceMax.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    }
  }

  return {
    ok: true,
    data: {
      variant_id,
      unit_name: normalizedUnit,
      pieces_per_unit: pieces,
      price,
      is_active: Boolean(input.isActive),
      is_online_enabled: Boolean(input.isOnlineEnabled),
    },
  }
}

export function createFrozenCatalogSubmission<E extends CatalogEntityType>(params: {
  ownerId: string
  entity: E
  entityId: string
  expectedVersion: number
  data: AdminSaveCatalogDataByEntity[E]
  requestId?: string
}): FrozenCatalogSubmission<E> {
  const normalizedEntityId = str(params.entityId).toLowerCase()
  const requestId = str(
    params.requestId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()

  return {
    ownerId: str(params.ownerId).toLowerCase(),
    entity: params.entity,
    entityId: normalizedEntityId,
    requestId,
    expectedVersion: params.expectedVersion,
    payload: {
      p_request_id: requestId,
      p_entity: params.entity,
      p_id: normalizedEntityId,
      p_expected_version: params.expectedVersion,
      p_data: params.data,
    },
  }
}

/** Explains local vs effective parent visibility vs online selling unit availability without assuming stock. */
export function describeProductVisibilityState(params: {
  productActive: boolean
  categoryActive: boolean
  brandActive: boolean
  effectiveActive: boolean
  onlineUnitCount: number
  totalUnitCount: number
}): {
  badgeLabel: string
  tone: 'success' | 'warning' | 'neutral' | 'danger'
  summary: string
} {
  if (!params.productActive) {
    return {
      badgeLabel: 'Draft / Archived',
      tone: 'neutral',
      summary:
        'Product is locally inactive, so it is hidden from the online storefront without affecting existing orders or warehouse batches.',
    }
  }

  if (!params.categoryActive || !params.brandActive || !params.effectiveActive) {
    const blockedParents: string[] = []
    if (!params.categoryActive) blockedParents.push('parent category')
    if (!params.brandActive) blockedParents.push('parent brand')
    return {
      badgeLabel: 'Parent Inactive',
      tone: 'warning',
      summary: `Locally active, but hidden online because its ${blockedParents.join(' and ') || 'parent entity'} is archived.`,
    }
  }

  if (params.totalUnitCount === 0) {
    return {
      badgeLabel: 'No case configured',
      tone: 'warning',
      summary:
        'Effectively active, but cannot be purchased online until at least one active, online-enabled case and warehouse stock exist.',
    }
  }

  if (params.onlineUnitCount === 0) {
    return {
      badgeLabel: 'Offline Only',
      tone: 'warning',
      summary:
        'Effectively active, but no selling unit is currently active and enabled for the online storefront.',
    }
  }

  return {
    badgeLabel: 'Storefront Eligible',
    tone: 'success',
    summary:
      'An online case is configured. Customers can order complete cases from available, unexpired stock.',
  }
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

/** Classifies all Phase 6.4 backend/storage exceptions into safe user messages with zero raw SQL leakage. */
export function classifyAdminCatalogInventoryError(
  error: unknown
): ClassifiedAdminCatalogInventoryError {
  const errObj = isRecord(error) ? error : {}
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : ''
  const rawCode = typeof errObj.code === 'string' ? errObj.code.trim() : ''
  const status = typeof errObj.statusCode === 'number' ? errObj.statusCode : typeof errObj.status === 'number' ? errObj.status : null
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
    case 'GFH_WORKFLOW_ACCESS_DENIED':
      return {
        code: gfhCode,
        requiresAuthRecheck: true,
        userMessage: 'Administrator privileges are required for this operation.',
      }
    case 'GFH_INVALID_ADMIN_REQUEST':
      return {
        code: 'GFH_INVALID_ADMIN_REQUEST',
        shouldRefresh: true,
        userMessage: 'The request payload or parameters were rejected. Refresh and review your inputs.',
      }
    case 'GFH_INVALID_ADMIN_DATA':
      return {
        code: 'GFH_INVALID_ADMIN_DATA',
        userMessage: 'One or more entered fields failed server validation. Check field lengths and formats.',
      }
    case 'GFH_ADMIN_REQUEST_CONFLICT':
      return {
        code: 'GFH_ADMIN_REQUEST_CONFLICT',
        isConflictStop: true,
        shouldRefresh: true,
        userMessage:
          'This request ID was already submitted with different details. Stopped — reload the latest record before trying again.',
      }
    case 'GFH_ADMIN_VERSION_CHANGED':
      return {
        code: 'GFH_ADMIN_VERSION_CHANGED',
        isVersionConflict: true,
        shouldRefresh: true,
        userMessage:
          'This record was modified elsewhere while you were editing. The latest version has been loaded — review before saving again.',
      }
    case 'GFH_CATALOG_DUPLICATE':
      return {
        code: 'GFH_CATALOG_DUPLICATE',
        userMessage: 'A catalog record with that name or SKU already exists (case-insensitive check).',
      }
    case 'GFH_CATALOG_PARENT_NOT_FOUND':
      return {
        code: 'GFH_CATALOG_PARENT_NOT_FOUND',
        shouldRefresh: true,
        userMessage: 'The selected category, brand, product, or variant no longer exists.',
      }
    case 'GFH_CATALOG_IDENTITY_IMMUTABLE':
      return {
        code: 'GFH_CATALOG_IDENTITY_IMMUTABLE',
        shouldRefresh: true,
        userMessage:
          'This item’s locked identity fields (such as product brand, locked variant SKU/name/size, or selling unit packaging/pieces) cannot be modified after creation or activity.',
      }
    case 'GFH_CATALOG_NOT_FOUND':
      return {
        code: 'GFH_CATALOG_NOT_FOUND',
        isNotFound: true,
        userMessage: 'The requested catalog record was not found.',
      }
    case 'GFH_INVALID_WHOLESALE_UNIT':
      return {
        code: 'GFH_INVALID_WHOLESALE_UNIT',
        userMessage:
          'Cases must contain at least 2 pieces per unit.',
      }
    case 'GFH_INVALID_PRODUCT_IMAGE':
      return {
        code: 'GFH_INVALID_PRODUCT_IMAGE',
        userMessage: 'The product image path is invalid for the gfh-product-images bucket.',
      }
    case 'GFH_INVALID_ADMIN_FILTER':
      return {
        code: 'GFH_INVALID_ADMIN_FILTER',
        userMessage: 'One or more selected search or filter parameters are invalid.',
      }
    case 'GFH_BATCH_DUPLICATE':
      return {
        code: 'GFH_BATCH_DUPLICATE',
        userMessage: 'A batch with this batch number already exists for this variant.',
      }
    case 'GFH_BATCH_NOT_FOUND':
      return {
        code: 'GFH_BATCH_NOT_FOUND',
        isNotFound: true,
        shouldRefresh: true,
        userMessage: 'The requested inventory batch was not found.',
      }
    case 'GFH_INVALID_EXPIRATION_DATE':
      return {
        code: 'GFH_INVALID_EXPIRATION_DATE',
        userMessage: 'Opening stock requires a valid future expiration date (after today in Manila time).',
      }
    case 'GFH_INVALID_STOCK_DELTA':
      return {
        code: 'GFH_INVALID_STOCK_DELTA',
        shouldRefresh: true,
        userMessage:
          'That stock quantity adjustment is not allowed for the selected batch and action.',
      }
    case 'GFH_BATCH_NOT_EXPIRED':
      return {
        code: 'GFH_BATCH_NOT_EXPIRED',
        shouldRefresh: true,
        userMessage:
          'Expired-stock disposal can only be run on a batch whose expiration date has passed.',
      }
    case 'GFH_STOCK_RESERVED_OR_INSUFFICIENT':
      return {
        code: 'GFH_STOCK_RESERVED_OR_INSUFFICIENT',
        shouldRefresh: true,
        userMessage:
          'Cannot reduce stock into reserved order allocations or below zero physical pieces.',
      }
    case 'GFH_STOCK_LIMIT':
      return {
        code: 'GFH_STOCK_LIMIT',
        userMessage: 'The resulting stock quantity exceeds supported inventory bounds.',
      }
    case 'GFH_INVENTORY_INCONSISTENT':
      return {
        code: 'GFH_INVENTORY_INCONSISTENT',
        shouldRefresh: true,
        userMessage:
          'This batch is flagged for inventory reconciliation and cannot be adjusted normally until resolved.',
      }
    case 'GFH_SUPPLIER_DUPLICATE':
      return {
        code: 'GFH_SUPPLIER_DUPLICATE',
        userMessage: 'A supplier with that name already exists (case-insensitive check).',
      }
    case 'GFH_SUPPLIER_UNAVAILABLE':
      return {
        code: 'GFH_SUPPLIER_UNAVAILABLE',
        shouldRefresh: true,
        userMessage:
          'Selected supplier is archived or unavailable for new or newly ordered purchase orders.',
      }
    case 'GFH_INVALID_SUPPLIER_EMAIL':
      return {
        code: 'GFH_INVALID_SUPPLIER_EMAIL',
        userMessage: 'Enter a valid supplier email address (maximum 254 characters).',
      }
    case 'GFH_INVALID_SUPPLIER_PHONE':
      return {
        code: 'GFH_INVALID_SUPPLIER_PHONE',
        userMessage: 'Enter a valid phone number using digits and standard punctuation (maximum 50 characters).',
      }
    case 'GFH_INVALID_PURCHASE_DATE':
      return {
        code: 'GFH_INVALID_PURCHASE_DATE',
        userMessage:
          'Expected delivery date must be a valid YYYY-MM-DD calendar date on or after today in Manila time.',
      }
    case 'GFH_INVALID_PURCHASE_ITEMS':
      return {
        code: 'GFH_INVALID_PURCHASE_ITEMS',
        userMessage:
          'Purchase orders must contain 1 to 50 line items with positive whole quantities and valid positive unit costs.',
      }
    case 'GFH_DUPLICATE_PURCHASE_UNIT':
      return {
        code: 'GFH_DUPLICATE_PURCHASE_UNIT',
        userMessage: 'Duplicate wholesale selling units are not allowed in the same purchase order.',
      }
    case 'GFH_SUPPLIER_PRICE_MISSING':
      return {
        code: 'GFH_SUPPLIER_PRICE_MISSING',
        userMessage: 'A case has no price. Set it in the supplier price list before ordering.',
      }
    case 'GFH_SUPPLIER_PRICE_CHANGED':
      return {
        code: 'GFH_SUPPLIER_PRICE_CHANGED',
        userMessage: 'A supplier price changed. Reload prices and review the new amounts before saving.',
      }
    case 'GFH_SUPPLIER_PRODUCT_MISMATCH':
      return {
        code: 'GFH_SUPPLIER_PRODUCT_MISMATCH',
        shouldRefresh: true,
        userMessage: 'This supplier no longer carries one or more selected products. Refresh the purchase and check the supplier’s brands.',
      }
    case 'GFH_PURCHASE_UNIT_UNAVAILABLE':
      return {
        code: 'GFH_PURCHASE_UNIT_UNAVAILABLE',
        shouldRefresh: true,
        userMessage:
          'One or more selected wholesale units belong to an archived catalog item and cannot be ordered.',
      }
    case 'GFH_PURCHASE_AMOUNT_TOO_LARGE':
      return {
        code: 'GFH_PURCHASE_AMOUNT_TOO_LARGE',
        userMessage: 'Purchase order total exceeds the maximum supported value of ₱9,999,999,999.99.',
      }
    case 'GFH_PURCHASE_DUPLICATE':
      return {
        code: 'GFH_PURCHASE_DUPLICATE',
        shouldRefresh: true,
        userMessage: 'A duplicate purchase order or identifier conflict occurred.',
      }
    case 'GFH_PURCHASE_NOT_FOUND':
      return {
        code: 'GFH_PURCHASE_NOT_FOUND',
        isNotFound: true,
        userMessage: 'The requested purchase order was not found.',
      }
    case 'GFH_INVALID_PURCHASE_TRANSITION':
      return {
        code: 'GFH_INVALID_PURCHASE_TRANSITION',
        shouldRefresh: true,
        userMessage:
          'This purchase order status no longer permits that action. Latest details have been reloaded.',
      }
    case 'GFH_INVALID_RECEIPT_ITEMS':
      return {
        code: 'GFH_INVALID_RECEIPT_ITEMS',
        userMessage:
          'Goods receipt must contain 1 to 100 valid lots with positive quantities and valid batch numbers.',
      }
    case 'GFH_PURCHASE_LINE_NOT_FOUND':
      return {
        code: 'GFH_PURCHASE_LINE_NOT_FOUND',
        shouldRefresh: true,
        userMessage: 'One or more purchase order lines were not found.',
      }
    case 'GFH_DUPLICATE_RECEIPT_LOT':
      return {
        code: 'GFH_DUPLICATE_RECEIPT_LOT',
        userMessage:
          'Duplicate identical batch number and expiration date lots for the same PO line cannot appear in one receipt.',
      }
    case 'GFH_PURCHASE_OVER_RECEIPT':
      return {
        code: 'GFH_PURCHASE_OVER_RECEIPT',
        shouldRefresh: true,
        userMessage:
          'Received quantity exceeds remaining unreceived units on one or more purchase order lines.',
      }
    case 'GFH_PURCHASE_STOCK_INCREASE_FORBIDDEN':
      return {
        code: 'GFH_PURCHASE_STOCK_INCREASE_FORBIDDEN',
        shouldRefresh: true,
        userMessage:
          'Positive manual stock increases are blocked on purchase-linked batches to preserve costed inventory integrity.',
      }
    case 'GFH_BATCH_IDENTITY_IMMUTABLE':
      return {
        code: 'GFH_BATCH_IDENTITY_IMMUTABLE',
        shouldRefresh: true,
        userMessage: 'Batch identity, expiration date, and linked receipt cost fields are immutable.',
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
    lower.includes('row-level security') ||
    lower.includes('unauthorized') ||
    lower.includes('permission denied') ||
    status === 403
  ) {
    return {
      code: 'STORAGE_UPLOAD_DENIED',
      userMessage: 'Permission denied by storage or backend policy.',
    }
  }

  if (
    lower.includes('could not find the function') ||
    rawCode === 'PGRST202' ||
    rawCode === '42883'
  ) {
    return {
      code: 'RPC_UNAVAILABLE',
      userMessage: 'Required backend catalog/inventory RPC is unavailable.',
    }
  }

  return {
    code: 'NETWORK_UNCERTAIN',
    isUncertain: true,
    userMessage:
      'We could not confirm whether your request reached the server. Refresh to check current state before retrying.',
  }
}
