import { isRecord } from './storage.ts'

export type RoleEvaluation = 'customer' | 'admin' | 'staff' | 'denied' | 'error'

export type EmployeePermission =
  | 'admin_portal'
  | 'pos_sell'
  | 'pos_all_receipts'
  | 'pos_own_receipts'
  | 'staff_manage'

export type AdminAuthErrorReason =
  | 'session_rejected'
  | 'access_denied'
  | 'staff_inactive'

export type AdminAuthRejectionAction =
  | 'preserve_session'
  | 'refresh_once'
  | 'force_reauth'

export type AdminAccount = {
  id: string
  email: string
  firstName: string
  lastName: string
  displayName: string
  role: 'admin'
}

export type StaffAccount = {
  id: string
  email: string
  displayName: string
  staffId: string
  role: 'staff'
  permissions: EmployeePermission[]
}

export type EmployeeAccessSnapshot = {
  user_id: string
  role: 'admin' | 'staff'
  display_name: string
  staff_id: string | null
  permissions: EmployeePermission[]
}

export type AdminResolution =
  | { status: 'ok'; admin: AdminAccount }
  | { status: 'none' }
  | { status: 'denied'; reason: 'not_admin' | 'unverified' }
  | { status: 'error' }

export type StaffResolution =
  | { status: 'ok'; staff: StaffAccount }
  | { status: 'none' }
  | { status: 'denied'; reason: 'not_staff' | 'inactive' | 'unverified' }
  | { status: 'error' }

export const DEFAULT_ADMIN_ROUTE = '/admin/dashboard'
export const DEFAULT_STAFF_ROUTE = '/staff/pos'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ALLOWED_STATIC_ADMIN_PATHS = new Set([
  '/admin',
  '/admin/dashboard',
  '/admin/orders',
  '/admin/products',
  '/admin/inventory',
  '/admin/purchasing',
  '/admin/suppliers',
  '/admin/pos/receipts',
  '/admin/sales',
  '/admin/customers',
  '/admin/reports',
  '/admin/staff',
  '/admin/activity-logs',
  '/admin/settings',
])

const ALLOWED_STATIC_STAFF_PATHS = new Set([
  '/staff',
  '/staff/pos',
  '/staff/receipts',
])

const ORDER_DETAIL_PATH_REGEX = /^\/admin\/orders\/([^/]+)$/
const PRODUCT_DETAIL_PATH_REGEX = /^\/admin\/products\/([^/]+)$/
const INVENTORY_BATCH_PATH_REGEX = /^\/admin\/inventory\/([^/]+)$/
const PURCHASE_DETAIL_PATH_REGEX = /^\/admin\/purchasing\/([^/]+)$/
const PURCHASE_EDIT_PATH_REGEX = /^\/admin\/purchasing\/([^/]+)\/edit$/
const ADMIN_POS_RECEIPT_PATH_REGEX = /^\/admin\/pos\/receipts\/([^/]+)$/
const ADMIN_SALE_DETAIL_PATH_REGEX = /^\/admin\/sales\/([^/]+)$/
const ADMIN_CUSTOMER_DETAIL_PATH_REGEX = /^\/admin\/customers\/([^/]+)$/
const STAFF_RECEIPT_PATH_REGEX = /^\/staff\/receipts\/([^/]+)$/

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) {
      return true
    }
  }
  return false
}

/**
 * Evaluates rows from user_roles strictly from database rows.
 * Only homogeneous 'admin' grants admin access, only homogeneous 'customer' grants customer access,
 * and any 'staff', empty, mixed, or malformed role set is rejected from both.
 */
export function evaluateAccountRoles(rows: unknown): RoleEvaluation {
  if (!Array.isArray(rows)) return 'error'
  if (rows.length === 0) return 'denied'

  const roles: string[] = []
  for (const row of rows) {
    if (!isRecord(row) || typeof row.role !== 'string') {
      return 'denied'
    }
    const role = row.role.trim()
    if (!role) {
      return 'denied'
    }
    roles.push(role)
  }

  if (roles.every((role) => role === 'admin')) {
    return 'admin'
  }
  if (roles.every((role) => role === 'customer')) {
    return 'customer'
  }
  if (roles.some((role) => role === 'staff')) {
    return 'staff'
  }
  return 'denied'
}

