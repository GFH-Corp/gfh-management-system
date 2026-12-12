import { isValidCustomerUuid } from './cartStorage.ts'
import {
  classifyAdminCatalogInventoryError,
  createFrozenCatalogSubmission,
  type AdminCatalogDetailResponse,
  type AdminCatalogVariant,
  type AdminSaveCatalogParams,
  type AdminSaveCatalogResponse,
  type CatalogEntityType,
  type ClassifiedAdminCatalogInventoryError,
  type FrozenCatalogSubmission,
} from './adminCatalogModel.ts'

export type AdminCatalogProductRecord = AdminCatalogDetailResponse['product']
import {
  isValidProductImagePathForEntity,
  type ProductImageScope,
} from './productImageModel.ts'

export type RawStorageListEntry = {
  name?: unknown
  id?: unknown
  created_at?: unknown
  updated_at?: unknown
  metadata?: unknown
}

export type RecoverableProductImageObject = {
  objectPath: string
  fileName: string
  sizeBytes: number | null
  updatedAt: string | null
  mimeType: string | null
  publicUrl?: string | null
}

export type ProductEditorDraftState = {
  name: string
  categoryId: string
  brandId: string
  description: string
  imagePath: string | null
  isActive: boolean
}

export type ProductImagePersistOutcome<
  E extends 'product' | 'variant' = 'product' | 'variant',
> =
  | {
      ok: true
      persistedPath: string | null
      nextRowVersion: number
      replayed: boolean
      savedRow: Record<string, unknown>
    }
  | {
      ok: false
      message: string
      retryable: boolean
      isConflict: boolean
      isUncertain: boolean
      requiresAuthRecheck: boolean
      authErrorCode?: string
      frozenRetrySubmission: FrozenCatalogSubmission<E> | null
    }

function cleanStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nullableCleanStr(value: unknown): string | null {
  const v = cleanStr(value)
  return v.length > 0 ? v : null
}

function finiteNonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value)
  }
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.trim())
    if (Number.isFinite(n) && n >= 0) return Math.trunc(n)
  }
  return null
}

/**
 * Filters raw Supabase Storage `list()` entries down to strictly validated
 * product/variant image paths belonging to the exact requested scope and entity UUID.
 */
export function filterRecoverableStorageObjects(
  entries: readonly RawStorageListEntry[] | null | undefined,
  scope: ProductImageScope,
  entityId: string
): RecoverableProductImageObject[] {
  const normalizedEntityId = cleanStr(entityId).toLowerCase()
  if (!isValidCustomerUuid(normalizedEntityId) || !Array.isArray(entries)) {
    return []
  }

  const seen = new Set<string>()
  const valid: RecoverableProductImageObject[] = []

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const fileName = cleanStr(entry.name)
    if (!fileName || fileName.includes('/')) continue

    const objectPath = `${scope}/${normalizedEntityId}/${fileName}`
    if (!isValidProductImagePathForEntity(objectPath, scope, normalizedEntityId)) {
      continue
    }

    const dedupeKey = objectPath.toLowerCase()
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    const meta =
      entry.metadata && typeof entry.metadata === 'object'
        ? (entry.metadata as Record<string, unknown>)
        : null
    const sizeBytes = meta ? finiteNonNegativeInt(meta.size) : null
    const mimeType = meta ? nullableCleanStr(meta.mimetype) : null
    const updatedAt =
      nullableCleanStr(entry.updated_at) ?? nullableCleanStr(entry.created_at)

    valid.push({
      objectPath,
      fileName,
      sizeBytes,
      updatedAt,
      mimeType,
    })
  }

  // Deterministic ordering: newest timestamp first, then fileName descending
  valid.sort((a, b) => {
    const aTime = a.updatedAt ? Date.parse(a.updatedAt) : Number.NaN
    const bTime = b.updatedAt ? Date.parse(b.updatedAt) : Number.NaN
    const aValid = Number.isFinite(aTime)
    const bValid = Number.isFinite(bTime)
    if (aValid && bValid && aTime !== bTime) {
      return bTime - aTime
    }
    if (aValid !== bValid) {
      return aValid ? -1 : 1
    }
    return b.fileName.localeCompare(a.fileName)
  })

  return valid
}

/**
 * Builds an immutable `admin_save_catalog` submission that persists ONLY the product's
 * `image_path` change while preserving the product's currently persisted DB fields
 * (never accidentally saving unrelated unfinished form edits).
 */
