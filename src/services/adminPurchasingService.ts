import type { RecordPurchaseRequest } from '../utils/quickPurchase.ts'
import { isRecord } from '../utils/storage.ts'
import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import { classifyAdminCatalogInventoryError } from '../utils/adminCatalogModel.ts'
import { AdminCatalogInventoryServiceError } from './adminCatalogService.ts'
import {
  parseAdminAdvancePurchaseResponse,
  parseAdminPurchaseDetailResponse,
  parseAdminPurchaseListResponse,
  parseAdminPurchaseSummaryResponse,
  parseAdminPurchaseUnitsResponse,
  parseAdminReceivePurchaseResponse,
  parseAdminSavePurchaseResponse,
  parseAdminSaveSupplierResponse,
  parseAdminSupplierListResponse,
  type AdminAdvancePurchaseParams,
  type AdminAdvancePurchaseResponse,
  type AdminPurchaseDetailResponse,
  type AdminPurchaseListResponse,
  type AdminPurchaseSummaryResponse,
  type AdminPurchaseUnitsResponse,
  type AdminReceivePurchaseParams,
  type AdminReceivePurchaseResponse,
  type AdminSavePurchaseParams,
  type AdminSavePurchaseResponse,
  type AdminSaveSupplierParams,
  type AdminSaveSupplierResponse,
  type AdminSupplierListResponse,
  type PurchaseListStatusFilter,
  type SupplierStatusFilter,
} from '../utils/adminPurchasingModel.ts'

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

export async function fetchAdminSupplierList(params: {
  search?: string | null
  status?: SupplierStatusFilter
  limit?: number
  offset?: number
} = {}): Promise<AdminSupplierListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_supplier_list', {
      p_search: params.search?.trim() || null,
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminSupplierListResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected supplier list response.',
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

export async function saveAdminSupplier(
  params: AdminSaveSupplierParams
): Promise<AdminSaveSupplierResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_save_supplier', params)
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminSaveSupplierResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the supplier save response. Refresh suppliers before retrying.',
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

export async function fetchAdminPurchaseSummary(): Promise<AdminPurchaseSummaryResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_purchase_summary')
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminPurchaseSummaryResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected purchase summary response.',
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

export async function fetchAdminPurchaseList(params: {
  search?: string | null
  supplierId?: string | null
  status?: PurchaseListStatusFilter
  start?: string | null
  end?: string | null
  limit?: number
  offset?: number
} = {}): Promise<AdminPurchaseListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_purchase_list', {
      p_search: params.search?.trim() || null,
      p_supplier_id:
        params.supplierId && isValidCustomerUuid(params.supplierId)
          ? params.supplierId.trim().toLowerCase()
          : null,
      p_status: params.status ?? 'all',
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

    const parsed = parseAdminPurchaseListResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected purchase order list response.',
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

export async function fetchAdminPurchaseUnits(params: {
  supplierId: string
  search?: string | null
  limit?: number
  offset?: number
}): Promise<AdminPurchaseUnitsResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    if (!isValidCustomerUuid(params.supplierId)) return { units: [], total_count: 0, limit, offset }
    const { data, error } = await client.rpc('admin_supplier_purchase_units', {
      p_supplier_id: params.supplierId,
      p_search: params.search?.trim() || null,
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminPurchaseUnitsResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected purchasable units response.',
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

export async function fetchAdminPurchaseDetail(
  purchaseOrderId: string
): Promise<AdminPurchaseDetailResponse> {
  if (!isValidCustomerUuid(purchaseOrderId)) {
    throw new AdminCatalogInventoryServiceError(
      classifyAdminCatalogInventoryError({ code: 'GFH_PURCHASE_NOT_FOUND' })
    )
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_purchase_detail', {
      p_purchase_order_id: purchaseOrderId.trim().toLowerCase(),
    })
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminPurchaseDetailResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected purchase order detail response.',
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

export async function saveAdminPurchase(
  params: AdminSavePurchaseParams
): Promise<AdminSavePurchaseResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_save_purchase', params)
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminSavePurchaseResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify whether the purchase order draft saved. Refresh purchase orders before retrying.',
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

export async function advanceAdminPurchase(
  params: AdminAdvancePurchaseParams
): Promise<AdminAdvancePurchaseResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_advance_purchase', params)
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminAdvancePurchaseResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the purchase order status update. Refresh order details before retrying.',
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

export async function receiveAdminPurchase(
  params: AdminReceivePurchaseParams
): Promise<AdminReceivePurchaseResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_receive_purchase', params)
    if (error) {
      throw new AdminCatalogInventoryServiceError(
        classifyAdminCatalogInventoryError(error)
      )
    }

    const parsed = parseAdminReceivePurchaseResponse(data)
    if (!parsed) {
      throw new AdminCatalogInventoryServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify whether goods receiving completed. Refresh the purchase order and inventory before retrying.',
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

export async function fetchSupplierCaseCosts(supplierId: string): Promise<Record<string, string>> {
  const { data, error } = await requireConfiguredSupabase().rpc('admin_supplier_case_costs', {
    p_supplier_id: supplierId,
  })
  if (error) throw new AdminCatalogInventoryServiceError(classifyAdminCatalogInventoryError(error))
  if (!isRecord(data)) throw new Error('Unable to load previous costs.')
  const costs: Record<string, string> = {}
  for (const [id, amount] of Object.entries(data)) {
    if (isValidCustomerUuid(id) && typeof amount === 'number' && amount > 0 && Number.isFinite(amount)) {
      costs[id] = amount.toFixed(2)
    }
  }
  return costs
}

export async function recordAdminPurchase(request: RecordPurchaseRequest): Promise<string> {
  const { data, error } = await requireConfiguredSupabase().rpc('admin_record_purchase', request)
  if (error) throw new AdminCatalogInventoryServiceError(classifyAdminCatalogInventoryError(error))
  if (!isRecord(data) || data.id !== request.p_id ||
      data.status !== (request.p_received ? 'received' : 'ordered')) {
    throw new AdminCatalogInventoryServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage: 'The purchase could not be confirmed.',
    })
  }
  return request.p_id
}
