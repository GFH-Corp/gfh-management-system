import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { isValidCustomerUuid } from '../utils/cartStorage.ts'
import {
  classifyOrderError,
  mapOrderRowToCustomerOrder,
  parseCustomerOrderResponse,
  parseOrderByRequestResponse,
} from '../utils/orderModel.ts'
import type {
  ClassifiedOrderError,
  CustomerOrder,
  PlaceOrderRpcPayload,
} from '../utils/orderModel.ts'
import { isRecord } from '../utils/storage'

export type OrderMutationResult =
  | { ok: true; order: CustomerOrder }
  | { ok: false; error: ClassifiedOrderError }

export type OrderByRequestLookupResult =
  | { ok: true; found: false }
  | { ok: true; found: true; order: CustomerOrder }
  | { ok: false; error: ClassifiedOrderError }

export type OrderFetchResult =
  | { ok: true; order: CustomerOrder }
  | { ok: false; notFound: boolean; message: string }

function requireConfiguredSupabase() {
  if (!supabase) {
    throw new Error(
      supabaseConfigError || 'Supabase client is not configured.'
    )
  }
  return supabase
}

export async function placeCustomerOrder(
  payload: PlaceOrderRpcPayload,
  expectedCustomerId: string
): Promise<OrderMutationResult> {
  if (!isValidCustomerUuid(expectedCustomerId)) {
    return {
      ok: false,
      error: classifyOrderError({ code: 'GFH_CUSTOMER_REQUIRED' }),
    }
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('place_customer_order', payload)
    if (error) {
      return { ok: false, error: classifyOrderError(error) }
    }

    const parsed = parseCustomerOrderResponse(data, expectedCustomerId)
    if (!parsed) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ORDER_RESPONSE',
          disposition: 'preserve_retry',
          userMessage:
            'The server returned an unexpected order response. Your attempt was preserved so you can safely check your order status.',
        },
      }
    }

    return { ok: true, order: parsed }
  } catch (err) {
    return { ok: false, error: classifyOrderError(err) }
  }
}

export async function getCustomerOrder(
  orderId: string,
  expectedCustomerId: string
): Promise<OrderFetchResult> {
  if (!isValidCustomerUuid(orderId) || !isValidCustomerUuid(expectedCustomerId)) {
    return {
      ok: false,
      notFound: true,
      message: 'We could not find that order under your account.',
    }
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('get_customer_order', {
      p_order_id: orderId.trim().toLowerCase(),
    })

    if (error) {
      const classified = classifyOrderError(error)
      return {
        ok: false,
        notFound: classified.code === 'GFH_ORDER_NOT_FOUND',
        message: classified.userMessage,
      }
    }

    const parsed = parseCustomerOrderResponse(data, expectedCustomerId)
    if (!parsed) {
      return {
        ok: false,
        notFound: true,
        message: 'We could not find that order under your account.',
      }
    }

    return { ok: true, order: parsed }
  } catch (err) {
    const classified = classifyOrderError(err)
    return {
      ok: false,
      notFound: false,
      message: classified.userMessage,
    }
  }
}

export async function getCustomerOrderByRequest(
  requestId: string,
  expectedCustomerId: string
): Promise<OrderByRequestLookupResult> {
  if (
    !isValidCustomerUuid(requestId) ||
    !isValidCustomerUuid(expectedCustomerId)
  ) {
    return {
      ok: false,
      error: classifyOrderError({ code: 'GFH_INVALID_REQUEST_ID' }),
    }
  }

  try {
    const client = requireConfiguredSupabase()
    const { data, error } = await client.rpc('get_customer_order_by_request', {
      p_request_id: requestId.trim().toLowerCase(),
    })

    if (error) {
      return { ok: false, error: classifyOrderError(error) }
    }

    const parsed = parseOrderByRequestResponse(data, expectedCustomerId)
    if (!parsed) {
      return {
        ok: false,
        error: classifyOrderError(new Error('Invalid order lookup response.')),
      }
    }

    return { ok: true, ...parsed }
  } catch (err) {
    return { ok: false, error: classifyOrderError(err) }
  }
}

export async function fetchCustomerOrders(
  customerId: string
): Promise<CustomerOrder[]> {
  if (!isValidCustomerUuid(customerId)) return []

  const client = requireConfiguredSupabase()
  const normalizedId = customerId.trim().toLowerCase()

  const { data: orderRows, error: ordersError } = await client
    .from('orders')
    .select('*')
    .eq('customer_id', normalizedId)
    .order('created_at', { ascending: false })

  if (ordersError) {
    throw new Error(
      ordersError.message || 'Unable to load your order history.'
    )
  }

  const rows = Array.isArray(orderRows) ? orderRows : []
  const orderIds = rows
    .map((row) =>
      isRecord(row) && typeof row.id === 'string'
        ? row.id.trim().toLowerCase()
        : ''
    )
    .filter((id) => isValidCustomerUuid(id))

  if (orderIds.length === 0) return []

  const [itemsResult, historyResult] = await Promise.all([
    client
      .from('order_items')
      .select('*')
      .in('order_id', orderIds)
      .order('created_at', { ascending: true }),
    client
      .from('order_status_history')
      .select('*')
      .in('order_id', orderIds)
      .order('created_at', { ascending: true }),
  ])

  if (itemsResult.error) {
    throw new Error(
      itemsResult.error.message || 'Unable to load order items.'
    )
  }

  if (historyResult.error) {
    throw new Error(
      historyResult.error.message || 'Unable to load order status history.'
    )
  }

  const allItems = Array.isArray(itemsResult.data) ? itemsResult.data : []
  const allHistory = Array.isArray(historyResult.data)
    ? historyResult.data
    : []

  const orders: CustomerOrder[] = []
  for (const row of rows) {
    const mapped = mapOrderRowToCustomerOrder(
      row,
      allItems,
      allHistory,
      normalizedId
    )
    if (mapped) {
      orders.push(mapped)
    }
  }

  return orders
}
