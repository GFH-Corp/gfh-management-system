import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isRecord } from '../utils/storage'
import {
  resolveProductImagePublicUrl,
  resolveVariantOrProductImageUrl,
} from '../utils/productImageModel.ts'
import { resolveStoragePublicUrl } from './productImageService.ts'

export const academicPreview = import.meta.env.DEV && import.meta.env.MODE === 'academic'

export const ALLOWED_WHOLESALE_UNITS = ['case'] as const
export type WholesaleUnitType = (typeof ALLOWED_WHOLESALE_UNITS)[number]

export type CatalogCategory = {
  id: string
  name: string
  sortOrder: number
}

export type CatalogBrand = {
  id: string
  name: string
}

export type CatalogSellingUnit = {
  id: string
  variantId: string
  unitName: string
  piecesPerUnit: number
  price: number
}

export type CatalogVariant = {
  id: string
  productId: string
  sku: string
  variantName: string
  sizeLabel: string
  imagePath: string | null
  sellingUnits: CatalogSellingUnit[]
}

export type CatalogProduct = {
  id: string
  categoryId: string
  categoryName: string
  brandId: string
  brandName: string
  name: string
  description: string
  imagePath: string | null
  variants: CatalogVariant[]
}

export type CatalogSnapshot = {
  categories: CatalogCategory[]
  brands: CatalogBrand[]
  products: CatalogProduct[]
}

export type StockStatusKind =
  | 'in_stock'
  | 'low_stock'
  | 'out_of_stock'
  | 'unavailable'

export type WholesaleAvailability = {
  kind: StockStatusKind
  label: string
  availablePieces: number | null
  availableUnits: number
}

export const LOW_STOCK_UNIT_THRESHOLD = 5

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim())
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableText(value: unknown): string | null {
  const trimmed = text(value)
  return trimmed.length > 0 ? trimmed : null
}

function isAllowedWholesaleUnit(unitName: string): boolean {
  const normalized = unitName.trim().toLowerCase()
  return (ALLOWED_WHOLESALE_UNITS as readonly string[]).includes(normalized)
}

export function resolveCatalogImageUrl(
  imagePath: string | null | undefined
): string | null {
  return resolveProductImagePublicUrl(imagePath, resolveStoragePublicUrl)
}

export function resolveVariantImageUrl(
  variantImagePath: string | null | undefined,
  productImagePath: string | null | undefined
): string | null {
  return resolveVariantOrProductImageUrl(
    variantImagePath,
    productImagePath,
    resolveStoragePublicUrl
  )
}

export function formatPhpPrice(price: number): string {
  return price.toLocaleString('en-PH', {
    style: 'currency',
    currency: 'PHP',
  })
}

export function formatWholesalePackaging(
  variant: Pick<CatalogVariant, 'sizeLabel'>,
  unit: Pick<CatalogSellingUnit, 'unitName' | 'piecesPerUnit'>
): string {
  const unitLabel = unit.unitName.trim().toLowerCase()
  if (variant.sizeLabel) {
    return `${variant.sizeLabel} · ${unit.piecesPerUnit} pcs per ${unitLabel}`
  }
  return `${unit.piecesPerUnit} pcs per ${unitLabel}`
}

function mapSellingUnit(row: unknown): CatalogSellingUnit | null {
  if (!isRecord(row)) return null
  const id = text(row.id)
  const variantId = text(row.variant_id)
  const unitName = text(row.unit_name)
  const piecesPerUnit = Number(row.pieces_per_unit)
  const price = Number(row.price)

  if (
    !isUuid(id) ||
    !isUuid(variantId) ||
    !unitName ||
    !isAllowedWholesaleUnit(unitName) ||
    !Number.isInteger(piecesPerUnit) ||
    piecesPerUnit < 2 ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return null
  }

  return {
    id,
    variantId,
    unitName,
    piecesPerUnit,
    price,
  }
}

function mapVariant(
  row: unknown,
  unitsByVariant: Map<string, CatalogSellingUnit[]>
): CatalogVariant | null {
  if (!isRecord(row)) return null
  const id = text(row.id)
  const productId = text(row.product_id)
  const sku = text(row.sku)
  const variantName = text(row.variant_name)
  const sizeLabel = text(row.size_label)

  if (!isUuid(id) || !isUuid(productId)) return null

  const sellingUnits = unitsByVariant.get(id) ?? []

  return {
    id,
    productId,
    sku,
    variantName,
    sizeLabel,
    imagePath: nullableText(row.image_path),
    sellingUnits,
  }
}

