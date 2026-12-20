import { validateProductForm, validateVariantForm, validateSellingUnitForm } from './adminCatalogModel.ts'

export type NewVariant = {
  id: string
  name: string
  size: string
  pieces: string
  price: string
  photo: File | null
}

export function newVariant(): NewVariant {
  return { id: crypto.randomUUID(), name: 'Standard', size: '', pieces: '', price: '', photo: null }
}

export function previewSku(id: string) {
  return 'GFH-' + id.replaceAll('-', '').slice(0, 12).toUpperCase()
}

export function buildProductRequest(productId: string,
  product: {name: string; categoryId: string; brandId: string; description: string},
  rows: NewVariant[], publish: boolean, online: boolean
) {
  const validated = validateProductForm({ ...product, imagePath: null, isActive: publish })
  if (!validated.ok) throw new Error(validated.message)
  const variants = []
  const seen = new Set<string>()
  for (const [index, row] of rows.entries()) {
    if (!publish && rows.length === 1 && (!row.name.trim() || row.name === 'Standard') &&
      !row.size.trim() && !row.pieces && !row.price && !row.photo) continue
    const prefix = 'Variant ' + (index + 1) + ' · '
    const variant = validateVariantForm({ productId, sku: previewSku(row.id),
      variantName: row.name, sizeLabel: row.size, imagePath: null, isActive: true })
    if (!variant.ok) throw new Error(prefix + variant.message)
    const key = JSON.stringify([variant.data.variant_name, variant.data.size_label]).toLowerCase()
    if (seen.has(key)) throw new Error(prefix + 'Choose a different variant name or size.')
    seen.add(key)
    const unit = validateSellingUnitForm({variantId: row.id, unitName: 'case', isActive: true,
      isOnlineEnabled: online, piecesPerUnitRaw: row.pieces, priceRaw: row.price.trim()})
    if (!unit.ok) throw new Error(prefix + unit.message)
    variants.push({ id: row.id, variant_name: variant.data.variant_name, size_label: variant.data.size_label,
      image_path: variant.data.image_path, pieces_per_unit: unit.data.pieces_per_unit, price: unit.data.price })
  }
  if (publish && !variants.length) throw new Error('Add a variant with case details to publish.')
  return { p_product_id: productId, p_request_id: crypto.randomUUID(), p_product: validated.data,
    p_variants: variants, p_online: online }
}
