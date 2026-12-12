import {
  normalizeEmail,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from './storage'

// Non-sensitive password-recovery progress. Only the email, a send timestamp
// and a "verified" flag are stored; passwords and tokens never are.
//
// The "verified" flag lives in localStorage on purpose: verifyOtp() creates a
// real Supabase session (persisted by supabase-js), and while this flag exists
// that session is NOT treated as a signed-in customer. It is cleared when the
// password is changed, when recovery is restarted, or on a successful sign-in.

export const RECOVERY_RESEND_COOLDOWN_SECONDS = 60
export const RECOVERY_EXPIRY_SECONDS = 10 * 60

const RECOVERY_EMAIL_KEY = 'gfh-recovery-email'
const RECOVERY_SENT_KEY = 'gfh-recovery-sent-at'
const RECOVERY_VERIFIED_KEY = 'gfh-recovery-verified'

export function setRecoveryEmail(email: string): void {
  safeStorageSet('session', RECOVERY_EMAIL_KEY, normalizeEmail(email))
}

export function getRecoveryEmail(): string {
  return safeStorageGet('session', RECOVERY_EMAIL_KEY) || ''
}

export function markRecoveryCodeSent(): void {
  safeStorageSet('session', RECOVERY_SENT_KEY, String(Date.now()))
}

export function recoverySecondsSinceSent(): number | null {
  const raw = safeStorageGet('session', RECOVERY_SENT_KEY)
  const value = raw ? Number(raw) : NaN
  return Number.isFinite(value)
    ? Math.max(0, Math.floor((Date.now() - value) / 1000))
    : null
}

export function recoveryCooldownRemaining(): number {
  const elapsed = recoverySecondsSinceSent()
  if (elapsed === null) return 0
  return Math.max(0, RECOVERY_RESEND_COOLDOWN_SECONDS - elapsed)
}

export function markRecoveryVerified(email: string): void {
  safeStorageSet('local', RECOVERY_VERIFIED_KEY, normalizeEmail(email))
}

/** Email whose recovery code was verified, or '' when none. */
export function getVerifiedRecoveryEmail(): string {
  return safeStorageGet('local', RECOVERY_VERIFIED_KEY) || ''
}

export function isRecoveryActive(): boolean {
  return getVerifiedRecoveryEmail() !== ''
}

export function clearRecoveryState(): void {
  safeStorageRemove('session', RECOVERY_EMAIL_KEY)
  safeStorageRemove('session', RECOVERY_SENT_KEY)
  safeStorageRemove('local', RECOVERY_VERIFIED_KEY)
}
