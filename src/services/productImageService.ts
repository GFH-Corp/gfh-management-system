import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyAdminCatalogInventoryError,
  type ClassifiedAdminCatalogInventoryError,
} from '../utils/adminCatalogModel.ts'
import {
  DEFAULT_PRODUCT_IMAGE_TRIM,
  MAX_PROCESSED_PRODUCT_IMAGE_BYTES,
  NORMALIZED_IMAGE_SIZE,
  PRODUCT_IMAGE_BUCKET,
  buildProductImageObjectPath,
  computeNormalizedImageLayout,
  drawNormalizedImageToContext,
  extensionFromImageMime,
  isValidProductImagePath,
  validateProcessedProductImageSize,
  validateProductImageFileMeta,
  validateProductImageTrim,
  type Canvas2DDrawSurface,
  type ProductImageScope,
  type ProductImageTrim,
} from '../utils/productImageModel.ts'
import {
  filterRecoverableStorageObjects,
  type RecoverableProductImageObject,
} from '../utils/productImagePersistence.ts'

export { drawNormalizedImageToContext, type Canvas2DDrawSurface }

export class ProductImageServiceError extends Error {
  readonly classified: ClassifiedAdminCatalogInventoryError

  constructor(classified: ClassifiedAdminCatalogInventoryError) {
    super(classified.userMessage)
    this.name = 'ProductImageServiceError'
    this.classified = classified
  }
}

export type NormalizedProductImage = {
  blob: Blob
  contentType: 'image/webp' | 'image/jpeg'
  width: number
  height: number
  sourceWidth: number
  sourceHeight: number
  sizeBytes: number
  trim: ProductImageTrim
}

export type UploadedProductImageResult = {
  objectPath: string
  publicUrl: string | null
  contentType: string
  sizeBytes: number
  width: number
  height: number
}

/** Resolves a validated gfh-product-images object path to its public Supabase Storage URL. */
export function resolveStoragePublicUrl(relativePath: string): string | null {
  if (!supabase || !isValidProductImagePath(relativePath)) {
    return null
  }
  const { data } = supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .getPublicUrl(relativePath)
  return data?.publicUrl || null
}

async function encodeNormalizedCanvas(
  canvas: HTMLCanvasElement
): Promise<{ blob: Blob; contentType: 'image/webp' | 'image/jpeg' }> {
  const encode = (mime: 'image/webp' | 'image/jpeg', quality: number) =>
    new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), mime, quality)
    })

  // Prefer WebP; step down quality if needed to stay within the 2 MiB output ceiling
  for (const quality of [0.86, 0.78, 0.7]) {
    const webpBlob = await encode('image/webp', quality)
    if (!webpBlob || webpBlob.type !== 'image/webp') {
      break
    }
    if (webpBlob.size > 0 && webpBlob.size <= MAX_PROCESSED_PRODUCT_IMAGE_BYTES) {
      return { blob: webpBlob, contentType: 'image/webp' }
    }
  }

  // Fallback to JPEG (transparent pixels are already composited onto solid #FFFFFF)
  let lastBlob: Blob | null = null
  for (const quality of [0.88, 0.8, 0.72]) {
    const jpegBlob = await encode('image/jpeg', quality)
    if (!jpegBlob || jpegBlob.size <= 0) {
      continue
    }
    lastBlob = jpegBlob
    if (jpegBlob.size <= MAX_PROCESSED_PRODUCT_IMAGE_BYTES) {
      return { blob: jpegBlob, contentType: 'image/jpeg' }
    }
  }

  if (!lastBlob || lastBlob.size <= 0) {
    throw new Error('Failed to encode normalized product image.')
  }

  const sizeCheck = validateProcessedProductImageSize(lastBlob.size)
  if (!sizeCheck.ok) {
    throw new Error(sizeCheck.message)
  }

  return { blob: lastBlob, contentType: 'image/jpeg' }
}

async function decodeImageFile(file: File): Promise<{
  image: HTMLImageElement
  sourceWidth: number
  sourceHeight: number
}> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () =>
        reject(
          new Error(
            'Could not decode the selected file as a valid raster image.'
          )
        )
      element.src = objectUrl
    })

    const sourceWidth = image.naturalWidth || image.width
    const sourceHeight = image.naturalHeight || image.height
    return { image, sourceWidth, sourceHeight }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Validates, decodes, applies optional admin-confirmed edge trim, normalizes onto an
 * 800×800 pure-white (#FFFFFF) canvas, strips metadata via re-encoding, and verifies
 * the <= 2 MiB output size WITHOUT uploading to Storage yet.
 */
export async function prepareNormalizedProductImage(
  file: File,
  trim: Partial<ProductImageTrim> = DEFAULT_PRODUCT_IMAGE_TRIM
): Promise<NormalizedProductImage> {
  const meta = validateProductImageFileMeta({
    name: file.name,
    type: file.type,
    size: file.size,
  })
  if (!meta.ok) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_PRODUCT_IMAGE',
      userMessage: meta.message,
    })
  }

  const trimCheck = validateProductImageTrim(trim)
  if (!trimCheck.ok) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_PRODUCT_IMAGE',
      userMessage: trimCheck.message,
    })
  }

  try {
    const { image, sourceWidth, sourceHeight } = await decodeImageFile(file)
    const layoutResult = computeNormalizedImageLayout(
      sourceWidth,
      sourceHeight,
      trimCheck.trim
    )
    if (!layoutResult.ok) {
      throw new Error(layoutResult.message)
    }

    const { layout } = layoutResult
    const canvas = document.createElement('canvas')
    canvas.width = layout.canvasSize
    canvas.height = layout.canvasSize
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Browser canvas image processing is unavailable.')
    }

    drawNormalizedImageToContext(ctx, image, layout)

    const encoded = await encodeNormalizedCanvas(canvas)
    const sizeCheck = validateProcessedProductImageSize(encoded.blob.size)
    if (!sizeCheck.ok) {
      throw new Error(sizeCheck.message)
    }

    return {
      blob: encoded.blob,
      contentType: encoded.contentType,
      width: layout.canvasSize,
      height: layout.canvasSize,
      sourceWidth: layout.sourceWidth,
      sourceHeight: layout.sourceHeight,
      sizeBytes: encoded.blob.size,
      trim: trimCheck.trim,
    }
  } catch (err) {
    if (err instanceof ProductImageServiceError) {
      throw err
    }
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_PRODUCT_IMAGE',
      userMessage:
        err instanceof Error
          ? err.message
          : 'Could not verify and normalize the selected image file.',
    })
  }
}

