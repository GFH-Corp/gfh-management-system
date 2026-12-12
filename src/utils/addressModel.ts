import { isRecord } from './storage.ts'
import { isValidCustomerUuid } from './cartStorage.ts'
import type { DeliveryAddressSnapshot } from './orderModel.ts'

export const ADDRESS_SELECT_COLUMNS =
  'id, user_id, label, recipient_name, phone, province, city, barangay, street, zip_code, landmark, is_default, created_at'

export const ADDRESS_FIELD_LIMITS = {
  label: 50,
  recipientName: 150,
  province: 150,
  city: 150,
  barangay: 150,
  street: 500,
  zipCode: 20,
  landmark: 300,
} as const

const PHILIPPINE_E164_PHONE_REGEX = /^\+639\d{9}$/

export type CustomerAddress = {
  id: string
  userId: string
  label: string
  recipientName: string
  phone: string
  province: string
  city: string
  barangay: string
  street: string
  zipCode: string
  landmark: string | null
  isDefault: boolean
  createdAt: string
}

export type DeliveryFormValues = {
  recipientName: string
  phoneDigits: string
  province: string
  city: string
  barangay: string
  street: string
  zipCode: string
  landmark: string
}

export type AddressFormValues = DeliveryFormValues & {
  label: string
}

export type SaveCustomerAddressRpcPayload = {
  p_address_id: string
  p_address: DeliveryAddressSnapshot
  p_label: string
  p_make_default: boolean
  p_create: boolean
}

export type DeleteAddressResult = {
  addressId: string
  deleted: boolean
}

export type AddressErrorKind =
  | 'auth_required'
  | 'profile_incomplete'
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'rpc_unavailable'
  | 'uncertain'

export type ClassifiedAddressError = {
  code: string
  kind: AddressErrorKind
  userMessage: string
  requiresAuthRecheck?: boolean
  requiresProfileCompletion?: boolean
  shouldRefresh?: boolean
  preserveDraft?: boolean
  isUncertain?: boolean
}

export type LegacyBrowserAddressLike = {
  id?: string
  label?: string
  recipient?: string
  phone?: string
  province?: string
  city?: string
  barangay?: string
  street?: string
  zipCode?: string
  landmark?: string
}

export type AddressLookupOutcome =
  | { ok: true; address: CustomerAddress | null }
  | { ok: false; error: ClassifiedAddressError }

export type AddressSaveOutcome =
  | { ok: true; address: CustomerAddress }
  | { ok: false; error: ClassifiedAddressError }

export type CreateAddressResolution =
  | { status: 'saved'; address: CustomerAddress; recovered: boolean }
  | { status: 'conflict'; error: ClassifiedAddressError }
  | { status: 'uncertain'; error: ClassifiedAddressError }
  | { status: 'error'; error: ClassifiedAddressError }

export type CheckoutAddressReconcileAction =
  | { action: 'keep'; matchedAddress?: CustomerAddress }
  | { action: 'preselect_default'; defaultAddress: CustomerAddress }
  | { action: 'use_new' }
  | { action: 'require_selection' }
  | { action: 'selected_changed'; updatedAddress: CustomerAddress }
  | { action: 'selected_missing' }

/** Returns true if a string contains ASCII control characters (0x00-0x1F or 0x7F). */
export function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) {
      return true
    }
  }
  return false
}

