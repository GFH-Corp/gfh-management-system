import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabaseClient'
import { sanitizeCustomerDestination } from './customerRedirect.ts'
import { isRecord } from './storage'

// Customer data helpers. The `profiles` table is the source of truth for
// customer information and `user_roles` for access. Google/auth metadata is
// only used to prefill empty form fields. This code never inserts into
// `profiles` and never writes to `user_roles`.

const OAUTH_NEXT_KEY = 'gfh-oauth-next'
const PHONE_PATTERN = /^\+639\d{9}$/

export type CustomerNames = { firstName: string; lastName: string }

export type CustomerProfile = {
  id: string
  firstName: string
  lastName: string
  phone: string
}

export type CustomerAccess =
  | { status: 'ok'; profile: CustomerProfile }
  | { status: 'denied' }
  | { status: 'error' }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Prefill values from auth metadata (e.g. Google). Never authoritative. */
export function namesFromUser(user: User): CustomerNames {
  const meta = isRecord(user.user_metadata) ? user.user_metadata : {}

  let firstName = text(meta.first_name) || text(meta.given_name)
  let lastName = text(meta.last_name) || text(meta.family_name)

  if (!firstName && !lastName) {
    const parts = (text(meta.full_name) || text(meta.name))
      .split(/\s+/)
      .filter(Boolean)
    firstName = parts[0] || ''
    lastName = parts.slice(1).join(' ')
  }

  return { firstName, lastName }
}

export function isValidStoredPhone(phone: string): boolean {
  return PHONE_PATTERN.test(phone)
}

export function toNationalPhoneDigits(phone: string): string {
  return phone.replace(/^\+63/, '').replace(/\D/g, '').slice(0, 10)
}

export function isProfileComplete(customer: {
  firstName: string
  lastName: string
  phone: string
}): boolean {
  return (
    customer.firstName.trim() !== '' &&
    customer.lastName.trim() !== '' &&
    isValidStoredPhone(customer.phone)
  )
}

export function rememberOAuthDestination(path: string): void {
  try {
    window.sessionStorage.setItem(
      OAUTH_NEXT_KEY,
      sanitizeCustomerDestination(path)
    )
  } catch {
    // Falls back to the default destination.
  }
}

export function takeOAuthDestination(): string {
  try {
    const value = window.sessionStorage.getItem(OAUTH_NEXT_KEY) || ''
    window.sessionStorage.removeItem(OAUTH_NEXT_KEY)
    return value ? sanitizeCustomerDestination(value) : ''
  } catch {
    return ''
  }
}

const PROFILE_COLUMNS = 'id, first_name, last_name, phone'

function toProfile(row: unknown): CustomerProfile | null {
  if (!isRecord(row) || typeof row.id !== 'string') return null
  return {
    id: row.id,
    firstName: text(row.first_name),
    lastName: text(row.last_name),
    phone: text(row.phone),
  }
}

/**
 * Strict role check: the user must have at least one role row and every role
 * must be exactly 'customer'. Missing, invalid or failed lookups are denied.
 */
async function hasCustomerRole(
  userId: string
): Promise<'customer' | 'denied' | 'error'> {
  if (!supabase) return 'error'

  const { data, error } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)

  if (error || !Array.isArray(data)) return 'error'
  if (data.length === 0) return 'denied'

  const allCustomer = data.every(
    (row) => isRecord(row) && row.role === 'customer'
  )
  return allCustomer ? 'customer' : 'denied'
}

/** Loads the signed-in user's profile from the database. */
export async function fetchProfile(
  userId: string
): Promise<CustomerProfile | null> {
  if (!supabase) return null

  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle()

  if (error || !data) return null
  const profile = toProfile(data)
  return profile && profile.id === userId ? profile : null
}

/**
 * Grants customer access only for an explicit 'customer' role and an existing
 * profile row. Anything else is denied or reported as an error.
 */
export async function resolveCustomerAccess(
  userId: string
): Promise<CustomerAccess> {
  try {
    const role = await hasCustomerRole(userId)
    if (role !== 'customer') return { status: role }

    const profile = await fetchProfile(userId)
    return profile ? { status: 'ok', profile } : { status: 'error' }
  } catch {
    return { status: 'error' }
  }
}

/**
 * Updates the user's own profile and re-reads the saved row. Returns the
 * confirmed profile, or null when the database did not store the values.
 */
export async function saveCustomerProfile(
  userId: string,
  details: CustomerNames & { phoneDigits: string }
): Promise<CustomerProfile | null> {
  if (!supabase) return null

  const firstName = details.firstName.trim()
  const lastName = details.lastName.trim()
  const phone = `+63${details.phoneDigits}`

  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({ first_name: firstName, last_name: lastName, phone })
      .eq('id', userId)
      .select(PROFILE_COLUMNS)

    if (error || !Array.isArray(data) || data.length !== 1) return null

    const saved = toProfile(data[0])
    if (
      !saved ||
      saved.id !== userId ||
      saved.firstName !== firstName ||
      saved.lastName !== lastName ||
      saved.phone !== phone
    ) {
      return null
    }

    // Confirm with a fresh read of the stored row.
    const confirmed = await fetchProfile(userId)
    return confirmed &&
      confirmed.firstName === firstName &&
      confirmed.lastName === lastName &&
      confirmed.phone === phone
      ? confirmed
      : null
  } catch {
    return null
  }
}
