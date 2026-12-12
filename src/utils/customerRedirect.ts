export const DEFAULT_CUSTOMER_ROUTE = '/products'

const ALLOWED_PRODUCT_DETAIL_REGEX = /^\/products\/[^/]+$/

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

/**
 * Validates that a post-auth destination is an allowed internal customer route.
 * Rejects external URLs, protocol-relative URLs, backslashes, admin/employee
 * routes, the guest home page, and auth/recovery routes that could loop.
 */
export function sanitizeCustomerDestination(
  candidate: unknown,
  fallback: string = DEFAULT_CUSTOMER_ROUTE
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

  if (
    pathname === '/' ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/verify-email' ||
    pathname === '/forgot-password' ||
    pathname === '/verify-reset-code' ||
    pathname === '/reset-password' ||
    pathname === '/auth' ||
    pathname.startsWith('/auth/')
  ) {
    return fallback
  }

  const isAllowed =
    pathname === '/products' ||
    ALLOWED_PRODUCT_DETAIL_REGEX.test(pathname) ||
    pathname === '/cart' ||
    pathname === '/account' ||
    pathname === '/checkout' ||
    pathname === '/order-confirmation'

  return isAllowed ? `${pathname}${suffix}` : fallback
}

export type PostAuthRoute = {
  to: string
  state?: { from: string }
}

/**
 * Resolves the next route after a customer authenticates, gating incomplete
 * profiles through /auth/complete-profile while preserving their intended target.
 */
export function resolveCustomerPostAuthRoute(
  profileComplete: boolean,
  intendedDestination: unknown
): PostAuthRoute {
  const safeDestination = sanitizeCustomerDestination(
    intendedDestination,
    DEFAULT_CUSTOMER_ROUTE
  )

  if (!profileComplete) {
    return {
      to: '/auth/complete-profile',
      state: { from: safeDestination },
    }
  }

  return { to: safeDestination }
}