/** Builds a clean display name for the administrator header without trusting client role claims. */
export function buildAdminDisplayName(
  firstName: string,
  lastName: string,
  email: string
): string {
  const full = `${firstName.trim()} ${lastName.trim()}`.trim()
  return full || email.trim() || 'Administrator'
}

/**
 * Validates that a post-login administrator redirect targets an internal admin route
 * and never loops to /admin/login or escapes to external/customer routes.
 */
export function sanitizeAdminDestination(
  candidate: unknown,
  fallback: string = DEFAULT_ADMIN_ROUTE
): string {
  if (typeof candidate !== 'string') return fallback

  const trimmed = candidate.trim()
  if (
    !trimmed ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    hasControlCharacter(trimmed)
  ) {
    return fallback
  }

  const queryIndex = trimmed.indexOf('?')
  const hashIndex = trimmed.indexOf('#')
  const suffixStart =
    queryIndex === -1
      ? hashIndex
      : hashIndex === -1
        ? queryIndex
        : Math.min(queryIndex, hashIndex)

  const rawPath = suffixStart === -1 ? trimmed : trimmed.slice(0, suffixStart)
  const suffix = suffixStart === -1 ? '' : trimmed.slice(suffixStart)
  const pathname =
    rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath

  if (pathname === '/admin/login') {
    return fallback
  }

  if (pathname === '/admin') {
    return DEFAULT_ADMIN_ROUTE
  }

  if (ALLOWED_STATIC_ADMIN_PATHS.has(pathname)) {
    return `${pathname}${suffix}`
  }

  const orderMatch = ORDER_DETAIL_PATH_REGEX.exec(pathname)
  if (orderMatch && UUID_REGEX.test(orderMatch[1])) {
    return `/admin/orders/${orderMatch[1].toLowerCase()}${suffix}`
  }

  if (pathname === '/admin/products/new') {
    return `/admin/products/new${suffix}`
  }

  const productMatch = PRODUCT_DETAIL_PATH_REGEX.exec(pathname)
  if (productMatch && UUID_REGEX.test(productMatch[1])) {
    return `/admin/products/${productMatch[1].toLowerCase()}${suffix}`
  }

  const inventoryMatch = INVENTORY_BATCH_PATH_REGEX.exec(pathname)
  if (inventoryMatch && UUID_REGEX.test(inventoryMatch[1])) {
    return `/admin/inventory/${inventoryMatch[1].toLowerCase()}${suffix}`
  }

  if (pathname === '/admin/purchasing/new') {
    return `/admin/purchasing/new${suffix}`
  }

  const purchaseEditMatch = PURCHASE_EDIT_PATH_REGEX.exec(pathname)
  if (purchaseEditMatch && UUID_REGEX.test(purchaseEditMatch[1])) {
    return `/admin/purchasing/${purchaseEditMatch[1].toLowerCase()}/edit${suffix}`
  }

  const purchaseMatch = PURCHASE_DETAIL_PATH_REGEX.exec(pathname)
  if (purchaseMatch && UUID_REGEX.test(purchaseMatch[1])) {
    return `/admin/purchasing/${purchaseMatch[1].toLowerCase()}${suffix}`
  }

  const posReceiptMatch = ADMIN_POS_RECEIPT_PATH_REGEX.exec(pathname)
  if (posReceiptMatch && UUID_REGEX.test(posReceiptMatch[1])) {
    return `/admin/pos/receipts/${posReceiptMatch[1].toLowerCase()}${suffix}`
  }

  const saleMatch = ADMIN_SALE_DETAIL_PATH_REGEX.exec(pathname)
  if (saleMatch && UUID_REGEX.test(saleMatch[1])) {
    return `/admin/sales/${saleMatch[1].toLowerCase()}${suffix}`
  }

  const customerMatch = ADMIN_CUSTOMER_DETAIL_PATH_REGEX.exec(pathname)
  if (customerMatch && UUID_REGEX.test(customerMatch[1])) {
    return `/admin/customers/${customerMatch[1].toLowerCase()}${suffix}`
  }

  return fallback
}

