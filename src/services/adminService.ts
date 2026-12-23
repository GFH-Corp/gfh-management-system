import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import { isProductRankings } from '../utils/dashboardProducts.ts'
import { parseCategoryRevenue } from '../utils/dashboardCategories.ts'
import {
  buildAdminSearchOrdersParams,
  classifyAdminError,
  parseAdminDashboardResponse,
  parseAdminOrderDetailResponse,
  parseAdminSalesAnalyticsResponse,
  parseAdminSearchOrdersResponse,
} from '../utils/adminModel.ts'
import type {
  AdminDashboardData,
  AdminOrderDetail,
  AdminOrderFilters,
  AdminOrderSearchResponse,
  AdminSalesAnalytics,
  AdminSalesChannel,
  ClassifiedAdminError,
} from '../utils/adminModel.ts'

export class AdminServiceError extends Error {
  readonly classified: ClassifiedAdminError

  constructor(classified: ClassifiedAdminError) {
    super(classified.userMessage)
    this.name = 'AdminServiceError'
    this.classified = classified
  }
}

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new AdminServiceError({
      code: 'REQUEST_FAILED',
      userMessage:
        supabaseConfigError || 'Supabase client is not configured.',
    })
  }
  return supabase
}

/** Loads the current operations snapshot via admin_dashboard RPC. */
export async function fetchAdminDashboard(): Promise<AdminDashboardData> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_dashboard')

    if (error) {
      throw new AdminServiceError(classifyAdminError(error))
    }

    const parsed = parseAdminDashboardResponse(data)
    if (!parsed) {
      throw new AdminServiceError({
        code: 'INVALID_RESPONSE',
        userMessage:
          'The server returned an unexpected operations dashboard response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof AdminServiceError) throw err
    throw new AdminServiceError(classifyAdminError(err))
  }
}

export async function fetchAdminTopProducts(
  start: string,
  end: string,
  channel: AdminSalesChannel,
  signal: AbortSignal
) {
  const { data, error } = await requireConfiguredSupabase()
    .rpc('admin_top_products', { p_start: start, p_end: end, p_channel: channel })
    .abortSignal(signal)
  if (error) throw new AdminServiceError(classifyAdminError(error))
  if (!isProductRankings(data)) {
    throw new AdminServiceError({
      code: 'INVALID_RESPONSE',
      userMessage: 'Unable to read the product rankings.',
    })
  }
  return data
}

/** Loads merchandise sales grouped by catalog category via admin_category_revenue RPC. */
export async function fetchAdminCategoryRevenue(
  start: string,
  end: string,
  channel: AdminSalesChannel
) {
  try {
    const { data, error } = await requireConfiguredSupabase().rpc(
      'admin_category_revenue',
      {
        p_start: start,
        p_end: end,
        p_channel: channel,
      }
    )
    if (error) {
      const code = typeof error.code === 'string' ? error.code : ''
      const message = typeof error.message === 'string' ? error.message : ''
      if (
        code === 'PGRST202' ||
        code === '42883' ||
        /admin_category_revenue/i.test(message)
      ) {
        throw new AdminServiceError({
          code: 'REQUEST_FAILED',
          userMessage:
            'Best-Selling Categories is unavailable because the admin_category_revenue database RPC has not been applied yet.',
        })
      }
      throw new AdminServiceError(classifyAdminError(error))
    }
    const parsed = parseCategoryRevenue(data)
    if (!parsed) {
      throw new Error(
        'Category totals could not be reconciled with merchandise sales.'
      )
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminServiceError) throw err
    throw err instanceof Error ? err : new AdminServiceError(classifyAdminError(err))
  }
}

/** Loads historical business analytics via admin_sales_analytics RPC. */
export async function fetchAdminSalesAnalytics(params: {
  start: string
  end: string
  channel: AdminSalesChannel
}): Promise<AdminSalesAnalytics> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_sales_analytics', {
      p_start: params.start,
      p_end: params.end,
      p_channel: params.channel,
    })

    if (error) {
      throw new AdminServiceError(classifyAdminError(error))
    }

    const parsed = parseAdminSalesAnalyticsResponse(data)
    if (!parsed) {
      throw new AdminServiceError({
        code: 'INVALID_RESPONSE',
        userMessage:
          'The server returned an unexpected sales analytics response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof AdminServiceError) throw err
    throw new AdminServiceError(classifyAdminError(err))
  }
}

/** Searches and paginates orders via admin_search_orders RPC. */
export async function searchAdminOrders(
  filters: AdminOrderFilters
): Promise<AdminOrderSearchResponse> {
  try {
    const client = requireConfiguredSupabase()
    const rpcParams = buildAdminSearchOrdersParams(filters)
    const { data, error } = await client.rpc('admin_search_orders', rpcParams)

    if (error) {
      throw new AdminServiceError(classifyAdminError(error))
    }

    const parsed = parseAdminSearchOrdersResponse(data)
    if (!parsed) {
      throw new AdminServiceError({
        code: 'INVALID_RESPONSE',
        userMessage:
          'The server returned an unexpected order search response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof AdminServiceError) throw err
    throw new AdminServiceError(classifyAdminError(err))
  }
}

/** Loads full read-only order details via admin_get_order RPC. */
export async function fetchAdminOrderDetail(
  orderId: string
): Promise<AdminOrderDetail> {
  if (!isValidCustomerUuid(orderId)) {
    throw new AdminServiceError({
      code: 'GFH_ORDER_NOT_FOUND',
      notFound: true,
      userMessage: 'We could not find the requested order.',
    })
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_get_order', {
      p_order_id: orderId.trim().toLowerCase(),
    })

    if (error) {
      throw new AdminServiceError(classifyAdminError(error))
    }

    const parsed = parseAdminOrderDetailResponse(data)
    if (!parsed) {
      throw new AdminServiceError({
        code: 'INVALID_RESPONSE',
        userMessage:
          'The server returned an unexpected order details response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof AdminServiceError) throw err
    throw new AdminServiceError(classifyAdminError(err))
  }
}
