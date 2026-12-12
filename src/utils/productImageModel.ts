import { isValidCustomerUuid } from './cartStorage.ts'

export const PRODUCT_IMAGE_BUCKET = 'gfh-product-images'
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_PROCESSED_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024
export const NORMALIZED_IMAGE_SIZE = 800
export const NORMALIZED_IMAGE_BACKGROUND = '#FFFFFF'
export const NORMALIZED_IMAGE_PADDING_RATIO = 0.05
export const MAX_DECODED_IMAGE_DIMENSION = 10000
export const MAX_DECODED_IMAGE_PIXELS = 40_000_000
export const MAX_TRIM_PERCENT_PER_EDGE = 45
export const MIN_TRIMMED_DIMENSION_PX = 16

export type ProductImageTrim = {
  top: number
  right: number
  bottom: number
  left: number
}

export const DEFAULT_PRODUCT_IMAGE_TRIM: ProductImageTrim = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
}

export type TrimValidationResult =
  | { ok: true; trim: ProductImageTrim }
  | { ok: false; message: string }

export type DecodedDimensionValidationResult =
  | { ok: true; width: number; height: number }
  | { ok: false; message: string }

export type NormalizedImageLayout = {
  canvasSize: number
  backgroundColor: string
  paddingPx: number
  sourceWidth: number
  sourceHeight: number
  crop: {
    sx: number
    sy: number
    sw: number
    sh: number
  }
  draw: {
    dx: number
    dy: number
    dw: number
    dh: number
  }
  scale: number
  wasUpscaled: boolean
}

export type NormalizedImageLayoutResult =
  | { ok: true; layout: NormalizedImageLayout }
  | { ok: false; message: string }

export type ProcessedImageSizeValidation =
  | { ok: true; sizeBytes: number }
  | { ok: false; message: string }

export type Canvas2DDrawSurface = {
  fillStyle: string | CanvasGradient | CanvasPattern
  imageSmoothingEnabled: boolean
  imageSmoothingQuality?: ImageSmoothingQuality
  fillRect: (x: number, y: number, w: number, h: number) => void
  drawImage: (
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ) => void
}

/**
 * Draws a decoded image onto a normalized white canvas using precomputed layout geometry.
 * Always paints solid white (#FFFFFF) across the entire 800×800 surface BEFORE drawing
 * so transparent PNG/WebP areas never turn black on JPEG fallback.
 */
export function drawNormalizedImageToContext(
  ctx: Canvas2DDrawSurface,
  image: CanvasImageSource,
  layout: NormalizedImageLayout
): void {
  ctx.fillStyle = layout.backgroundColor
  ctx.fillRect(0, 0, layout.canvasSize, layout.canvasSize)
  ctx.imageSmoothingEnabled = true
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high'
  }
  ctx.drawImage(
    image,
    layout.crop.sx,
    layout.crop.sy,
    layout.crop.sw,
    layout.crop.sh,
    layout.draw.dx,
    layout.draw.dy,
    layout.draw.dw,
    layout.draw.dh
  )
}

export const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = [
  'image/webp',
  'image/jpeg',
  'image/png',
] as const

export const ALLOWED_PRODUCT_IMAGE_EXTENSIONS = [
  'webp',
  'jpeg',
  'jpg',
  'png',
] as const

export type ProductImageScope = 'products' | 'variants'
export type ProductImageExtension =
  (typeof ALLOWED_PRODUCT_IMAGE_EXTENSIONS)[number]

const OBJECT_PATH_REGEX =
  /^(products|variants)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpeg|jpg|png)$/i

const SAFE_LEGACY_RASTER_DATA_URI_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Validates relative object paths belonging strictly to the gfh-product-images structure. */
export function isValidProductImagePath(path: unknown): path is string {
  const cleaned = str(path)
  if (!cleaned || cleaned.includes('..') || cleaned.includes('?') || cleaned.includes('#')) {
    return false
  }
  if (cleaned.startsWith('/') || /^https?:/i.test(cleaned) || /^data:/i.test(cleaned)) {
    return false
  }
  return OBJECT_PATH_REGEX.test(cleaned)
}

/**
 * Validates that a Storage object path is valid AND belongs strictly to the
 * expected scope (`products` or `variants`) and entity UUID folder.
 */
