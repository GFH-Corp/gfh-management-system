import { hasCrossTabLockSupport, isValidCustomerUuid } from './cartStorage.ts'
import type { PosCompleteSaleParams, PosCompleteSaleItemInput } from './posStaffModel.ts'
import { isRecord, safeStorageGet, safeStorageRemove, safeStorageSet } from './storage.ts'

export const POS_ATTEMPT_STORAGE_PREFIX = 'gfh-pos-attempt-user-'

export type PosAttemptState = 'submitting' | 'uncertain'

export type PersistedPosAttempt = {
  version: 1
  ownerId: string
  requestId: string
  state: PosAttemptState
  payload: PosCompleteSaleParams
  createdAt: string
  updatedAt: string
}

export function getPosAttemptKey(userId: string): string | null {
  if (!isValidCustomerUuid(userId)) return null
  return `${POS_ATTEMPT_STORAGE_PREFIX}${userId.trim().toLowerCase()}`
}

function parsePosPayload(raw: unknown): PosCompleteSaleParams | null {
  if (!isRecord(raw)) return null
  const requestId =
    typeof raw.p_request_id === 'string'
      ? raw.p_request_id.trim().toLowerCase()
      : ''
  if (!isValidCustomerUuid(requestId) || !isRecord(raw.p_data)) return null

  const data = raw.p_data
  const customer_name =
    data.customer_name === null || data.customer_name === undefined
      ? null
      : typeof data.customer_name === 'string'
        ? data.customer_name
        : null
  if (
    data.customer_name !== null &&
    data.customer_name !== undefined &&
    typeof data.customer_name !== 'string'
  ) {
    return null
  }

  const cash_received = data.cash_received
  if (
    typeof cash_received !== 'number' ||
    !Number.isFinite(cash_received) ||
    cash_received <= 0
  ) {
    return null
  }

  if (!Array.isArray(data.items) || data.items.length === 0) return null
  const items: PosCompleteSaleItemInput[] = []
  for (const item of data.items) {
    if (!isRecord(item)) return null
    const selling_unit_id =
      typeof item.selling_unit_id === 'string'
        ? item.selling_unit_id.trim().toLowerCase()
        : ''
    if (
      !isValidCustomerUuid(selling_unit_id) ||
      typeof item.quantity !== 'number' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      typeof item.expected_unit_price !== 'number' ||
      !Number.isFinite(item.expected_unit_price) ||
      item.expected_unit_price <= 0
    ) {
      return null
    }
    items.push({
      selling_unit_id,
      quantity: item.quantity,
      expected_unit_price: item.expected_unit_price,
    })
  }

  return {
    p_request_id: requestId,
    p_data: {
      customer_name,
      cash_received,
      items,
    },
  }
}

export function loadPersistedPosAttempt(
  ownerId: string | null
): PersistedPosAttempt | null {
  if (!ownerId) return null
  const key = getPosAttemptKey(ownerId)
  if (!key) return null

  const raw = safeStorageGet('local', key)
  if (!raw) return null

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== 1) return null

    const parsedOwner =
      typeof parsed.ownerId === 'string'
        ? parsed.ownerId.trim().toLowerCase()
        : ''
    const requestId =
      typeof parsed.requestId === 'string'
        ? parsed.requestId.trim().toLowerCase()
        : ''
    const state =
      parsed.state === 'submitting' || parsed.state === 'uncertain'
        ? parsed.state
        : null
    const payload = parsePosPayload(parsed.payload)

    if (
      parsedOwner !== ownerId.trim().toLowerCase() ||
      !isValidCustomerUuid(requestId) ||
      !state ||
      !payload ||
      payload.p_request_id !== requestId
    ) {
      return null
    }

    return {
      version: 1,
      ownerId: parsedOwner,
      requestId,
      state,
      payload,
      createdAt:
        typeof parsed.createdAt === 'string'
          ? parsed.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

async function withPosAttemptLock<T>(
  ownerId: string,
  fn: () => Promise<T> | T
): Promise<T> {
  const cleanId = ownerId.trim().toLowerCase()
  if (hasCrossTabLockSupport()) {
    return navigator.locks.request(`gfh-pos-lock-${cleanId}`, async () => fn())
  }
  return fn()
}

export async function persistPosAttemptLocked(
  attempt: PersistedPosAttempt
): Promise<{ ok: true; attempt: PersistedPosAttempt } | { ok: false }> {
  const key = getPosAttemptKey(attempt.ownerId)
  if (!key) return { ok: false }

  return withPosAttemptLock(attempt.ownerId, async () => {
    const existing = loadPersistedPosAttempt(attempt.ownerId)
    if (existing) {
      return { ok: true, attempt: existing }
    }
    const saved = safeStorageSet('local', key, JSON.stringify(attempt))
    return saved ? { ok: true, attempt } : { ok: false }
  })
}

export async function markPosAttemptUncertainLocked(
  ownerId: string,
  requestId: string
): Promise<void> {
  const key = getPosAttemptKey(ownerId)
  if (!key) return
  await withPosAttemptLock(ownerId, async () => {
    const current = loadPersistedPosAttempt(ownerId)
    if (!current || current.requestId !== requestId.trim().toLowerCase()) {
      return
    }
    const next: PersistedPosAttempt = {
      ...current,
      state: 'uncertain',
      updatedAt: new Date().toISOString(),
    }
    safeStorageSet('local', key, JSON.stringify(next))
  })
}

export async function clearPosAttemptLocked(
  ownerId: string,
  requestId: string
): Promise<void> {
  const key = getPosAttemptKey(ownerId)
  if (!key) return
  await withPosAttemptLock(ownerId, async () => {
    const current = loadPersistedPosAttempt(ownerId)
    if (!current || current.requestId !== requestId.trim().toLowerCase()) {
      return
    }
    safeStorageRemove('local', key)
  })
}