/**
 * Uploads a pre-normalized 800×800 white-canvas image to Supabase Storage (`upsert: false`)
 * using a collision-free UUID path. Never overwrites prior objects.
 */
export async function uploadNormalizedProductImage(
  normalized: NormalizedProductImage,
  scope: ProductImageScope,
  entityId: string
): Promise<UploadedProductImageResult> {
  if (!supabase) {
    throw new ProductImageServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage:
        supabaseConfigError || 'Supabase client is not configured.',
    })
  }

  const normalizedId = entityId.trim().toLowerCase()
  if (!isValidCustomerUuid(normalizedId)) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_ADMIN_REQUEST',
      userMessage:
        'Reserve a valid entity UUID before uploading a product image.',
    })
  }

  if (
    normalized.width !== NORMALIZED_IMAGE_SIZE ||
    normalized.height !== NORMALIZED_IMAGE_SIZE
  ) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_PRODUCT_IMAGE',
      userMessage: `Normalized product image must be ${NORMALIZED_IMAGE_SIZE}×${NORMALIZED_IMAGE_SIZE}px.`,
    })
  }

  const sizeCheck = validateProcessedProductImageSize(normalized.blob.size)
  if (!sizeCheck.ok) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_PRODUCT_IMAGE',
      userMessage: sizeCheck.message,
    })
  }

  const ext = extensionFromImageMime(normalized.contentType)
  if (!ext) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_PRODUCT_IMAGE',
      userMessage: 'Unsupported normalized product image format.',
    })
  }

  const objectPath = buildProductImageObjectPath(scope, normalizedId, ext)

  const { error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .upload(objectPath, normalized.blob, {
      upsert: false,
      contentType: normalized.contentType,
      cacheControl: '3600',
    })

  if (error) {
    throw new ProductImageServiceError(
      classifyAdminCatalogInventoryError(error)
    )
  }

  return {
    objectPath,
    publicUrl: resolveStoragePublicUrl(objectPath),
    contentType: normalized.contentType,
    sizeBytes: normalized.blob.size,
    width: normalized.width,
    height: normalized.height,
  }
}

/**
 * Lists valid, previously uploaded image objects under `{scope}/{entityId}/` in
 * `gfh-product-images` using the existing administrator Storage SELECT policy.
 * Read-only discovery: never automatically attaches or deletes any object.
 */
export async function listExistingUploadedProductImages(
  scope: ProductImageScope,
  entityId: string
): Promise<RecoverableProductImageObject[]> {
  if (!supabase) {
    throw new ProductImageServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage:
        supabaseConfigError || 'Supabase client is not configured.',
    })
  }

  const normalizedId = entityId.trim().toLowerCase()
  if (!isValidCustomerUuid(normalizedId)) {
    throw new ProductImageServiceError({
      code: 'GFH_INVALID_ADMIN_REQUEST',
      userMessage: 'A valid product or variant UUID is required to inspect uploaded photos.',
    })
  }

  const folderPrefix = `${scope}/${normalizedId}`
  const { data, error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .list(folderPrefix, {
      limit: 50,
      sortBy: { column: 'updated_at', order: 'desc' },
    })

  if (error) {
    throw new ProductImageServiceError(
      classifyAdminCatalogInventoryError(error)
    )
  }

  return filterRecoverableStorageObjects(data, scope, normalizedId).map(
    (item) => ({
      ...item,
      publicUrl: resolveStoragePublicUrl(item.objectPath),
    })
  )
}

/**
 * Convenience pipeline: validates, normalizes onto an 800×800 pure-white canvas,
 * strips metadata, and uploads an immutable product/variant image (`upsert: false`).
 */
export async function processAndUploadProductImage(
  file: File,
  scope: ProductImageScope,
  entityId: string,
  trim: Partial<ProductImageTrim> = DEFAULT_PRODUCT_IMAGE_TRIM
): Promise<UploadedProductImageResult> {
  const normalized = await prepareNormalizedProductImage(file, trim)
  return uploadNormalizedProductImage(normalized, scope, entityId)
}