export function isValidProductImagePathForEntity(
  path: unknown,
  scope: ProductImageScope,
  entityId: string
): path is string {
  if (!isValidProductImagePath(path)) {
    return false
  }
  const normalizedEntityId = str(entityId).toLowerCase()
  if (!isValidCustomerUuid(normalizedEntityId)) {
    return false
  }
  return path.toLowerCase().startsWith(`${scope}/${normalizedEntityId}/`)
}

/** Generates a collision-free object path for a reserved product or variant UUID. */
export function buildProductImageObjectPath(
  scope: ProductImageScope,
  entityId: string,
  ext: ProductImageExtension = 'webp',
  imageId?: string
): string {
  const normalizedEntityId = str(entityId).toLowerCase()
  if (!isValidCustomerUuid(normalizedEntityId)) {
    throw new Error('A valid entity UUID is required before generating a product image path.')
  }

  const normalizedImageId = str(
    imageId ?? globalThis.crypto.randomUUID()
  ).toLowerCase()
  if (!isValidCustomerUuid(normalizedImageId)) {
    throw new Error('Image UUID must be valid.')
  }

  const normalizedExt = ext.toLowerCase() as ProductImageExtension
  if (!ALLOWED_PRODUCT_IMAGE_EXTENSIONS.includes(normalizedExt)) {
    throw new Error('Unsupported product image file extension.')
  }

  return `${scope}/${normalizedEntityId}/${normalizedImageId}.${normalizedExt}`
}

/** Maps a validated raster image MIME type to its canonical Storage object extension. */
export function extensionFromImageMime(mime: string): ProductImageExtension | null {
  switch (str(mime).toLowerCase()) {
    case 'image/webp':
      return 'webp'
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpeg'
    case 'image/png':
      return 'png'
    default:
      return null
  }
}

export type ImageFileMetaValidation =
  | { ok: true; mimeType: string; extension: ProductImageExtension }
  | { ok: false; message: string }

/** Validates client-selected file metadata before image decoding and browser re-encoding. */
export function validateProductImageFileMeta(file: {
  name?: string
  type?: string
  size?: number
}): ImageFileMetaValidation {
  const fileName = str(file.name).toLowerCase()
  const mimeType = str(file.type).toLowerCase()
  const size = typeof file.size === 'number' ? file.size : 0

  if (
    fileName.endsWith('.svg') ||
    fileName.endsWith('.html') ||
    fileName.endsWith('.htm') ||
    fileName.endsWith('.xml') ||
    mimeType.includes('svg') ||
    mimeType.includes('html') ||
    mimeType.includes('xml')
  ) {
    return {
      ok: false,
      message: 'SVG, HTML, and document files are not permitted. Upload a WebP, JPEG, or PNG photo.',
    }
  }

  if (size <= 0) {
    return {
      ok: false,
      message: 'Selected image file is empty. Choose a valid WebP, JPEG, or PNG image.',
    }
  }

  if (size > MAX_PRODUCT_IMAGE_BYTES) {
    return {
      ok: false,
      message: 'Image file exceeds the 5 MiB limit. Choose a smaller image.',
    }
  }

  const mimeExt = extensionFromImageMime(mimeType)
  if (mimeExt) {
    return { ok: true, mimeType, extension: mimeExt }
  }

  // Fallback for browsers leaving File.type blank on valid raster files; decoder still verifies actual raster pixels
  if (!mimeType) {
    if (fileName.endsWith('.webp')) {
      return { ok: true, mimeType: 'image/webp', extension: 'webp' }
    }
    if (fileName.endsWith('.jpg') || fileName.endsWith('.jpeg')) {
      return { ok: true, mimeType: 'image/jpeg', extension: 'jpeg' }
    }
    if (fileName.endsWith('.png')) {
      return { ok: true, mimeType: 'image/png', extension: 'png' }
    }
  }

  return {
    ok: false,
    message: 'Only WebP, JPEG, and PNG product photos are supported.',
  }
}

/**
 * Resolves a stored product/variant image reference into a safe displayable URL.
 * Relative Storage object paths are resolved through Supabase Storage getPublicUrl.
 */
export function resolveProductImagePublicUrl(
  imagePath: string | null | undefined,
  publicUrlResolver?: (relativePath: string) => string | null
): string | null {
  const cleaned = str(imagePath)
  if (!cleaned) return null

  if (/^data:image\/svg\+xml/i.test(cleaned)) {
    return null
  }

  if (isValidProductImagePath(cleaned)) {
    return publicUrlResolver ? publicUrlResolver(cleaned) : null
  }

  const rawUrl: string = cleaned
  if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('/')) {
    return rawUrl
  }

  if (SAFE_LEGACY_RASTER_DATA_URI_REGEX.test(rawUrl)) {
    return rawUrl
  }

  return null
}

