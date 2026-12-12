import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import { classifyAdminCatalogInventoryError } from '../utils/adminCatalogModel.ts'
import { AdminCatalogInventoryServiceError } from './adminCatalogService.ts'
import {
  parseAdminChangeStockResponse,
  parseAdminInventoryBatchesResponse,
  parseAdminInventoryListResponse,
  parseAdminStockMovementsResponse,
  type AdminChangeStockParams,
  type AdminChangeStockResponse,
  type AdminInventoryBatchesResponse,
  type AdminInventoryListResponse,
  type AdminStockMovementsResponse,
  type InventoryBatchStatusFilter,
  type InventoryListStatusFilter,
  type StockMovementFilterType,
} from '../utils/adminInventoryModel.ts'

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

export async function fetchAdminInventoryList(params: {
  search?: string | null
  categoryId?: string | null
  status?: InventoryListStatusFilter
  limit?: number
  offset?: number
} = {}): Promise<AdminInventoryListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_inventory_list', {
      p_search: params.search?.trim() || null,
      p_category_id:
        params.categoryId && isValidCustomerUuid(params.categoryId)
          ? params.categoryId.trim().toLowerCase()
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

    const parsed = parseAdminInventoryListResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected inventory list response.',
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

export async function fetchAdminInventoryBatches(params: {
  variantId: string
  status?: InventoryBatchStatusFilter
  limit?: number
  offset?: number
}): Promise<AdminInventoryBatchesResponse> {
  if (!isValidCustomerUuid(params.variantId)) {
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError({ code: 'GFH_CATALOG_NOT_FOUND' })
    )
  }

  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_inventory_batches', {
      p_variant_id: params.variantId.trim().toLowerCase(),
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })

    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminInventoryBatchesResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected batch inventory response.',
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

export async function changeAdminStock(
  params: AdminChangeStockParams
): Promise<AdminChangeStockResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_change_stock', params)
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminChangeStockResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the stock movement response. Refresh batches before retrying.',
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

export async function fetchAdminStockMovements(params: {
  search?: string | null
  variantId?: string | null
  batchId?: string | null
  type?: StockMovementFilterType
  start?: string | null
  end?: string | null
  limit?: number
  offset?: number
} = {}): Promise<AdminStockMovementsResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_stock_movements', {
      p_search: params.search?.trim() || null,
      p_variant_id:
        params.variantId && isValidCustomerUuid(params.variantId)
          ? params.variantId.trim().toLowerCase()
          : null,
      p_batch_id:
        params.batchId && isValidCustomerUuid(params.batchId)
          ? params.batchId.trim().toLowerCase()
          : null,
      p_type: params.type ?? 'all',
      p_start: params.start?.trim() || null,
      p_end: params.end?.trim() || null,
      p_limit: limit,
      p_offset: offset,
    })

    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminStockMovementsResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected stock movement response.',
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
