import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  ADDRESS_SELECT_COLUMNS,
  classifyAddressError,
  parseCustomerAddressList,
  parseCustomerAddressRow,
  parseDeleteAddressResponse,
} from '../utils/addressModel.ts'
import type {
  AddressLookupOutcome,
  AddressSaveOutcome,
  ClassifiedAddressError,
  CustomerAddress,
  DeleteAddressResult,
  SaveCustomerAddressRpcPayload,
} from '../utils/addressModel.ts'

export class AddressServiceError extends Error {
  readonly classified: ClassifiedAddressError

  constructor(classified: ClassifiedAddressError) {
    super(classified.userMessage)
    this.name = 'AddressServiceError'
    this.classified = classified
  }
}

export type DeleteAddressOutcome =
  | { ok: true; result: DeleteAddressResult }
  | { ok: false; error: ClassifiedAddressError }

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new Error(
      supabaseConfigError || 'Supabase client is not configured.'
    )
  }
  return supabase
}

/** Fetches all saved addresses owned by userId with explicit columns and deterministic ordering. */
export async function fetchCustomerAddresses(
  userId: string
): Promise<CustomerAddress[]> {
  if (!isValidCustomerUuid(userId)) {
    return []
  }

  const normalizedId = userId.trim().toLowerCase()

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client
      .from('addresses')
      .select(ADDRESS_SELECT_COLUMNS)
      .eq('user_id', normalizedId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })

    if (error) {
      throw new AddressServiceError(classifyAddressError(error))
    }

    return parseCustomerAddressList(data, normalizedId)
  } catch (err) {
    if (err instanceof AddressServiceError) {
      throw err
    }
    throw new AddressServiceError(classifyAddressError(err))
  }
}

/** Re-reads a single owned address by UUID (used to resolve uncertain create timeouts). */
export async function fetchCustomerAddressById(
  userId: string,
  addressId: string
): Promise<AddressLookupOutcome> {
  if (!isValidCustomerUuid(userId) || !isValidCustomerUuid(addressId)) {
    return {
      ok: false,
      error: classifyAddressError({ code: 'GFH_INVALID_ADDRESS_ID' }),
    }
  }

  const normalizedUserId = userId.trim().toLowerCase()
  const normalizedAddressId = addressId.trim().toLowerCase()

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client
      .from('addresses')
      .select(ADDRESS_SELECT_COLUMNS)
      .eq('id', normalizedAddressId)
      .eq('user_id', normalizedUserId)
      .maybeSingle()

    if (error) {
      return { ok: false, error: classifyAddressError(error) }
    }

    if (data === null || data === undefined) {
      return { ok: true, address: null }
    }

    const parsed = parseCustomerAddressRow(data, normalizedUserId)
    if (!parsed) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ADDRESS_ROW',
          kind: 'uncertain',
          isUncertain: true,
          userMessage:
            'The server returned an unexpected address record. Please refresh your addresses and try again.',
        },
      }
    }

    return { ok: true, address: parsed }
  } catch (err) {
    return { ok: false, error: classifyAddressError(err) }
  }
}

/** Creates or updates a saved address exclusively via the save_customer_address RPC. */
export async function saveCustomerAddress(
  userId: string,
  payload: SaveCustomerAddressRpcPayload
): Promise<AddressSaveOutcome> {
  if (!isValidCustomerUuid(userId)) {
    return {
      ok: false,
      error: classifyAddressError({ code: 'GFH_CUSTOMER_REQUIRED' }),
    }
  }

  if (!isValidCustomerUuid(payload.p_address_id)) {
    return {
      ok: false,
      error: classifyAddressError({ code: 'GFH_INVALID_ADDRESS_ID' }),
    }
  }

  const normalizedUserId = userId.trim().toLowerCase()

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('save_customer_address', payload)

    if (error) {
      return { ok: false, error: classifyAddressError(error) }
    }

    const parsed = parseCustomerAddressRow(data, normalizedUserId)
    if (!parsed) {
      return {
        ok: false,
        error: {
          code: 'INVALID_SAVE_ADDRESS_RESPONSE',
          kind: 'uncertain',
          isUncertain: true,
          userMessage:
            'We could not verify the saved address response from the server. Please retry to confirm.',
        },
      }
    }

    return { ok: true, address: parsed }
  } catch (err) {
    return { ok: false, error: classifyAddressError(err) }
  }
}

/** Atomically sets an owned saved address as the customer's sole default via RPC. */
export async function setCustomerDefaultAddress(
  userId: string,
  addressId: string
): Promise<AddressSaveOutcome> {
  if (!isValidCustomerUuid(userId)) {
    return {
      ok: false,
      error: classifyAddressError({ code: 'GFH_CUSTOMER_REQUIRED' }),
    }
  }

  if (!isValidCustomerUuid(addressId)) {
    return {
      ok: false,
      error: classifyAddressError({ code: 'GFH_INVALID_ADDRESS_ID' }),
    }
  }

  const normalizedUserId = userId.trim().toLowerCase()
  const normalizedAddressId = addressId.trim().toLowerCase()

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('set_customer_default_address', {
      p_address_id: normalizedAddressId,
    })

    if (error) {
      return { ok: false, error: classifyAddressError(error) }
    }

    const parsed = parseCustomerAddressRow(data, normalizedUserId)
    if (!parsed) {
      return {
        ok: false,
        error: {
          code: 'INVALID_DEFAULT_ADDRESS_RESPONSE',
          kind: 'uncertain',
          isUncertain: true,
          userMessage:
            'We could not verify your default address update. Please refresh and try again.',
        },
      }
    }

    return { ok: true, address: parsed }
  } catch (err) {
    return { ok: false, error: classifyAddressError(err) }
  }
}

/** Deletes an owned saved address exclusively via the delete_customer_address RPC. */
export async function deleteCustomerAddress(
  addressId: string
): Promise<DeleteAddressOutcome> {
  if (!isValidCustomerUuid(addressId)) {
    return {
      ok: false,
      error: classifyAddressError({ code: 'GFH_INVALID_ADDRESS_ID' }),
    }
  }

  const normalizedAddressId = addressId.trim().toLowerCase()

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('delete_customer_address', {
      p_address_id: normalizedAddressId,
    })

    if (error) {
      return { ok: false, error: classifyAddressError(error) }
    }

    const parsed = parseDeleteAddressResponse(data)
    if (!parsed) {
      return {
        ok: false,
        error: {
          code: 'INVALID_DELETE_ADDRESS_RESPONSE',
          kind: 'uncertain',
          isUncertain: true,
          userMessage:
            'We could not verify whether that address was deleted. Please refresh your address list.',
        },
      }
    }

    return { ok: true, result: parsed }
  } catch (err) {
    return { ok: false, error: classifyAddressError(err) }
  }
}
