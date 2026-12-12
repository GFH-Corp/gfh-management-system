import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import type { AdminSalesChannel } from '../utils/adminModel.ts'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyAdminReportError,
  parseAdminActivityListResponse,
  parseAdminCustomerDetailResponse,
  parseAdminCustomerListResponse,
  parseAdminFinancialReportResponse,
  parseAdminInventoryCostReportResponse,
  parseAdminPaymentLedgerResponse,
  parseAdminReceivingReportResponse,
  parseAdminSalesDetailResponse,
  parseAdminSalesLedgerResponse,
  type AdminActivityListResponse,
  type AdminCustomerDetailResponse,
  type AdminCustomerListResponse,
  type AdminFinancialReportResponse,
  type AdminInventoryCostReportResponse,
  type AdminPaymentLedgerResponse,
  type AdminReceivingReportResponse,
  type AdminSalesDetailResponse,
  type AdminSalesLedgerResponse,
  type ClassifiedAdminReportError,
  type CustomerStatusFilter,
  type InventoryCostStatusFilter,
  type PaymentLedgerStatusFilter,
  type SalesCostStatusFilter,
} from '../utils/adminReportsModel.ts'

export class AdminReportsServiceError extends Error {
  readonly classified: ClassifiedAdminReportError

  constructor(classified: ClassifiedAdminReportError) {
    super(classified.userMessage)
    this.name = 'AdminReportsServiceError'
    this.classified = classified
  }
}

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new AdminReportsServiceError({
      code: 'NETWORK_UNCERTAIN',
      userMessage: supabaseConfigError || 'Supabase client is not configured.',
    })
  }
  return supabase
}

function toChannelParam(channel?: AdminSalesChannel): string | null {
  if (channel === 'online' || channel === 'walk_in') return channel
  return null
}

export async function fetchAdminSalesLedger(params: {
  start: string
  end: string
  channel?: AdminSalesChannel
  search?: string | null
  costStatus?: SalesCostStatusFilter
  limit?: number
  offset?: number
}): Promise<AdminSalesLedgerResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_sales_ledger', {
      p_start: params.start,
      p_end: params.end,
      p_channel: toChannelParam(params.channel),
      p_search: params.search?.trim() || null,
      p_cost_status: params.costStatus ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminSalesLedgerResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected sales ledger response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminSalesDetail(
  saleId: string
): Promise<AdminSalesDetailResponse> {
  if (!isValidCustomerUuid(saleId)) {
    throw new AdminReportsServiceError({
      code: 'GFH_REPORT_SALE_NOT_FOUND',
      isNotFound: true,
      userMessage: 'Invalid sales transaction identifier.',
    })
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_sales_detail', {
      p_sale_id: saleId.trim().toLowerCase(),
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminSalesDetailResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected transaction detail response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminPaymentLedger(params: {
  start: string
  end: string
  channel?: AdminSalesChannel
  search?: string | null
  status?: PaymentLedgerStatusFilter
  limit?: number
  offset?: number
}): Promise<AdminPaymentLedgerResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_payment_ledger', {
      p_start: params.start,
      p_end: params.end,
      p_channel: toChannelParam(params.channel),
      p_search: params.search?.trim() || null,
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminPaymentLedgerResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected payment ledger response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminFinancialReport(params: {
  start: string
  end: string
  channel?: AdminSalesChannel
}): Promise<AdminFinancialReportResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_financial_report', {
      p_start: params.start,
      p_end: params.end,
      p_channel: toChannelParam(params.channel),
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminFinancialReportResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected financial report response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminCustomerList(params: {
  search?: string | null
  status?: CustomerStatusFilter
  limit?: number
  offset?: number
} = {}): Promise<AdminCustomerListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_customer_list', {
      p_search: params.search?.trim() || null,
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminCustomerListResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected customer directory response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminCustomerDetail(params: {
  customerId: string
  limit?: number
  offset?: number
}): Promise<AdminCustomerDetailResponse> {
  if (!isValidCustomerUuid(params.customerId)) {
    throw new AdminReportsServiceError({
      code: 'GFH_REPORT_CUSTOMER_NOT_FOUND',
      isNotFound: true,
      userMessage: 'Invalid customer identifier.',
    })
  }
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_customer_detail', {
      p_customer_id: params.customerId.trim().toLowerCase(),
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminCustomerDetailResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected customer detail response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminInventoryCostReport(params: {
  search?: string | null
  status?: InventoryCostStatusFilter
  limit?: number
  offset?: number
} = {}): Promise<AdminInventoryCostReportResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_inventory_cost_report', {
      p_search: params.search?.trim() || null,
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminInventoryCostReportResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected inventory cost report response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminReceivingReport(params: {
  start: string
  end: string
  supplierId?: string | null
  search?: string | null
  limit?: number
  offset?: number
}): Promise<AdminReceivingReportResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))
  const supplierId = params.supplierId?.trim() || null
  if (supplierId && !isValidCustomerUuid(supplierId)) {
    throw new AdminReportsServiceError({
      code: 'GFH_INVALID_REPORT_FILTER',
      userMessage: 'Invalid supplier filter selected.',
    })
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_receiving_report', {
      p_start: params.start,
      p_end: params.end,
      p_supplier_id: supplierId ? supplierId.toLowerCase() : null,
      p_search: params.search?.trim() || null,
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminReceivingReportResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected receiving report response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}

export async function fetchAdminActivityList(params: {
  start: string
  end: string
  search?: string | null
  entityType?: string | null
  action?: string | null
  limit?: number
  offset?: number
}): Promise<AdminActivityListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_activity_list', {
      p_start: params.start,
      p_end: params.end,
      p_search: params.search?.trim() || null,
      p_entity_type: params.entityType?.trim() || null,
      p_action: params.action?.trim() || null,
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new AdminReportsServiceError(classifyAdminReportError(error))
    }
    const parsed = parseAdminActivityListResponse(data)
    if (!parsed) {
      throw new AdminReportsServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected activity log response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof AdminReportsServiceError) throw err
    throw new AdminReportsServiceError(classifyAdminReportError(err))
  }
}