/** Generates a fresh RFC4122 v4 UUID for new saved address records. */
export function generateAddressUuid(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID().toLowerCase()
  }

  const bytes = new Uint8Array(16)
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`
}

/** Extracts up to 10 national digits (9XXXXXXXXX) from stored or user-entered Philippine phone input. */
export function toAddressPhoneDigits(phone: string): string {
  const trimmed = phone.trim()
  if (trimmed.startsWith('+63')) {
    return trimmed.slice(3).replace(/\D/g, '').slice(0, 10)
  }
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('639')) {
    return digits.slice(2, 12)
  }
  if (digits.length === 11 && digits.startsWith('09')) {
    return digits.slice(1, 11)
  }
  return digits.slice(0, 10)
}

/** Validates and normalizes Philippine mobile input to +639XXXXXXXXX, or null if invalid. */
export function normalizePhilippineMobile(input: string): string | null {
  const trimmed = input.trim()
  if (PHILIPPINE_E164_PHONE_REGEX.test(trimmed)) {
    return trimmed
  }
  if (/^9\d{9}$/.test(trimmed)) {
    return `+63${trimmed}`
  }
  return null
}

function validateRequiredTextField(
  raw: string,
  fieldLabel: string,
  maxLength: number
): { ok: true; value: string } | { ok: false; message: string } {
  if (hasControlCharacters(raw)) {
    return {
      ok: false,
      message: `${fieldLabel} cannot contain control or newline characters.`,
    }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      ok: false,
      message: `Please enter ${fieldLabel.toLowerCase()}.`,
    }
  }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      message: `${fieldLabel} must be ${maxLength} characters or fewer.`,
    }
  }
  return { ok: true, value: trimmed }
}

/** Validates the 8 delivery address fields used for both address book saves and frozen checkout snapshots. */
export function validateDeliverySnapshotInput(
  input: DeliveryFormValues
):
  | { ok: true; address: DeliveryAddressSnapshot }
  | { ok: false; message: string } {
  const recipientCheck = validateRequiredTextField(
    input.recipientName,
    'Recipient name',
    ADDRESS_FIELD_LIMITS.recipientName
  )
  if (!recipientCheck.ok) return recipientCheck

  if (hasControlCharacters(input.phoneDigits)) {
    return {
      ok: false,
      message: 'Mobile number cannot contain control or newline characters.',
    }
  }
  const normalizedPhone = normalizePhilippineMobile(input.phoneDigits)
  if (!normalizedPhone) {
    return {
      ok: false,
      message:
        'Please enter a valid 10-digit Philippine mobile number starting with 9 (e.g. 9171234567).',
    }
  }

  const provinceCheck = validateRequiredTextField(
    input.province,
    'Province',
    ADDRESS_FIELD_LIMITS.province
  )
  if (!provinceCheck.ok) return provinceCheck

  const cityCheck = validateRequiredTextField(
    input.city,
    'City or municipality',
    ADDRESS_FIELD_LIMITS.city
  )
  if (!cityCheck.ok) return cityCheck

  const barangayCheck = validateRequiredTextField(
    input.barangay,
    'Barangay',
    ADDRESS_FIELD_LIMITS.barangay
  )
  if (!barangayCheck.ok) return barangayCheck

  const streetCheck = validateRequiredTextField(
    input.street,
    'Street address',
    ADDRESS_FIELD_LIMITS.street
  )
  if (!streetCheck.ok) return streetCheck

  const zipCheck = validateRequiredTextField(
    input.zipCode,
    'ZIP code',
    ADDRESS_FIELD_LIMITS.zipCode
  )
  if (!zipCheck.ok) return zipCheck

  if (hasControlCharacters(input.landmark)) {
    return {
      ok: false,
      message: 'Landmark cannot contain control or newline characters.',
    }
  }
  const trimmedLandmark = input.landmark.trim()
  if (trimmedLandmark.length > ADDRESS_FIELD_LIMITS.landmark) {
    return {
      ok: false,
      message: `Landmark must be ${ADDRESS_FIELD_LIMITS.landmark} characters or fewer.`,
    }
  }

  return {
    ok: true,
    address: {
      recipient_name: recipientCheck.value,
      phone: normalizedPhone,
      province: provinceCheck.value,
      city: cityCheck.value,
      barangay: barangayCheck.value,
      street: streetCheck.value,
      zip_code: zipCheck.value,
      landmark: trimmedLandmark.length > 0 ? trimmedLandmark : null,
    },
  }
}

/** Validates all fields of the account address book form including the required address label. */
export function validateAddressFormInput(
  input: AddressFormValues
):
  | { ok: true; label: string; address: DeliveryAddressSnapshot }
  | { ok: false; message: string } {
  const labelCheck = validateRequiredTextField(
    input.label,
    'Address label',
    ADDRESS_FIELD_LIMITS.label
  )
  if (!labelCheck.ok) return labelCheck

  const deliveryCheck = validateDeliverySnapshotInput(input)
  if (!deliveryCheck.ok) return deliveryCheck

  return {
    ok: true,
    label: labelCheck.value,
    address: deliveryCheck.address,
  }
}

/** Copies only the exact 8 permitted snapshot fields into a clean object. */
export function pickDeliverySnapshotFields(
  snapshot: DeliveryAddressSnapshot
): DeliveryAddressSnapshot {
  return {
    recipient_name: snapshot.recipient_name,
    phone: snapshot.phone,
    province: snapshot.province,
    city: snapshot.city,
    barangay: snapshot.barangay,
    street: snapshot.street,
    zip_code: snapshot.zip_code,
    landmark: snapshot.landmark ?? null,
  }
}

/** Builds the exact RPC payload for save_customer_address, enforcing UUID IDs and non-null booleans. */
export function buildSaveAddressRpcPayload(params: {
  addressId: string
  label: string
  address: DeliveryAddressSnapshot
  makeDefault?: boolean
  create?: boolean
}): SaveCustomerAddressRpcPayload {
  if (!isValidCustomerUuid(params.addressId)) {
    throw new Error('A valid saved address UUID is required.')
  }

  return {
    p_address_id: params.addressId.trim().toLowerCase(),
    p_address: pickDeliverySnapshotFields(params.address),
    p_label: params.label.trim(),
    p_make_default: params.makeDefault === true,
    p_create: params.create === true,
  }
}

/** Freezes reviewed delivery fields into p_delivery_address and clears p_address_id for new checkout attempts. */
export function buildCheckoutDeliveryPayload(snapshot: DeliveryAddressSnapshot): {
  p_delivery_address: DeliveryAddressSnapshot
  p_address_id: null
} {
  return {
    p_delivery_address: pickDeliverySnapshotFields(snapshot),
    p_address_id: null,
  }
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseTimestamp(value: string): number {
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : 0
}

/** Validates and parses a single complete public.addresses row owned by expectedUserId. */
export function parseCustomerAddressRow(
  raw: unknown,
  expectedUserId: string
): CustomerAddress | null {
  if (!isRecord(raw) || Array.isArray(raw)) return null
  if (!isValidCustomerUuid(expectedUserId)) return null

  const normalizedExpected = expectedUserId.trim().toLowerCase()
  const id = cleanText(raw.id).toLowerCase()
  const userId = cleanText(raw.user_id).toLowerCase()

  if (!isValidCustomerUuid(id) || userId !== normalizedExpected) {
    return null
  }

  if (typeof raw.is_default !== 'boolean') {
    return null
  }

  const label = cleanText(raw.label)
  const recipientName = cleanText(raw.recipient_name)
  const phone = cleanText(raw.phone)
  const province = cleanText(raw.province)
  const city = cleanText(raw.city)
  const barangay = cleanText(raw.barangay)
  const street = cleanText(raw.street)
  const zipCode = cleanText(raw.zip_code)
  const createdAt = cleanText(raw.created_at)

  if (
    !label ||
    !recipientName ||
    !phone ||
    !province ||
    !city ||
    !barangay ||
    !street ||
    !zipCode ||
    !createdAt
  ) {
    return null
  }

  let landmark: string | null = null
  if (raw.landmark !== null && raw.landmark !== undefined) {
    if (typeof raw.landmark !== 'string') return null
    const trimmedLandmark = raw.landmark.trim()
    landmark = trimmedLandmark.length > 0 ? trimmedLandmark : null
  }

  return {
    id,
    userId,
    label,
    recipientName,
    phone,
    province,
    city,
    barangay,
    street,
    zipCode,
    landmark,
    isDefault: raw.is_default,
    createdAt,
  }
}

/** Sorts addresses deterministically: default first, oldest created_at first, then UUID ascending. */
export function sortCustomerAddresses(
  list: readonly CustomerAddress[]
): CustomerAddress[] {
  return [...list].sort((a, b) => {
    if (a.isDefault !== b.isDefault) {
      return a.isDefault ? -1 : 1
    }
    const timeDiff = parseTimestamp(a.createdAt) - parseTimestamp(b.createdAt)
    if (timeDiff !== 0) {
      return timeDiff
    }
    const createdCmp = a.createdAt.localeCompare(b.createdAt)
    if (createdCmp !== 0) {
      return createdCmp
    }
    return a.id.localeCompare(b.id)
  })
}

/** Parses and sorts a list response from public.addresses, discarding invalid or unowned rows. */
export function parseCustomerAddressList(
  raw: unknown,
  expectedUserId: string
): CustomerAddress[] {
  if (!Array.isArray(raw)) return []
  const valid: CustomerAddress[] = []
  for (const row of raw) {
    const parsed = parseCustomerAddressRow(row, expectedUserId)
    if (parsed) {
      valid.push(parsed)
    }
  }
  return sortCustomerAddresses(valid)
}

/** Parses the { address_id, deleted } response returned by delete_customer_address. */
export function parseDeleteAddressResponse(
  raw: unknown
): DeleteAddressResult | null {
  if (!isRecord(raw) || Array.isArray(raw)) return null
  if (typeof raw.deleted !== 'boolean') return null
  if (!isValidCustomerUuid(raw.address_id)) return null

  return {
    addressId: raw.address_id.trim().toLowerCase(),
    deleted: raw.deleted,
  }
}

/** Formats a single readable line from an address record. */
export function formatCustomerAddressLine(
  addr: Pick<CustomerAddress, 'street' | 'barangay' | 'city' | 'province' | 'zipCode'>
): string {
  return [addr.street, addr.barangay, addr.city, addr.province, addr.zipCode]
    .filter(Boolean)
    .join(', ')
}

/** Returns true when a server address row matches the submitted normalized label and 8-field payload. */
export function doesAddressMatchDraft(
  row: CustomerAddress,
  label: string,
  address: DeliveryAddressSnapshot
): boolean {
  const normalizedRowLandmark = row.landmark?.trim() || null
  const normalizedDraftLandmark = address.landmark?.trim() || null

  return (
    row.label.trim() === label.trim() &&
    row.recipientName.trim() === address.recipient_name.trim() &&
    row.phone.trim() === address.phone.trim() &&
    row.province.trim() === address.province.trim() &&
    row.city.trim() === address.city.trim() &&
    row.barangay.trim() === address.barangay.trim() &&
    row.street.trim() === address.street.trim() &&
    row.zipCode.trim() === address.zip_code.trim() &&
    normalizedRowLandmark === normalizedDraftLandmark
  )
}

/** Returns true if label or any delivery address field changed between two saved snapshots. */
export function hasSavedAddressChanged(
  previous: CustomerAddress,
  refreshed: CustomerAddress
): boolean {
  return (
    previous.label.trim() !== refreshed.label.trim() ||
    previous.recipientName.trim() !== refreshed.recipientName.trim() ||
    previous.phone.trim() !== refreshed.phone.trim() ||
    previous.province.trim() !== refreshed.province.trim() ||
    previous.city.trim() !== refreshed.city.trim() ||
    previous.barangay.trim() !== refreshed.barangay.trim() ||
    previous.street.trim() !== refreshed.street.trim() ||
    previous.zipCode.trim() !== refreshed.zipCode.trim() ||
    (previous.landmark?.trim() || '') !== (refreshed.landmark?.trim() || '')
  )
}

/** Returns true when checkout delivery fields differ from the chosen saved address snapshot. */
export function isCheckoutFormEditedFromSaved(
  saved: CustomerAddress,
  form: DeliveryFormValues
): boolean {
  return (
    saved.recipientName.trim() !== form.recipientName.trim() ||
    toAddressPhoneDigits(saved.phone) !== form.phoneDigits.trim() ||
    saved.province.trim() !== form.province.trim() ||
    saved.city.trim() !== form.city.trim() ||
    saved.barangay.trim() !== form.barangay.trim() ||
    saved.street.trim() !== form.street.trim() ||
    saved.zipCode.trim() !== form.zipCode.trim() ||
    (saved.landmark?.trim() || '') !== form.landmark.trim()
  )
}

function extractGfhCode(message: string): string {
  const match = /GFH_[A-Z0-9_]+/.exec(message)
  return match ? match[0] : ''
}

/** Classifies address RPC and query errors without exposing raw SQL diagnostics, tokens, or personal details. */
export function classifyAddressError(error: unknown): ClassifiedAddressError {
  const errObj = isRecord(error) ? error : {}
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : ''
  const rawCode = typeof errObj.code === 'string' ? errObj.code.trim() : ''
  const gfhCode =
    extractGfhCode(rawMessage) || (rawCode.startsWith('GFH_') ? rawCode : '')

  switch (gfhCode) {
    case 'GFH_AUTH_REQUIRED':
    case 'GFH_CUSTOMER_REQUIRED':
      return {
        code: gfhCode,
        kind: 'auth_required',
        requiresAuthRecheck: true,
        userMessage:
          'Your customer session could not be verified. Please sign in again to manage your delivery addresses.',
      }
    case 'GFH_PROFILE_INCOMPLETE':
      return {
        code: gfhCode,
        kind: 'profile_incomplete',
        requiresProfileCompletion: true,
        userMessage:
          'Please complete your customer profile before saving or managing delivery addresses.',
      }
    case 'GFH_INVALID_ADDRESS_ID':
      return {
        code: gfhCode,
        kind: 'validation',
        userMessage:
          'This address reference is invalid. Please refresh the page and try again.',
      }
    case 'GFH_INVALID_ADDRESS_LABEL':
      return {
        code: gfhCode,
        kind: 'validation',
        userMessage:
          'Please enter a valid address label (50 characters or fewer, without control characters).',
      }
    case 'GFH_INVALID_ADDRESS_OPTIONS':
      return {
        code: gfhCode,
        kind: 'validation',
        userMessage:
          'The address save options could not be verified. Please review the form and try again.',
      }
    case 'GFH_INVALID_ADDRESS':
      return {
        code: gfhCode,
        kind: 'validation',
        userMessage:
          'Please check that all required delivery address fields, ZIP code, and mobile number (+639XXXXXXXXX) are valid.',
      }
    case 'GFH_ADDRESS_NOT_FOUND':
      return {
        code: gfhCode,
        kind: 'not_found',
        shouldRefresh: true,
        userMessage:
          'That saved address is no longer available on your account. Your address list has been refreshed.',
      }
    case 'GFH_ADDRESS_CONFLICT':
      return {
        code: gfhCode,
        kind: 'conflict',
        preserveDraft: true,
        shouldRefresh: true,
        userMessage:
          'A different saved address already uses this entry on your account. Your draft has been kept below—please review your saved addresses before saving again.',
      }
    default:
      break
  }

  const lowerMsg = rawMessage.toLowerCase()
  if (
    rawCode === 'PGRST202' ||
    rawCode === '42883' ||
    lowerMsg.includes('could not find the function')
  ) {
    return {
      code: rawCode || 'RPC_UNAVAILABLE',
      kind: 'rpc_unavailable',
      userMessage:
        'Saved address management is currently unavailable because the server address service did not match the expected backend contract.',
    }
  }

  return {
    code: rawCode || 'ADDRESS_REQUEST_UNCERTAIN',
    kind: 'uncertain',
    isUncertain: true,
    userMessage:
      'We could not confirm whether your address request finished. Your form details have been kept—please retry to check or complete saving.',
  }
}

/** Guards async responses against owner switches and superseded requests. */
export function isCurrentAddressRequest(
  activeOwnerId: string | null,
  requestOwnerId: string,
  activeSeq: number,
  requestSeq: number
): boolean {
  if (!activeOwnerId) return false
  return (
    activeOwnerId.trim().toLowerCase() ===
      requestOwnerId.trim().toLowerCase() && activeSeq === requestSeq
  )
}

/**
 * Resolves a create submission with a stable UUID. When retrying an uncertain create,
 * queries the owned row by the same UUID first to avoid conflict loops or duplicate creates.
 */
export async function resolveCreateAddressSubmission(args: {
  userId: string
  payload: SaveCustomerAddressRpcPayload
  checkExistingFirst: boolean
  fetchById: (userId: string, addressId: string) => Promise<AddressLookupOutcome>
  saveRpc: (
    userId: string,
    payload: SaveCustomerAddressRpcPayload
  ) => Promise<AddressSaveOutcome>
}): Promise<CreateAddressResolution> {
  if (args.checkExistingFirst) {
    const lookup = await args.fetchById(args.userId, args.payload.p_address_id)
    if (!lookup.ok) {
      if (
        lookup.error.kind === 'auth_required' ||
        lookup.error.kind === 'profile_incomplete' ||
        lookup.error.kind === 'rpc_unavailable'
      ) {
        return { status: 'error', error: lookup.error }
      }
      return { status: 'uncertain', error: lookup.error }
    }

    if (lookup.address) {
      if (
        doesAddressMatchDraft(
          lookup.address,
          args.payload.p_label,
          args.payload.p_address
        )
      ) {
        return { status: 'saved', address: lookup.address, recovered: true }
      }
      return {
        status: 'conflict',
        error: classifyAddressError({ code: 'GFH_ADDRESS_CONFLICT' }),
      }
    }
  }

  const saveRes = await args.saveRpc(args.userId, args.payload)
  if (saveRes.ok) {
    return { status: 'saved', address: saveRes.address, recovered: false }
  }

  if (saveRes.error.kind === 'conflict') {
    return { status: 'conflict', error: saveRes.error }
  }

  if (saveRes.error.isUncertain) {
    return { status: 'uncertain', error: saveRes.error }
  }

  return { status: 'error', error: saveRes.error }
}

/** Builds a new create draft (fresh UUID, never reusing local addr-... IDs) from a legacy browser-only address. */
export function createDraftFromLegacyAddress(
  legacy: LegacyBrowserAddressLike,
  defaultMakeDefault: boolean
): AddressFormValues & { addressId: string; makeDefault: boolean } {
  return {
    addressId: generateAddressUuid(),
    label: (legacy.label ?? '').trim(),
    recipientName: (legacy.recipient ?? '').trim(),
    phoneDigits: toAddressPhoneDigits(legacy.phone ?? ''),
    province: (legacy.province ?? '').trim(),
    city: (legacy.city ?? '').trim(),
    barangay: (legacy.barangay ?? '').trim(),
    street: (legacy.street ?? '').trim(),
    zipCode: (legacy.zipCode ?? '').trim(),
    landmark: (legacy.landmark ?? '').trim(),
    makeDefault: defaultMakeDefault,
  }
}

/**
 * Reconciles Checkout delivery state against a freshly loaded owned address list
 * without overwriting manual entry, dirty edits, or an already-persisted checkout attempt.
 */
export function reconcileCheckoutAddressesOnRefresh(state: {
  selectedAddressId: string
  selectedSavedSnapshot: CustomerAddress | null
  addressTouched: boolean
  hasPendingAttempt: boolean
  refreshedList: readonly CustomerAddress[]
}): CheckoutAddressReconcileAction {
  if (state.hasPendingAttempt) {
    return { action: 'keep' }
  }

  if (
    state.selectedAddressId &&
    state.selectedAddressId !== 'new' &&
    state.selectedSavedSnapshot
  ) {
    const match =
      state.refreshedList.find((item) => item.id === state.selectedAddressId) ??
      null
    if (!match) {
      return { action: 'selected_missing' }
    }
    if (hasSavedAddressChanged(state.selectedSavedSnapshot, match)) {
      return { action: 'selected_changed', updatedAddress: match }
    }
    return { action: 'keep', matchedAddress: match }
  }

  if (!state.selectedAddressId && !state.addressTouched) {
    const defaultAddress =
      state.refreshedList.find((item) => item.isDefault) ?? null
    if (defaultAddress) {
      return { action: 'preselect_default', defaultAddress }
    }
    if (state.refreshedList.length === 0) {
      return { action: 'use_new' }
    }
    return { action: 'require_selection' }
  }

  return { action: 'keep' }
}