export function buildPersistedProductImageUpdate(params: {
  ownerId: string
  product: AdminCatalogProductRecord
  nextImagePath: string | null
  requestId?: string
}):
  | { ok: true; submission: FrozenCatalogSubmission<'product'> }
  | { ok: false; message: string } {
  const cleanedPath = nullableCleanStr(params.nextImagePath)
  if (
    cleanedPath !== null &&
    !isValidProductImagePathForEntity(cleanedPath, 'products', params.product.id)
  ) {
    return {
      ok: false,
      message:
        'Product image path does not match this product folder in gfh-product-images.',
    }
  }

  if (
    !Number.isInteger(params.product.row_version) ||
    params.product.row_version <= 0
  ) {
    return {
      ok: false,
      message: 'Product record must be saved before persisting a photo directly.',
    }
  }

  return {
    ok: true,
    submission: createFrozenCatalogSubmission({
      ownerId: params.ownerId,
      entity: 'product',
      entityId: params.product.id,
      expectedVersion: params.product.row_version,
      requestId: params.requestId,
      data: {
        name: params.product.name,
        category_id: params.product.category_id,
        brand_id: params.product.brand_id,
        description: params.product.description,
        image_path: cleanedPath,
        is_active: params.product.is_active,
      },
    }),
  }
}

/**
 * Builds an immutable `admin_save_catalog` submission that persists ONLY the variant's
 * `image_path` change while preserving the variant's currently persisted DB fields
 * (never accidentally saving unrelated unfinished variant edits and never violating
 * `identity_locked` rules).
 */
export function buildPersistedVariantImageUpdate(params: {
  ownerId: string
  variant: AdminCatalogVariant
  nextImagePath: string | null
  requestId?: string
}):
  | { ok: true; submission: FrozenCatalogSubmission<'variant'> }
  | { ok: false; message: string } {
  const cleanedPath = nullableCleanStr(params.nextImagePath)
  if (
    cleanedPath !== null &&
    !isValidProductImagePathForEntity(cleanedPath, 'variants', params.variant.id)
  ) {
    return {
      ok: false,
      message:
        'Variant image path does not match this variant folder in gfh-product-images.',
    }
  }

  if (
    !Number.isInteger(params.variant.row_version) ||
    params.variant.row_version <= 0
  ) {
    return {
      ok: false,
      message: 'Variant record must be saved before persisting a photo directly.',
    }
  }

  return {
    ok: true,
    submission: createFrozenCatalogSubmission({
      ownerId: params.ownerId,
      entity: 'variant',
      entityId: params.variant.id,
      expectedVersion: params.variant.row_version,
      requestId: params.requestId,
      data: {
        product_id: params.variant.product_id,
        sku: params.variant.sku,
        variant_name: params.variant.variant_name,
        size_label: params.variant.size_label,
        image_path: cleanedPath,
        is_active: params.variant.is_active,
      },
    }),
  }
}

/**
 * Executes a product or variant image persistence call through `admin_save_catalog`
 * with full idempotency-key preservation for network-uncertain retries and strict
 * conflict stop on concurrent modifications (`GFH_ADMIN_VERSION_CHANGED`).
 */
export async function executePersistedImageSubmission<
  E extends 'product' | 'variant',
