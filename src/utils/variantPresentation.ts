/** Display-only labels. Keep persisted variant identity unchanged. */
export function visibleVariantName(
  variantName: string | null | undefined,
  productName?: string | null
): string {
  const name = variantName?.trim() ?? ''
  const normalized = name.toLowerCase()
  if (normalized === 'standard' || normalized === productName?.trim().toLowerCase()) {
    return ''
  }
  return name
}

export function variantDisplayLabel(
  variantName: string | null | undefined,
  sizeLabel: string | null | undefined,
  productName?: string | null
): string {
  return [visibleVariantName(variantName, productName), sizeLabel?.trim()]
    .filter(Boolean)
    .join(' · ')
}

export function productDisplayLabel(
  productName: string,
  variantName: string | null | undefined,
  sizeLabel: string | null | undefined
): string {
  const detail = variantDisplayLabel(variantName, sizeLabel)
  return detail ? `${productName} — ${detail}` : productName
}