/** Validates optional administrator edge-trim percentages (0..45 per edge, >= 10% remaining). */
export function validateProductImageTrim(
  trim: Partial<ProductImageTrim> | null | undefined
): TrimValidationResult {
  const normalized: ProductImageTrim = {
    top: trim?.top ?? 0,
    right: trim?.right ?? 0,
    bottom: trim?.bottom ?? 0,
    left: trim?.left ?? 0,
  }

  for (const [edge, value] of Object.entries(normalized)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return {
        ok: false,
        message: `Invalid ${edge} edge trim value. Enter a number between 0 and ${MAX_TRIM_PERCENT_PER_EDGE}.`,
      }
    }
    if (value < 0 || value > MAX_TRIM_PERCENT_PER_EDGE) {
      return {
        ok: false,
        message: `${edge[0].toUpperCase()}${edge.slice(1)} edge trim must be between 0% and ${MAX_TRIM_PERCENT_PER_EDGE}%.`,
      }
    }
  }

  if (normalized.top + normalized.bottom > 90) {
    return {
      ok: false,
      message:
        'Combined top and bottom trim cannot exceed 90% of the image height.',
    }
  }

  if (normalized.left + normalized.right > 90) {
    return {
      ok: false,
      message:
        'Combined left and right trim cannot exceed 90% of the image width.',
    }
  }

  return { ok: true, trim: normalized }
}

/** Validates decoded raster image dimensions against safety and browser memory limits. */
export function validateDecodedImageDimensions(
  width: number,
  height: number
): DecodedDimensionValidationResult {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return {
      ok: false,
      message: 'The selected image has invalid dimensions.',
    }
  }

  const intWidth = Math.floor(width)
  const intHeight = Math.floor(height)

  if (
    intWidth > MAX_DECODED_IMAGE_DIMENSION ||
    intHeight > MAX_DECODED_IMAGE_DIMENSION
  ) {
    return {
      ok: false,
      message: `Image dimensions (${intWidth}×${intHeight}px) exceed the ${MAX_DECODED_IMAGE_DIMENSION}px safety limit.`,
    }
  }

  if (intWidth * intHeight > MAX_DECODED_IMAGE_PIXELS) {
    return {
      ok: false,
      message:
        'Image resolution exceeds the maximum safe pixel limit (40 MP). Resize the image before uploading.',
    }
  }

  return { ok: true, width: intWidth, height: intHeight }
}

/**
 * Computes deterministic 800×800 white-canvas draw geometry for a source image.
 * Preserves aspect ratio, applies optional edge trim, avoids upscaling small images,
 * and centers the product with uniform white padding.
 */
export function computeNormalizedImageLayout(
  sourceWidth: number,
  sourceHeight: number,
  trim: Partial<ProductImageTrim> = DEFAULT_PRODUCT_IMAGE_TRIM,
  options?: {
    canvasSize?: number
    paddingRatio?: number
  }
): NormalizedImageLayoutResult {
  const dimCheck = validateDecodedImageDimensions(sourceWidth, sourceHeight)
  if (!dimCheck.ok) {
    return dimCheck
  }

  const trimCheck = validateProductImageTrim(trim)
  if (!trimCheck.ok) {
    return trimCheck
  }

  const canvasSize = options?.canvasSize ?? NORMALIZED_IMAGE_SIZE
  const paddingRatio = options?.paddingRatio ?? NORMALIZED_IMAGE_PADDING_RATIO
  const paddingPx = Math.round(canvasSize * paddingRatio)
  const innerBox = canvasSize - paddingPx * 2

  if (canvasSize <= 0 || innerBox <= 0) {
    return {
      ok: false,
      message: 'Invalid normalized canvas configuration.',
    }
  }

  const t = trimCheck.trim
  const sx = Math.round((t.left / 100) * dimCheck.width)
  const sy = Math.round((t.top / 100) * dimCheck.height)
  const ex = Math.round(((100 - t.right) / 100) * dimCheck.width)
  const ey = Math.round(((100 - t.bottom) / 100) * dimCheck.height)
  const sw = ex - sx
  const sh = ey - sy

  if (sw < MIN_TRIMMED_DIMENSION_PX || sh < MIN_TRIMMED_DIMENSION_PX) {
    return {
      ok: false,
      message: `Remaining image area (${Math.max(0, sw)}×${Math.max(0, sh)}px) is too small after edge trim. Reduce the trim values.`,
    }
  }

  // Avoid upscaling small/low-resolution images while scaling larger images proportionally into innerBox
  const scale = Math.min(1, innerBox / sw, innerBox / sh)
  const dw = Math.max(1, Math.round(sw * scale))
  const dh = Math.max(1, Math.round(sh * scale))
  const dx = Math.round((canvasSize - dw) / 2)
  const dy = Math.round((canvasSize - dh) / 2)

  return {
    ok: true,
    layout: {
      canvasSize,
      backgroundColor: NORMALIZED_IMAGE_BACKGROUND,
      paddingPx,
      sourceWidth: dimCheck.width,
      sourceHeight: dimCheck.height,
      crop: { sx, sy, sw, sh },
      draw: { dx, dy, dw, dh },
      scale,
      wasUpscaled: scale > 1,
    },
  }
}

