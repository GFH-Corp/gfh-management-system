import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyWorkflowError,
  parseAdvanceOrderWorkflowResponse,
  parseOrderWorkflowState,
} from '../utils/orderWorkflowModel.ts'
import type {
  AdvanceOrderWorkflowParams,
  AdvanceOrderWorkflowResponse,
  ClassifiedWorkflowError,
  OrderWorkflowState,
} from '../utils/orderWorkflowModel.ts'

export class OrderWorkflowServiceError extends Error {
  readonly classified: ClassifiedWorkflowError

  constructor(classified: ClassifiedWorkflowError) {
    super(classified.userMessage)
    this.name = 'OrderWorkflowServiceError'
    this.classified = classified
  }
}

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new OrderWorkflowServiceError({
      code: 'NETWORK_UNCERTAIN',
      isUncertain: true,
      userMessage:
        supabaseConfigError || 'Supabase client is not configured.',
    })
  }
  return supabase
}

/** Reads authoritative workflow state, active quotation, and allowed actions via get_order_workflow. */
export async function fetchOrderWorkflow(
  orderId: string
): Promise<OrderWorkflowState> {
  if (!isValidCustomerUuid(orderId)) {
    throw new OrderWorkflowServiceError(
      classifyWorkflowError({ code: 'GFH_ORDER_NOT_FOUND' })
    )
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('get_order_workflow', {
      p_order_id: orderId.trim().toLowerCase(),
    })

    if (error) {
      throw new OrderWorkflowServiceError(classifyWorkflowError(error))
    }

    const parsed = parseOrderWorkflowState(data)
    if (!parsed) {
      throw new OrderWorkflowServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'The server returned an unexpected order workflow response.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof OrderWorkflowServiceError) throw err
    throw new OrderWorkflowServiceError(classifyWorkflowError(err))
  }
}

/** Executes a single idempotent order workflow transition via advance_order_workflow. */
export async function advanceOrderWorkflow(
  params: AdvanceOrderWorkflowParams
): Promise<AdvanceOrderWorkflowResponse> {
  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('advance_order_workflow', params)

    if (error) {
      throw new OrderWorkflowServiceError(classifyWorkflowError(error))
    }

    const parsed = parseAdvanceOrderWorkflowResponse(data)
    if (!parsed) {
      throw new OrderWorkflowServiceError({
        code: 'INVALID_RESPONSE',
        isUncertain: true,
        userMessage:
          'We could not verify the workflow response. Please refresh order status before retrying.',
      })
    }

    return parsed
  } catch (err) {
    if (err instanceof OrderWorkflowServiceError) throw err
    throw new OrderWorkflowServiceError(classifyWorkflowError(err))
  }
}
