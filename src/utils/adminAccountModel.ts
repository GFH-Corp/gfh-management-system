const PHONE_PATTERN = /^\+639\d{9}$/

export type AdminProfileInput = {
  firstName: string
  lastName: string
  phoneDigits: string
}

export type AdminProfileValidationResult =
  | {
      ok: true
      firstName: string
      lastName: string
      phone: string | null
    }
  | {
      ok: false
      message: string
    }

export type AdminEmailValidationResult =
  | { ok: true; email: string }
  | { ok: false; message: string }

export type AdminPasswordValidationResult =
  | { ok: true; currentPassword: string; newPassword: string }
  | { ok: false; message: string }

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_NAME_LENGTH = 80
export const MIN_ADMIN_PASSWORD_LENGTH = 8
const MAX_ADMIN_PASSWORD_LENGTH = 128

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

export function normalizeAdminPhoneDigits(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const withoutPrefix = trimmed.startsWith('+63')
    ? trimmed.slice(3)
    : trimmed.startsWith('63') && trimmed.replace(/\D/g, '').length === 12
      ? trimmed.slice(2)
      : trimmed.startsWith('0')
        ? trimmed.slice(1)
        : trimmed
  return withoutPrefix.replace(/\D/g, '').slice(0, 10)
}

export function validateAdminProfileInput(
  input: AdminProfileInput
): AdminProfileValidationResult {
  const firstName = input.firstName.trim()
  const lastName = input.lastName.trim()

  if (!firstName || !lastName) {
    return { ok: false, message: 'Please enter both your first and last name.' }
  }
  if (firstName.length > MAX_NAME_LENGTH || lastName.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      message: `First and last names must be ${MAX_NAME_LENGTH} characters or fewer.`,
    }
  }
  if (hasControlChar(firstName) || hasControlChar(lastName)) {
    return {
      ok: false,
      message: 'Names cannot contain control characters.',
    }
  }

  const rawPhone = input.phoneDigits.trim()
  if (!rawPhone) {
    return { ok: true, firstName, lastName, phone: null }
  }

  const digits = normalizeAdminPhoneDigits(rawPhone)
  const stored = `+63${digits}`
  if (!PHONE_PATTERN.test(stored)) {
    return {
      ok: false,
      message:
        'Please enter a valid 10-digit Philippine mobile number starting with 9 (e.g. 9171234567), or leave it blank.',
    }
  }

  return { ok: true, firstName, lastName, phone: stored }
}

export function validateAdminEmailChangeInput(
  currentEmail: string,
  nextEmail: string
): AdminEmailValidationResult {
  const normalizedCurrent = currentEmail.trim().toLowerCase()
  const normalizedNext = nextEmail.trim().toLowerCase()

  if (!normalizedNext) {
    return { ok: false, message: 'Please enter a new email address.' }
  }
  if (
    normalizedNext.length > 254 ||
    hasControlChar(normalizedNext) ||
    !EMAIL_PATTERN.test(normalizedNext)
  ) {
    return { ok: false, message: 'Please enter a valid email address.' }
  }
  if (normalizedNext === normalizedCurrent) {
    return {
      ok: false,
      message: 'The new email address must be different from your current email.',
    }
  }

  return { ok: true, email: normalizedNext }
}

export function validateAdminPasswordChangeInput(input: {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}): AdminPasswordValidationResult {
  if (!input.currentPassword) {
    return { ok: false, message: 'Please enter your current password.' }
  }
  if (input.newPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `New password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`,
    }
  }
  if (input.newPassword.length > MAX_ADMIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `New password must be ${MAX_ADMIN_PASSWORD_LENGTH} characters or fewer.`,
    }
  }
  if (input.newPassword === input.currentPassword) {
    return {
      ok: false,
      message: 'Your new password must be different from your current password.',
    }
  }
  if (input.newPassword !== input.confirmPassword) {
    return {
      ok: false,
      message: 'New password and confirmation do not match.',
    }
  }

  return {
    ok: true,
    currentPassword: input.currentPassword,
    newPassword: input.newPassword,
  }
}