/** Validates processed normalized output size against the 2 MiB catalog target ceiling. */
export function validateProcessedProductImageSize(
  sizeBytes: number
): ProcessedImageSizeValidation {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      ok: false,
      message: 'Processed product image is empty and cannot be uploaded.',
    }
  }
  if (sizeBytes > MAX_PROCESSED_PRODUCT_IMAGE_BYTES) {
    return {
      ok: false,
      message:
        'Normalized product image exceeds the 2 MiB output limit. Choose a simpler or lower-noise source photo.',
    }
  }
  return { ok: true, sizeBytes }
}

/** Resolves the variant image URL with clean fallback to the parent product image. */
export function resolveVariantOrProductImageUrl(
  variantImagePath: string | null | undefined,
  productImagePath: string | null | undefined,
  publicUrlResolver?: (relativePath: string) => string | null
): string | null {
  const variantUrl = resolveProductImagePublicUrl(
    variantImagePath,
    publicUrlResolver
  )
  if (variantUrl) return variantUrl
  return resolveProductImagePublicUrl(productImagePath, publicUrlResolver)
}

/**
 * Builds the ordered, deduplicated fallback sequence of display URLs:
 * 1. Selected variant image (when available)
 * 2. Parent product image (when available and distinct)
 * Returns [] when neither resolves so callers display the standard placeholder.
 */
export function buildProductImageCandidateUrls(
  variantImagePath: string | null | undefined,
  productImagePath: string | null | undefined,
  publicUrlResolver?: (relativePath: string) => string | null
): string[] {
  const urls: string[] = []
  const variantUrl = resolveProductImagePublicUrl(
    variantImagePath,
    publicUrlResolver
  )
  if (variantUrl) {
    urls.push(variantUrl)
  }
  const productUrl = resolveProductImagePublicUrl(
    productImagePath,
    publicUrlResolver
  )
  if (productUrl && !urls.includes(productUrl)) {
    urls.push(productUrl)
  }
  return urls
}

export type ProductImageFallbackState = {
  candidateKey: string
  index: number
}

/**
 * Resolves the active display URL from ordered candidates, automatically resetting
 * error index to 0 whenever the candidate sequence changes (e.g., variant switch).
 */
export function resolveActiveImageCandidate(
  candidates: readonly string[],
  state: ProductImageFallbackState
): { activeUrl: string | null; activeIndex: number; candidateKey: string } {
  const candidateKey = candidates.join('|')
  const activeIndex = state.candidateKey === candidateKey ? state.index : 0
  const activeUrl =
    activeIndex >= 0 && activeIndex < candidates.length
      ? candidates[activeIndex]
      : null
  return { activeUrl, activeIndex, candidateKey }
}

/**
 * Advances fallback index safely on image load error without ever looping past
 * the candidate list into repeated retries.
 */
export function advanceImageFallbackOnError(
  candidates: readonly string[],
  state: ProductImageFallbackState
): ProductImageFallbackState {
  const { activeIndex, candidateKey } = resolveActiveImageCandidate(
    candidates,
    state
  )
  return {
    candidateKey,
    index: Math.min(candidates.length, activeIndex + 1),
  }
}