>(params: {
  submission: FrozenCatalogSubmission<E>
  saveEntity: (
    payload: AdminSaveCatalogParams<CatalogEntityType>
  ) => Promise<AdminSaveCatalogResponse>
  extractClassifiedError?: (
    err: unknown
  ) => ClassifiedAdminCatalogInventoryError | null
}): Promise<ProductImagePersistOutcome<E>> {
  const expectedPath = params.submission.payload.p_data.image_path
  try {
    const response = await params.saveEntity(
      params.submission.payload as AdminSaveCatalogParams<CatalogEntityType>
    )
    const savedPath = nullableCleanStr(response.row.image_path)
    const nextRowVersion = finiteNonNegativeInt(response.row.row_version)

    if (savedPath !== expectedPath || nextRowVersion === null || nextRowVersion <= 0) {
      return {
        ok: false,
        message:
          'The server save response could not confirm the updated photo reference. Retry or refresh before continuing.',
        retryable: true,
        isConflict: false,
        isUncertain: true,
        requiresAuthRecheck: false,
        frozenRetrySubmission: params.submission,
      }
    }

    return {
      ok: true,
      persistedPath: savedPath,
      nextRowVersion,
      replayed: response.replayed,
      savedRow: response.row,
    }
  } catch (err) {
    const classified =
      params.extractClassifiedError?.(err) ??
      classifyAdminCatalogInventoryError(err)

    if (classified.requiresAuthRecheck) {
      return {
        ok: false,
        message: classified.userMessage,
        retryable: false,
        isConflict: false,
        isUncertain: false,
        requiresAuthRecheck: true,
        authErrorCode: classified.code,
        frozenRetrySubmission: null,
      }
    }

    if (classified.isVersionConflict || classified.isConflictStop) {
      return {
        ok: false,
        message: classified.isVersionConflict
          ? 'Another administrator modified this record while you were editing. Refresh the latest version before attaching this photo.'
          : classified.userMessage,
        retryable: false,
        isConflict: true,
        isUncertain: false,
        requiresAuthRecheck: false,
        frozenRetrySubmission: null,
      }
    }

    if (classified.isUncertain) {
      return {
        ok: false,
        message:
          'Network uncertainty while saving the photo reference. Your uploaded image is safe—click "Retry Saving Photo Reference" to reconcile the exact request without re-uploading.',
        retryable: true,
        isConflict: false,
        isUncertain: true,
        requiresAuthRecheck: false,
        frozenRetrySubmission: params.submission,
      }
    }

    return {
      ok: false,
      message: classified.userMessage,
      retryable: true,
      isConflict: false,
      isUncertain: false,
      requiresAuthRecheck: false,
      frozenRetrySubmission: null,
    }
  }
}

/**
 * Merges freshly loaded server product details into editor draft state.
 * - Full reset when switching to a different product or on initial load (`preserveDirtyFields = false`).
 * - Preserves user-edited dirty fields and pending uploaded image paths on background or variant reloads.
 */
export function mergeProductDetailIntoDraft(params: {
  previousDetail: AdminCatalogDetailResponse | null
  nextDetail: AdminCatalogDetailResponse
  currentDraft: ProductEditorDraftState
  preserveDirtyFields: boolean
}): ProductEditorDraftState {
  const next = params.nextDetail.product
  const prev = params.previousDetail?.product ?? null

  if (!params.preserveDirtyFields || !prev || prev.id !== next.id) {
    return {
      name: next.name,
      categoryId: next.category_id,
      brandId: next.brand_id,
      description: next.description ?? '',
      imagePath: next.image_path,
      isActive: next.is_active,
    }
  }

  const prevDesc = prev.description ?? ''
  const nextDesc = next.description ?? ''

  return {
    name:
      params.currentDraft.name !== prev.name
        ? params.currentDraft.name
        : next.name,
    categoryId:
      params.currentDraft.categoryId !== prev.category_id
        ? params.currentDraft.categoryId
        : next.category_id,
    brandId:
      params.currentDraft.brandId !== prev.brand_id
        ? params.currentDraft.brandId
        : next.brand_id,
    description:
      params.currentDraft.description !== prevDesc
        ? params.currentDraft.description
        : nextDesc,
    imagePath:
      params.currentDraft.imagePath !== prev.image_path
        ? params.currentDraft.imagePath
        : next.image_path,
    isActive:
      params.currentDraft.isActive !== prev.is_active
        ? params.currentDraft.isActive
        : next.is_active,
  }
}

/** Updates local product `detail` with newly persisted `image_path` and `row_version` without resetting drafts. */
export function applyPersistedProductImageToDetail(
  detail: AdminCatalogDetailResponse,
  persistedPath: string | null,
  nextRowVersion: number
): AdminCatalogDetailResponse {
  return {
    ...detail,
    product: {
      ...detail.product,
      image_path: persistedPath,
      row_version: nextRowVersion,
    },
  }
}

/** Updates local variant inside `detail.variants` with newly persisted `image_path` and `row_version`. */
export function applyPersistedVariantImageToDetail(
  detail: AdminCatalogDetailResponse,
  variantId: string,
  persistedPath: string | null,
  nextRowVersion: number
): AdminCatalogDetailResponse {
  return {
    ...detail,
    variants: detail.variants.map((v) =>
      v.id === variantId
        ? {
            ...v,
            image_path: persistedPath,
            row_version: nextRowVersion,
          }
        : v
    ),
  }
}