export async function fetchCatalog(): Promise<CatalogSnapshot> {
  if (academicPreview) {
    const previews = import.meta.glob<CatalogSnapshot>(
      '../../datasets/phase10-3/catalog-preview.json', { import: 'default' }
    )
    const loadPreview = previews['../../datasets/phase10-3/catalog-preview.json']
    if (!loadPreview) throw new Error('Start the local catalog with npm run dev:academic.')
    return loadPreview()
  }
  if (!supabase) {
    throw new Error(
      supabaseConfigError || 'Supabase client is not configured.'
    )
  }

  const [
    categoriesResult,
    brandsResult,
    productsResult,
    variantsResult,
    unitsResult,
  ] = await Promise.all([
    supabase
      .from('categories')
      .select('id, name, sort_order, is_active')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('brands')
      .select('id, name, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('products')
      .select('id, category_id, brand_id, name, description, image_path, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('product_variants')
      .select('id, product_id, sku, variant_name, size_label, image_path, is_active')
      .eq('is_active', true)
      .order('variant_name', { ascending: true }),
    supabase
      .from('selling_units')
      .select(
        'id, variant_id, unit_name, pieces_per_unit, price, is_online_enabled, is_active'
      )
      .eq('is_active', true)
      .eq('unit_name', 'case')
      .eq('is_online_enabled', true)
      .order('pieces_per_unit', { ascending: true }),
  ])

  const firstError =
    categoriesResult.error ||
    brandsResult.error ||
    productsResult.error ||
    variantsResult.error ||
    unitsResult.error

  if (firstError) {
    throw new Error(firstError.message || 'Failed to load product catalog.')
  }

  const categories: CatalogCategory[] = []
  const categoryMap = new Map<string, CatalogCategory>()
  for (const row of categoriesResult.data ?? []) {
    if (!isRecord(row)) continue
    const id = text(row.id)
    const name = text(row.name)
    if (!isUuid(id) || !name) continue
    const sortOrder = Number.isFinite(Number(row.sort_order))
      ? Number(row.sort_order)
      : 0
    const category = { id, name, sortOrder }
    categories.push(category)
    categoryMap.set(id, category)
  }

  const brands: CatalogBrand[] = []
  const brandMap = new Map<string, CatalogBrand>()
  for (const row of brandsResult.data ?? []) {
    if (!isRecord(row)) continue
    const id = text(row.id)
    const name = text(row.name)
    if (!isUuid(id) || !name) continue
    const brand = { id, name }
    brands.push(brand)
    brandMap.set(id, brand)
  }

  const unitsByVariant = new Map<string, CatalogSellingUnit[]>()
  for (const row of unitsResult.data ?? []) {
    const unit = mapSellingUnit(row)
    if (!unit) continue
    const list = unitsByVariant.get(unit.variantId) ?? []
    list.push(unit)
    unitsByVariant.set(unit.variantId, list)
  }

  const variantsByProduct = new Map<string, CatalogVariant[]>()
  for (const row of variantsResult.data ?? []) {
    const variant = mapVariant(row, unitsByVariant)
    if (!variant) continue
    const list = variantsByProduct.get(variant.productId) ?? []
    list.push(variant)
    variantsByProduct.set(variant.productId, list)
  }

  const products: CatalogProduct[] = []
  for (const row of productsResult.data ?? []) {
    if (!isRecord(row)) continue
    const id = text(row.id)
    const categoryId = text(row.category_id)
    const brandId = text(row.brand_id)
    const name = text(row.name)

    if (!isUuid(id) || !name) continue
    const category = categoryMap.get(categoryId)
    const brand = brandMap.get(brandId)
    if (!category || !brand) continue

    const variants = variantsByProduct.get(id) ?? []
    if (variants.length === 0) continue

    products.push({
      id,
      categoryId,
      categoryName: category.name,
      brandId,
      brandName: brand.name,
      name,
      description: text(row.description),
      imagePath: nullableText(row.image_path),
      variants,
    })
  }

  return { categories, brands, products }
}

export async function fetchProductById(
  productId: string
): Promise<CatalogProduct | null> {
  if (!isUuid(productId)) return null
  if (academicPreview) return (await fetchCatalog()).products.find(p => p.id === productId) ?? null

  if (!supabase) {
    throw new Error(
      supabaseConfigError || 'Supabase client is not configured.'
    )
  }

  const { data: productRow, error: productError } = await supabase
    .from('products')
    .select('id, category_id, brand_id, name, description, image_path, is_active')
    .eq('id', productId)
    .eq('is_active', true)
    .maybeSingle()

  if (productError) {
    throw new Error(productError.message || 'Failed to load product details.')
  }

  if (!productRow || !isRecord(productRow)) return null

  const id = text(productRow.id)
  const categoryId = text(productRow.category_id)
  const brandId = text(productRow.brand_id)
  const name = text(productRow.name)
  if (!isUuid(id) || !name) return null

  const [categoryResult, brandResult, variantsResult] = await Promise.all([
    supabase
      .from('categories')
      .select('id, name, is_active')
      .eq('id', categoryId)
      .eq('is_active', true)
      .maybeSingle(),
    supabase
      .from('brands')
      .select('id, name, is_active')
      .eq('id', brandId)
      .eq('is_active', true)
      .maybeSingle(),
    supabase
      .from('product_variants')
      .select('id, product_id, sku, variant_name, size_label, image_path, is_active')
      .eq('product_id', id)
      .eq('is_active', true)
      .order('variant_name', { ascending: true }),
  ])

  const detailError =
    categoryResult.error || brandResult.error || variantsResult.error
  if (detailError) {
    throw new Error(detailError.message || 'Failed to load product details.')
  }

  if (
    !categoryResult.data ||
    !brandResult.data ||
    !isRecord(categoryResult.data) ||
    !isRecord(brandResult.data)
  ) {
    return null
  }

  const categoryName = text(categoryResult.data.name)
  const brandName = text(brandResult.data.name)
  if (!categoryName || !brandName) return null

  const rawVariants = variantsResult.data ?? []
  const variantIds = rawVariants
    .map((v) => (isRecord(v) ? text(v.id) : ''))
    .filter((vid) => isUuid(vid))

  if (variantIds.length === 0) return null

  const { data: unitsData, error: unitsError } = await supabase
    .from('selling_units')
    .select(
      'id, variant_id, unit_name, pieces_per_unit, price, is_online_enabled, is_active'
    )
    .in('variant_id', variantIds)
    .eq('is_active', true)
    .eq('unit_name', 'case')
    .eq('is_online_enabled', true)
    .order('pieces_per_unit', { ascending: true })

  if (unitsError) {
    throw new Error(unitsError.message || 'Failed to load selling units.')
  }

  const unitsByVariant = new Map<string, CatalogSellingUnit[]>()
  for (const row of unitsData ?? []) {
    const unit = mapSellingUnit(row)
    if (!unit) continue
    const list = unitsByVariant.get(unit.variantId) ?? []
    list.push(unit)
    unitsByVariant.set(unit.variantId, list)
  }

  const variants: CatalogVariant[] = []
  for (const row of rawVariants) {
    const variant = mapVariant(row, unitsByVariant)
    if (variant) variants.push(variant)
  }

  if (variants.length === 0) return null

  return {
    id,
    categoryId,
    categoryName,
    brandId,
    brandName,
    name,
    description: text(productRow.description),
    imagePath: nullableText(productRow.image_path),
    variants,
  }
}

export async function fetchCatalogAvailability(): Promise<Map<string, number>> {
  if (academicPreview) return new Map()
  if (!supabase) {
    throw new Error(
      supabaseConfigError || 'Supabase client is not configured.'
    )
  }

  const { data, error } = await supabase.rpc('get_catalog_availability')
  if (error) {
    throw new Error(error.message || 'Failed to load inventory availability.')
  }

  const availability = new Map<string, number>()
  for (const row of Array.isArray(data) ? data : []) {
    if (!isRecord(row)) continue
    const variantId = text(row.variant_id)
    const pieces = Number(row.available_pieces)
    if (!isUuid(variantId) || !Number.isFinite(pieces) || pieces < 0) continue
    availability.set(variantId, Math.floor(pieces))
  }

  return availability
}

export function getWholesaleAvailability(
  availablePieces: number | null | undefined,
  piecesPerUnit: number | undefined
): WholesaleAvailability {
  if (piecesPerUnit === undefined || !Number.isSafeInteger(piecesPerUnit) || piecesPerUnit < 2) {
    return { kind: 'unavailable', label: 'Case unavailable', availablePieces: null, availableUnits: 0 }
  }
  if (
    availablePieces === null ||
    availablePieces === undefined ||
    !Number.isFinite(availablePieces)
  ) {
    return {
      kind: 'unavailable',
      label: 'Stock unavailable',
      availablePieces: null,
      availableUnits: 0,
    }
  }

  const safePieces = Math.max(0, Math.floor(availablePieces))
  const availableUnits =
    piecesPerUnit > 0 ? Math.floor(safePieces / piecesPerUnit) : 0

  if (availableUnits <= 0) {
    return {
      kind: 'out_of_stock',
      label: 'Out of Stock',
      availablePieces: safePieces,
      availableUnits: 0,
    }
  }

  if (availableUnits <= LOW_STOCK_UNIT_THRESHOLD) {
    return {
      kind: 'low_stock',
      label: 'Low Stock',
      availablePieces: safePieces,
      availableUnits,
    }
  }

  return {
    kind: 'in_stock',
    label: 'In Stock',
    availablePieces: safePieces,
    availableUnits,
  }
}

export function buildVariantPiecesMap(
  variant: Pick<CatalogVariant, 'sellingUnits'>
): Record<string, number> {
  const map: Record<string, number> = {}
  for (const unit of variant.sellingUnits) {
    map[unit.id] = unit.piecesPerUnit
  }
  return map
}
