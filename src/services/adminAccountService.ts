import { supabase, supabaseConfigError } from '../lib/supabaseClient.ts'
import { authErrorMessage } from '../utils/authErrors.ts'
import {
  fetchProfile,
  type CustomerProfile,
} from '../utils/customerProfile.ts'
import {
  validateAdminEmailChangeInput,
  validateAdminPasswordChangeInput,
  validateAdminProfileInput,
  type AdminProfileInput,
} from '../utils/adminAccountModel.ts'
import { isRecord } from '../utils/storage.ts'

export type AdminAccountActionResult<T = void> =
  | ({ ok: true; message: string } & (T extends void ? object : { data: T }))
  | { ok: false; message: string; requiresReauth?: boolean }

function getClientOrError() {
  if (!supabase) {
    return {
      ok: false as const,
      message: supabaseConfigError || 'Authentication service is not configured.',
    }
  }
  return { ok: true as const, client: supabase }
}

async function verifyAuthenticatedSelf(expectedUserId: string) {
  const clientRes = getClientOrError()
  if (!clientRes.ok) return clientRes

  const { data, error } = await clientRes.client.auth.getUser()
  if (error || !data.user) {
    return {
      ok: false as const,
      requiresReauth: true,
      message: 'Your administrator session has expired. Please sign in again.',
    }
  }
  if (data.user.id !== expectedUserId) {
    return {
      ok: false as const,
      requiresReauth: true,
      message: 'You can only modify your own administrator account.',
    }
  }
  return { ok: true as const, client: clientRes.client, user: data.user }
}

export async function fetchAdminOwnProfile(
  adminId: string
): Promise<CustomerProfile | null> {
  return fetchProfile(adminId)
}

/**
 * Updates only the signed-in administrator's own profile columns (first_name,
 * last_name, phone) via the existing RLS-enforced `public.profiles` UPDATE
 * policy. Never modifies roles or other users.
 */
export async function saveAdminOwnProfile(
  adminId: string,
  input: AdminProfileInput
): Promise<AdminAccountActionResult<CustomerProfile>> {
  const validated = validateAdminProfileInput(input)
  if (!validated.ok) {
    return { ok: false, message: validated.message }
  }

  const self = await verifyAuthenticatedSelf(adminId)
  if (!self.ok) return self

  try {
    const { data, error } = await self.client
      .from('profiles')
      .update({
        first_name: validated.firstName,
        last_name: validated.lastName,
        phone: validated.phone,
      })
      .eq('id', self.user.id)
      .select('id, first_name, last_name, phone')

    if (error || !Array.isArray(data) || data.length !== 1 || !isRecord(data[0])) {
      return {
        ok: false,
        message: 'We could not save your personal information. Please try again.',
      }
    }

    const confirmed = await fetchProfile(self.user.id)
    if (
      !confirmed ||
      confirmed.id !== self.user.id ||
      confirmed.firstName !== validated.firstName ||
      confirmed.lastName !== validated.lastName ||
      (confirmed.phone || null) !== validated.phone
    ) {
      return {
        ok: false,
        message: 'We could not confirm your saved profile changes. Please try again.',
      }
    }

    return {
      ok: true,
      data: confirmed,
      message: 'Personal information updated.',
    }
  } catch {
    return {
      ok: false,
      message: 'We could not save your personal information. Please try again.',
    }
  }
}

/**
 * Initiates a self-service email address update via Supabase Auth.
 * Supabase sends confirmation email(s) before completing the email change.
 */
export async function requestAdminEmailChange(
  adminId: string,
  currentEmail: string,
  nextEmail: string
): Promise<AdminAccountActionResult<{ pendingEmail: string; immediate: boolean }>> {
  const validated = validateAdminEmailChangeInput(currentEmail, nextEmail)
  if (!validated.ok) {
    return { ok: false, message: validated.message }
  }

  const self = await verifyAuthenticatedSelf(adminId)
  if (!self.ok) return self

  try {
    const { data, error } = await self.client.auth.updateUser({
      email: validated.email,
    })

    if (error) {
      return { ok: false, message: authErrorMessage(error) }
    }

    const updatedEmail = data.user?.email?.trim().toLowerCase() ?? ''
    const immediate = updatedEmail === validated.email

    return {
      ok: true,
      data: { pendingEmail: validated.email, immediate },
      message: immediate
        ? `Your account email has been updated to ${validated.email}.`
        : `Email change requested for ${validated.email}. Please follow the verification link sent to confirm the update.`,
    }
  } catch (err) {
    return { ok: false, message: authErrorMessage(err) }
  }
}

/**
 * Verifies the administrator's current password before updating to a new
 * password via Supabase Auth.
 */
export async function updateAdminPassword(
  adminId: string,
  email: string,
  input: {
    currentPassword: string
    newPassword: string
    confirmPassword: string
  }
): Promise<AdminAccountActionResult> {
  const validated = validateAdminPasswordChangeInput(input)
  if (!validated.ok) {
    return { ok: false, message: validated.message }
  }

  const self = await verifyAuthenticatedSelf(adminId)
  if (!self.ok) return self

  try {
    const { data: verifyData, error: verifyError } =
      await self.client.auth.signInWithPassword({
        email: email.trim(),
        password: validated.currentPassword,
      })

    if (verifyError || !verifyData.user || verifyData.user.id !== self.user.id) {
      return {
        ok: false,
        message: 'Current password is incorrect. Please verify and try again.',
      }
    }

    const { error: updateError } = await self.client.auth.updateUser({
      password: validated.newPassword,
    })

    if (updateError) {
      return { ok: false, message: authErrorMessage(updateError) }
    }

    return {
      ok: true,
      message: 'Your password has been updated.',
    }
  } catch (err) {
    return { ok: false, message: authErrorMessage(err) }
  }
}
