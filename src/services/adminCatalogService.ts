import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyAdminCatalogInventoryError,
  parseAdminCatalogDetailResponse,
  parseAdminCatalogListResponse,
  parseAdminCatalogOptionsResponse,
  parseAdminSaveCatalogResponse,
  type AdminCatalogDetailResponse,
  type AdminCatalogListResponse,
  type AdminCatalogOptionsResponse,
  type AdminSaveCatalogParams,
  type AdminSaveCatalogResponse,
  type CatalogEntityType,
  type CatalogListStatusFilter,
  type ClassifiedAdminCatalogInventoryError,
} from '../utils/adminCatalogModel.ts'

export class AdminCatalogInventoryServiceError extends Error {
  readonly classified: ClassifiedAdminCatalogInventoryError

  constructor(classified: ClassifiedAdminCatalogInventoryError) {
    super(classified.userMessage)
    this.name = 'AdminCatalogInventoryServiceError'
    this.classified = classified
  }
}

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new AdminCatalogInventoryServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage:
        supabaseConfigError || 'Supabase client is not configured.',
    })
  }
  return supabase
}

export async function fetchAdminCatalogOptions(): Promise<AdminCatalogOptionsResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_catalog_options')
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminCatalogOptionsResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected catalog options response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminCatalogInventoryServiceError) throw err
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError(err)
    )
  }
}

export async function fetchAdminCatalogList(params: {
  search?: string | null
  categoryId?: string | null
  brandId?: string | null
  status?: CatalogListStatusFilter
  limit?: number
  offset?: number
} = {}): Promise<AdminCatalogListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_catalog_list', {
      p_search: params.search?.trim() || null,
      p_category_id:
        params.categoryId && isValidCustomerUuid(params.categoryId)
          ? params.categoryId.trim().toLowerCase()
          : null,
      p_brand_id:
        params.brandId && isValidCustomerUuid(params.brandId)
          ? params.brandId.trim().toLowerCase()
          : null,
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })

    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminCatalogListResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected catalog list response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminCatalogInventoryServiceError) throw err
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError(err)
    )
  }
}

export async function fetchAdminCatalogDetail(
  productId: string
): Promise<AdminCatalogDetailResponse> {
  if (!isValidCustomerUuid(productId)) {
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError({ code: 'GFH_CATALOG_NOT_FOUND' })
    )
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_catalog_detail', {
      p_product_id: productId.trim().toLowerCase(),
    })
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminCatalogDetailResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected product detail response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminCatalogInventoryServiceError) throw err
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError(err)
    )
  }
}

export async function saveAdminCatalogEntity<E extends CatalogEntityType>(
  params: AdminSaveCatalogParams<E>
): Promise<AdminSaveCatalogResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_save_catalog', params)
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminSaveCatalogResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the catalog save response. Refresh current state before retrying.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminCatalogInventoryServiceError) throw err
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError(err)
    )
  }
}
