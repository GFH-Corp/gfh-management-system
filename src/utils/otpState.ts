import {
  normalizeEmail,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from './storage'

// Non-sensitive verification progress (email + send timestamp). Passwords and
// tokens are never stored here.

// Must match "Email OTP Length" in Supabase Auth settings (default 6).
// Override with VITE_SUPABASE_OTP_LENGTH if the dashboard value differs.
function readOtpLength(): number {
  const parsed = Number.parseInt(
    String(import.meta.env.VITE_SUPABASE_OTP_LENGTH ?? ''),
    10
  )
  return Number.isInteger(parsed) && parsed >= 6 && parsed <= 10 ? parsed : 6
}

export const OTP_LENGTH = readOtpLength()
export const OTP_RESEND_COOLDOWN_SECONDS = 60
export const OTP_EXPIRY_SECONDS = 10 * 60

const PENDING_EMAIL_KEY = 'gfh-pending-verification-email'
const OTP_SENT_PREFIX = 'gfh-otp-sent-at-'

export function setPendingVerificationEmail(email: string): void {
  safeStorageSet('session', PENDING_EMAIL_KEY, normalizeEmail(email))
}

export function getPendingVerificationEmail(): string {
  return safeStorageGet('session', PENDING_EMAIL_KEY) || ''
}

export function clearPendingVerification(email?: string): void {
  safeStorageRemove('session', PENDING_EMAIL_KEY)
  if (email) safeStorageRemove('session', OTP_SENT_PREFIX + normalizeEmail(email))
}

export function markOtpSent(email: string): void {
  safeStorageSet(
    'session',
    OTP_SENT_PREFIX + normalizeEmail(email),
    String(Date.now())
  )
}

export function getOtpSentAt(email: string): number | null {
  const raw = safeStorageGet('session', OTP_SENT_PREFIX + normalizeEmail(email))
  const value = raw ? Number(raw) : NaN
  return Number.isFinite(value) ? value : null
}

export function secondsSinceOtpSent(email: string): number | null {
  const sentAt = getOtpSentAt(email)
  return sentAt === null ? null : Math.floor((Date.now() - sentAt) / 1000)
}