/**
 * Validates that a post-login staff portal redirect targets an internal /staff workspace route
 * and never loops to /staff/login, /staff/register, admin routes, or external URLs.
 */
export function sanitizeStaffDestination(
  candidate: unknown,
  fallback: string = DEFAULT_STAFF_ROUTE
): string {
  if (typeof candidate !== 'string') return fallback

  const trimmed = candidate.trim()
  if (
    !trimmed ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    hasControlCharacter(trimmed)
  ) {
    return fallback
  }

  const queryIndex = trimmed.indexOf('?')
  const hashIndex = trimmed.indexOf('#')
  const suffixStart =
    queryIndex === -1
      ? hashIndex
      : hashIndex === -1
        ? queryIndex
        : Math.min(queryIndex, hashIndex)

  const rawPath = suffixStart === -1 ? trimmed : trimmed.slice(0, suffixStart)
  const suffix = suffixStart === -1 ? '' : trimmed.slice(suffixStart)
  const pathname =
    rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath

  if (pathname === '/staff/login' || pathname === '/staff/register') {
    return fallback
  }

  if (pathname === '/staff') {
    return DEFAULT_STAFF_ROUTE
  }

  if (ALLOWED_STATIC_STAFF_PATHS.has(pathname)) {
    return `${pathname}${suffix}`
  }

  const receiptMatch = STAFF_RECEIPT_PATH_REGEX.exec(pathname)
  if (receiptMatch && UUID_REGEX.test(receiptMatch[1])) {
    return `/staff/receipts/${receiptMatch[1].toLowerCase()}${suffix}`
  }

  return fallback
}

const VALID_EMPLOYEE_PERMISSIONS = new Set<EmployeePermission>([
  'admin_portal',
  'pos_sell',
  'pos_all_receipts',
  'pos_own_receipts',
  'staff_manage',
])

/** Parses the authoritative employee_access() RPC payload. */
export function parseEmployeeAccessResponse(
  raw: unknown
): EmployeeAccessSnapshot | null {
  const row = Array.isArray(raw)
    ? raw.length === 1 && isRecord(raw[0])
      ? raw[0]
      : null
    : isRecord(raw)
      ? raw
      : null
  if (!row) return null

  const user_id =
    typeof row.user_id === 'string' ? row.user_id.trim().toLowerCase() : ''
  const role = row.role === 'admin' || row.role === 'staff' ? row.role : null
  const display_name =
    typeof row.display_name === 'string' ? row.display_name.trim() : ''
  const rawStaffId =
    row.staff_id === null || row.staff_id === undefined
      ? null
      : typeof row.staff_id === 'string'
        ? row.staff_id.trim().toLowerCase()
        : 'invalid'

  if (
    !UUID_REGEX.test(user_id) ||
    !role ||
    !display_name ||
    rawStaffId === 'invalid' ||
    (rawStaffId !== null && !UUID_REGEX.test(rawStaffId)) ||
    !Array.isArray(row.permissions)
  ) {
    return null
  }

  const permissions: EmployeePermission[] = []
  for (const perm of row.permissions) {
    if (
      typeof perm === 'string' &&
      VALID_EMPLOYEE_PERMISSIONS.has(perm as EmployeePermission) &&
      !permissions.includes(perm as EmployeePermission)
    ) {
      permissions.push(perm as EmployeePermission)
    }
  }

  if (role === 'staff' && !rawStaffId) {
    return null
  }

  return {
    user_id,
    role,
    display_name,
    staff_id: rawStaffId,
    permissions,
  }
}

