import { visibleVariantName } from './variantPresentation.ts'
import images from 'virtual:gfh-variant-images'
import type { CatalogProduct, CatalogVariant } from '../services/catalogService'

export const previewNotice = 'Academic preview: Simulated case prices. Ordering unavailable.'
export const previewStockLabel = 'Stock not yet confirmed'

export function catalogTitle(product: CatalogProduct, variant: CatalogVariant) {
  const suffix = visibleVariantName(variant.variantName, product.name)
  return [product.brandName, product.name, suffix].filter(Boolean).join(' ').trim()
}

export function localVariantPhoto(product: CatalogProduct, variant: CatalogVariant) {
  const image = images.get(variant.sku)
  if (!image) return undefined
  const [brand, name, size] = image.identity
  return product.brandName === brand && product.name === name && variant.sizeLabel === size
    ? image.url : undefined
}
