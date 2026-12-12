import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import {
  parseEmployeeAccessResponse,
  type EmployeeAccessSnapshot,
} from '../utils/adminAuth.ts'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyPosStaffError,
  parseAdminStaffListResponse,
  parseAdminStaffMutationResponse,
  parsePosCatalogResponse,
  parsePosCompleteSaleResponse,
  parsePosReceipt,
  parsePosSaleByRequestResponse,
  parsePosSalesListResponse,
  type AdminInviteStaffParams,
  type AdminStaffActionParams,
  type AdminStaffListResponse,
  type AdminStaffMutationResponse,
  type ClassifiedPosStaffError,
  type PosCatalogResponse,
  type PosCompleteSaleParams,
  type PosCompleteSaleResponse,
  type PosReceipt,
  type PosSaleByRequestResponse,
  type PosSalesListResponse,
  type StaffListStatusFilter,
} from '../utils/posStaffModel.ts'

export class PosStaffServiceError extends Error {
  readonly classified: ClassifiedPosStaffError

  constructor(classified: ClassifiedPosStaffError) {
    super(classified.userMessage)
    this.name = 'PosStaffServiceError'
    this.classified = classified
  }
}

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new PosStaffServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage: supabaseConfigError || 'Supabase client is not configured.',
    })
  }
  return supabase
}

export async function fetchEmployeeAccess(): Promise<EmployeeAccessSnapshot> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('employee_access')
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parseEmployeeAccessResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        userMessage: 'The server returned an unexpected employee access response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function fetchAdminStaffList(params: {
  search?: string | null
  status?: StaffListStatusFilter
  limit?: number
  offset?: number
} = {}): Promise<AdminStaffListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_staff_list', {
      p_search: params.search?.trim() || null,
      p_status: params.status ?? 'all',
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parseAdminStaffListResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected staff directory response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function inviteAdminStaff(
  params: AdminInviteStaffParams
): Promise<AdminStaffMutationResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_invite_staff', params)
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parseAdminStaffMutationResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'Could not confirm whether the staff enrollment saved. Refresh the directory before retrying.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function executeAdminStaffAction(
  params: AdminStaffActionParams
): Promise<AdminStaffMutationResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_staff_action', params)
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parseAdminStaffMutationResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'Could not confirm whether the staff action completed. Refresh before retrying.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function fetchPosCatalog(params: {
  search?: string | null
  categoryId?: string | null
  brandId?: string | null
  limit?: number
  offset?: number
} = {}): Promise<PosCatalogResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  if (params.categoryId && !isValidCustomerUuid(params.categoryId)) {
    throw new PosStaffServiceError({
      code: 'GFH_INVALID_ADMIN_FILTER',
      userMessage: 'Invalid category filter selected.',
    })
  }
  if (params.brandId && !isValidCustomerUuid(params.brandId)) {
    throw new PosStaffServiceError({
      code: 'GFH_INVALID_ADMIN_FILTER',
      userMessage: 'Invalid brand filter selected.',
    })
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('pos_catalog', {
      p_search: params.search?.trim() || null,
      p_category_id: params.categoryId?.trim().toLowerCase() || null,
      p_brand_id: params.brandId?.trim().toLowerCase() || null,
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parsePosCatalogResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected POS catalog response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function completePosSale(
  params: PosCompleteSaleParams
): Promise<PosCompleteSaleResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('pos_complete_sale', params)
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parsePosCompleteSaleResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the POS sale receipt. Check Transaction by Request before starting a new transaction.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function fetchPosSaleByRequest(
  requestId: string
): Promise<PosSaleByRequestResponse> {
  if (!isValidCustomerUuid(requestId)) {
    throw new PosStaffServiceError({
      code: 'GFH_INVALID_ADMIN_REQUEST',
      userMessage: 'Invalid POS request identifier.',
    })
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('pos_sale_by_request', {
      p_request_id: requestId.trim().toLowerCase(),
    })
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parsePosSaleByRequestResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected POS lookup response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function fetchPosSaleDetail(saleId: string): Promise<PosReceipt> {
  if (!isValidCustomerUuid(saleId)) {
    throw new PosStaffServiceError({
      code: 'GFH_POS_SALE_NOT_FOUND',
      isNotFound: true,
      userMessage: 'The requested POS sale ID is invalid.',
    })
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('pos_sale_detail', {
      p_sale_id: saleId.trim().toLowerCase(),
    })
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parsePosReceipt(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected POS receipt detail response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}

export async function fetchPosSalesList(params: {
  search?: string | null
  start?: string | null
  end?: string | null
  limit?: number
  offset?: number
} = {}): Promise<PosSalesListResponse> {
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)))
  const offset = Math.max(0, Math.trunc(params.offset ?? 0))

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('pos_sales_list', {
      p_search: params.search?.trim() || null,
      p_start: params.start?.trim() || null,
      p_end: params.end?.trim() || null,
      p_limit: limit,
      p_offset: offset,
    })
    if (error) {
      throw new PosStaffServiceError(classifyPosStaffError(error))
    }

    const parsed = parsePosSalesListResponse(data)
    if (!parsed) {
      throw new PosStaffServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage: 'The server returned an unexpected walk-in sales list response.',
      })
    }
    return parsed
  } catch (err) {
    if (err instanceof PosStaffServiceError) throw err
    throw new PosStaffServiceError(classifyPosStaffError(err))
  }
}