/**
 * Classifies a role/profile/user lookup error as either genuinely invalid auth (requiring re-auth)
 * or a transient network/gateway failure (should not silently wipe a verified active session).
 */
export function classifyRoleLookupError(
  error: unknown
): 'auth_invalid' | 'transient' {
  const errObj = isRecord(error) ? error : {}
  const status =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
        ? errObj.statusCode
        : null
  const code = typeof errObj.code === 'string' ? errObj.code.trim().toUpperCase() : ''
  const message =
    typeof errObj.message === 'string'
      ? errObj.message.toLowerCase()
      : error instanceof Error
        ? error.message.toLowerCase()
        : ''

  if (
    status === 401 ||
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    code === 'GFH_AUTH_REQUIRED' ||
    code === 'GFH_STAFF_INACTIVE' ||
    message.includes('gfh_auth_required') ||
    message.includes('gfh_staff_inactive') ||
    message.includes('jwt') ||
    message.includes('token') ||
    message.includes('expired') ||
    message.includes('invalid claim') ||
    message.includes('session_not_found') ||
    message.includes('session from session_id claim') ||
    message.includes('auth session missing') ||
    message.includes('user_not_found') ||
    message.includes('not authenticated') ||
    (status === 403 &&
      (message.includes('session') ||
        message.includes('auth') ||
        message.includes('forbidden')))
  ) {
    return 'auth_invalid'
  }

  return 'transient'
}

/**
 * Decides whether a verified employee session should be preserved, refreshed once,
 * or cleared for re-authentication when checking server auth state.
 * Never preserves a cached session after an RPC explicitly returned GFH_AUTH_REQUIRED or GFH_STAFF_INACTIVE,
 * and never triggers repeated refresh loops for the same rejected token.
 */
export function resolveAdminAuthRejection(params: {
  reason?: AdminAuthErrorReason
  serverUserCheck: 'ok' | 'auth_invalid' | 'transient'
  refreshAlreadyAttempted: boolean
}): AdminAuthRejectionAction {
  if (
    params.reason === 'access_denied' ||
    params.reason === 'staff_inactive' ||
    params.serverUserCheck === 'auth_invalid'
  ) {
    return 'force_reauth'
  }

  if (params.reason === 'session_rejected') {
    if (params.serverUserCheck === 'ok' && !params.refreshAlreadyAttempted) {
      return 'refresh_once'
    }
    return 'force_reauth'
  }

  return 'preserve_session'
}

/** Maps a classified RPC/auth error code into the shared employee re-authentication reason. */
export function getAdminAuthErrorReason(
  code: string | null | undefined
): AdminAuthErrorReason {
  if (code === 'GFH_AUTH_REQUIRED') return 'session_rejected'
  if (code === 'GFH_STAFF_INACTIVE') return 'staff_inactive'
  return 'access_denied'
}

/**
 * Preserves an already-verified identity ONLY when a transient network error occurs
 * for the exact same active user ID. Never grants access for anonymous users,
 * signed-out sessions, or account switches.
 */
export function shouldPreserveIdentityOnTransientError(
  currentUserId: string | null,
  sessionUserId: string | null
): boolean {
  if (!currentUserId || !sessionUserId) return false
  return currentUserId.trim().toLowerCase() === sessionUserId.trim().toLowerCase()
}

/**
 * On passive session restoration, neither legitimate portal role ('customer', 'admin', or 'staff')
 * should be signed out just because another portal is inspecting auth state.
 */
export function shouldSignOutOnPassiveSession(roleEval: RoleEvaluation): boolean {
  return roleEval === 'denied'
}

/** Rejects stale or cross-account async responses in admin views. */
export function isCurrentAdminRequest(
  activeAdminId: string | null,
  requestAdminId: string,
  activeSeq: number,
  requestSeq: number
): boolean {
  if (!activeAdminId) return false
  return (
    activeAdminId.trim().toLowerCase() === requestAdminId.trim().toLowerCase() &&
    activeSeq === requestSeq
  )
}
