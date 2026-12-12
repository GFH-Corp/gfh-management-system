export type AuthErrorKind =
  | 'invalid_credentials'
  | 'unverified'
  | 'expired_otp'
  | 'rate_limit'
  | 'already_registered'
  | 'weak_password'
  | 'network'
  | 'unknown'

type ErrorLike = {
  message?: string
  code?: string
  status?: number
  name?: string
}

export function classifyAuthError(error: unknown): AuthErrorKind {
  const e = (error ?? {}) as ErrorLike
  const code = (e.code || '').toLowerCase()
  const message = (e.message || '').toLowerCase()

  if (
    e.status === 429 ||
    code.includes('rate_limit') ||
    message.includes('rate limit') ||
    message.includes('too many requests') ||
    message.includes('only request this after')
  ) {
    return 'rate_limit'
  }
  if (code === 'email_not_confirmed' || message.includes('not confirmed')) {
    return 'unverified'
  }
  if (code === 'invalid_credentials' || message.includes('invalid login')) {
    return 'invalid_credentials'
  }
  if (
    code === 'otp_expired' ||
    message.includes('expired') ||
    message.includes('invalid') && message.includes('token')
  ) {
    return 'expired_otp'
  }
  if (code === 'user_already_exists' || message.includes('already registered')) {
    return 'already_registered'
  }
  if (code === 'weak_password' || message.includes('password should')) {
    return 'weak_password'
  }
  if (
    e.name === 'AuthRetryableFetchError' ||
    message.includes('failed to fetch') ||
    message.includes('network')
  ) {
    return 'network'
  }
  return 'unknown'
}

export function authErrorMessage(error: unknown): string {
  switch (classifyAuthError(error)) {
    case 'rate_limit':
      return 'Too many attempts. Please wait a minute before trying again.'
    case 'unverified':
      return 'Your email address is not verified yet. Please verify your email to continue.'
    case 'invalid_credentials':
      return 'Incorrect email or password. Please try again.'
    case 'expired_otp':
      return 'This verification code is invalid or has expired. Please request a new code.'
    case 'already_registered':
      return 'An account with this email address already exists. Please sign in instead.'
    case 'weak_password':
      return 'Password is too weak. Please choose a stronger password.'
    case 'network':
      return 'Unable to reach the server. Please check your connection and try again.'
    default:
      return 'Something went wrong. Please try again.'
  }
}
