import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyFulfillmentError,
  parseAdminFulfillmentOverview,
  parseAdvanceOrderFulfillmentResponse,
  parseOrderFulfillmentState,
} from '../utils/orderFulfillmentModel.ts'
import type {
  AdminFulfillmentOverview,
  AdvanceOrderFulfillmentParams,
  AdvanceOrderFulfillmentResponse,
  ClassifiedFulfillmentError,
  OrderFulfillmentState,
} from '../utils/orderFulfillmentModel.ts'

export class OrderFulfillmentServiceError extends Error {
  readonly classified: ClassifiedFulfillmentError

  constructor(classified: ClassifiedFulfillmentError) {
    super(classified.userMessage)
    this.name = 'OrderFulfillmentServiceError'
    this.classified = classified
  }
}

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new OrderFulfillmentServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage:
        supabaseConfigError || 'Supabase client is not configured.',
    })
  }
  return supabase
}

/** Reads Phase 6.3 fulfillment, in-transit stock, sale, payment, and action state via get_order_fulfillment. */
export async function fetchOrderFulfillment(
  orderId: string
): Promise<OrderFulfillmentState> {
  if (!isValidCustomerUuid(orderId)) {
    throw new OrderFulfillmentServiceError(
      classifyFulfillmentError({ code: 'GFH_ORDER_NOT_FOUND' })
    )
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('get_order_fulfillment', {
      p_order_id: orderId.trim().toLowerCase(),
    })

    if (error) {
      throw new OrderFulfillmentServiceError(classifyFulfillmentError(error))
    }

    const parsed = parseOrderFulfillmentState(data)
    if (!parsed) {
      throw new OrderFulfillmentServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'The server returned an unexpected order fulfillment response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof OrderFulfillmentServiceError) throw err
    throw new OrderFulfillmentServiceError(classifyFulfillmentError(err))
  }
}

/** Executes an atomic Phase 6.3 fulfillment action via advance_order_fulfillment. */
export async function advanceOrderFulfillment(
  params: AdvanceOrderFulfillmentParams
): Promise<AdvanceOrderFulfillmentResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc(
      'advance_order_fulfillment',
      params
    )

    if (error) {
      throw new OrderFulfillmentServiceError(classifyFulfillmentError(error))
    }

    const parsed = parseAdvanceOrderFulfillmentResponse(data)
    if (!parsed) {
      throw new OrderFulfillmentServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the fulfillment response. Please refresh order state before retrying.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof OrderFulfillmentServiceError) throw err
    throw new OrderFulfillmentServiceError(classifyFulfillmentError(err))
  }
}

/** Reads live in-transit inventory and delivery exception counts via admin_fulfillment_overview. */
export async function fetchAdminFulfillmentOverview(): Promise<AdminFulfillmentOverview> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('admin_fulfillment_overview')

    if (error) {
      throw new OrderFulfillmentServiceError(classifyFulfillmentError(error))
    }

    const parsed = parseAdminFulfillmentOverview(data)
    if (!parsed) {
      throw new OrderFulfillmentServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'The server returned an unexpected live fulfillment overview response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof OrderFulfillmentServiceError) throw err
    throw new OrderFulfillmentServiceError(classifyFulfillmentError(err))
  }
}
