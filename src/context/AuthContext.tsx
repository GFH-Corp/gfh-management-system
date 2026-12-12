import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabaseClient'
import { purgeLegacyDemoAccountData } from '../utils/accountStore'
import {
  buildAdminDisplayName,
  classifyRoleLookupError,
  evaluateAccountRoles,
  parseEmployeeAccessResponse,
  resolveAdminAuthRejection,
  shouldPreserveIdentityOnTransientError,
  shouldSignOutOnPassiveSession,
} from '../utils/adminAuth.ts'
import type {
  AdminAccount,
  AdminResolution,
  RoleEvaluation,
  StaffAccount,
  StaffResolution,
} from '../utils/adminAuth.ts'
import { classifyPosStaffError } from '../utils/posStaffModel.ts'
import { authErrorMessage } from '../utils/authErrors'
import { fetchProfile } from '../utils/customerProfile'
import { clearRecoveryState, isRecoveryActive } from '../utils/recoveryState'
import { createSessionSyncCoordinator } from '../utils/sessionSync.ts'
import { normalizeEmail, safeStorageRemove } from '../utils/storage'
import {
  AuthContext,
  type AdminAuthResult,
  type AuthIdentity,
  type StaffAuthResult,
  type VerifyAdminSessionOptions,
} from './authContextStore.ts'
import type {
  AuthResult,
  Customer,
  CustomerResolution,
  SignOutResult,
} from './CheckoutContext'

const ACCESS_ERROR_MESSAGE =
  'We could not verify your account. Please try again.'
const CUSTOMER_DENIED_MESSAGE =
  'This account cannot sign in through the customer portal.'
const ADMIN_DENIED_MESSAGE =
  'This account is not authorized to access the Administrator Portal.'
const STAFF_DENIED_MESSAGE =
  'Staff access is not active for this account. Complete verification, wait for administrator activation, or contact an administrator if suspended.'

function permissionsEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a.length !== b.length) return false
  return a.every((perm, i) => perm === b[i])
}

type InternalResolution =
  | { status: 'ok'; identity: Exclude<AuthIdentity, { kind: 'anonymous' }> }
  | { status: 'none' }
  | { status: 'denied'; roleEval: RoleEvaluation }
  | { status: 'error'; userId?: string | null }

function identitiesEqual(a: AuthIdentity, b: AuthIdentity): boolean {
  if (a === b) return true
  if (a.kind !== b.kind) return false
  if (a.kind === 'anonymous') return true
  if (a.kind === 'customer' && b.kind === 'customer') {
    return (
      a.customer.id === b.customer.id &&
      normalizeEmail(a.customer.email) === normalizeEmail(b.customer.email) &&
      a.customer.firstName === b.customer.firstName &&
      a.customer.lastName === b.customer.lastName &&
      a.customer.phone === b.customer.phone
    )
  }
  if (a.kind === 'admin' && b.kind === 'admin') {
    return (
      a.admin.id === b.admin.id &&
      normalizeEmail(a.admin.email) === normalizeEmail(b.admin.email) &&
      a.admin.firstName === b.admin.firstName &&
      a.admin.lastName === b.admin.lastName &&
      a.admin.displayName === b.admin.displayName
    )
  }
  if (a.kind === 'staff' && b.kind === 'staff') {
    return (
      a.staff.id === b.staff.id &&
      normalizeEmail(a.staff.email) === normalizeEmail(b.staff.email) &&
      a.staff.staffId === b.staff.staffId &&
      a.staff.displayName === b.staff.displayName &&
      permissionsEqual(a.staff.permissions, b.staff.permissions)
    )
  }
  return false
}

async function resolveSessionIdentity(
  session: Session | null,
  options?: { forceServerCheck?: boolean }
): Promise<InternalResolution> {
  const user = session?.user
  if (!user?.email || !user.email_confirmed_at) {
    return { status: 'none' }
  }
  if (isRecoveryActive()) {
    return { status: 'none' }
  }
  if (!supabase) {
    return { status: 'error' }
  }

  if (options?.forceServerCheck) {
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError) {
      return classifyRoleLookupError(userError) === 'auth_invalid'
        ? { status: 'none' }
        : { status: 'error', userId: user.id }
    }
    if (!userData.user || userData.user.id !== user.id) {
      return { status: 'none' }
    }
  }

  const { data: roleRows, error: roleError } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id)

  if (roleError) {
    return classifyRoleLookupError(roleError) === 'auth_invalid'
      ? { status: 'none' }
      : { status: 'error', userId: user.id }
  }

  const roleEval = evaluateAccountRoles(roleRows)

  if (roleEval === 'customer') {
    const profile = await fetchProfile(user.id)
    if (!profile) {
      return { status: 'error', userId: user.id }
    }
    const customer: Customer = {
      id: user.id,
      email: user.email,
      firstName: profile.firstName,
      lastName: profile.lastName,
      phone: profile.phone,
    }
    return { status: 'ok', identity: { kind: 'customer', customer } }
  }

  if (roleEval === 'admin') {
    if (options?.forceServerCheck) {
      const { data: accessData, error: accessError } =
        await supabase.rpc('employee_access')
      if (accessError) {
        const classified = classifyPosStaffError(accessError)
        if (classified.code === 'GFH_AUTH_REQUIRED') {
          return { status: 'none' }
        }
        if (
          classified.code === 'GFH_STAFF_INACTIVE' ||
          classified.code === 'GFH_POS_ACCESS_DENIED' ||
          classified.code === 'GFH_ADMIN_REQUIRED'
        ) {
          return { status: 'denied', roleEval: 'denied' }
        }
        return { status: 'error', userId: user.id }
      }
      const snapshot = parseEmployeeAccessResponse(accessData)
      if (
        !snapshot ||
        snapshot.role !== 'admin' ||
        snapshot.user_id !== user.id.trim().toLowerCase()
      ) {
        return { status: 'denied', roleEval: 'denied' }
      }
    }

    const profile = await fetchProfile(user.id).catch(() => null)
    const firstName = profile?.firstName ?? ''
    const lastName = profile?.lastName ?? ''
    const admin: AdminAccount = {
      id: user.id,
      email: user.email,
      firstName,
      lastName,
      displayName: buildAdminDisplayName(firstName, lastName, user.email),
      role: 'admin',
    }
    return { status: 'ok', identity: { kind: 'admin', admin } }
  }

  if (roleEval === 'staff') {
    const { data: accessData, error: accessError } =
      await supabase.rpc('employee_access')
    if (accessError) {
      const classified = classifyPosStaffError(accessError)
      if (classified.code === 'GFH_AUTH_REQUIRED') {
        return { status: 'none' }
      }
      if (
        classified.code === 'GFH_STAFF_INACTIVE' ||
        classified.code === 'GFH_POS_ACCESS_DENIED' ||
        classified.code === 'GFH_ADMIN_REQUIRED'
      ) {
        return { status: 'denied', roleEval: 'denied' }
      }
      return { status: 'error', userId: user.id }
    }

    const snapshot = parseEmployeeAccessResponse(accessData)
    if (
      !snapshot ||
      snapshot.role !== 'staff' ||
      !snapshot.staff_id ||
      snapshot.user_id !== user.id.trim().toLowerCase() ||
      !snapshot.permissions.includes('pos_sell')
    ) {
      return { status: 'denied', roleEval: 'denied' }
    }

    const staff: StaffAccount = {
      id: user.id,
      email: user.email,
      displayName: snapshot.display_name,
      staffId: snapshot.staff_id,
      role: 'staff',
      permissions: snapshot.permissions,
    }
    return { status: 'ok', identity: { kind: 'staff', staff } }
  }

  if (roleEval === 'error') {
    return { status: 'error' }
  }

  return { status: 'denied', roleEval }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<AuthIdentity>({ kind: 'anonymous' })
  const [authLoading, setAuthLoading] = useState<boolean>(Boolean(supabase))
  const [authNotice, setAuthNotice] = useState<string | null>(null)

  const currentIdentityRef = useRef<AuthIdentity>(identity)
  useEffect(() => {
    currentIdentityRef.current = identity
  }, [identity])

  const lastResolvedRef = useRef<{ token: string | null; userId: string | null }>({
    token: null,
    userId: null,
  })
  const refreshAttemptedForUserRef = useRef<string | null>(null)
  const syncCoordinatorRef = useRef<ReturnType<
    typeof createSessionSyncCoordinator<
      { session: Session | null; forceServerCheck?: boolean },
      InternalResolution
    >
  > | null>(null)

  function applyIdentity(next: AuthIdentity) {
    currentIdentityRef.current = next
    setIdentity((prev) => (identitiesEqual(prev, next) ? prev : next))
  }

  function clearAuthNotice() {
    setAuthNotice(null)
  }

  function getSyncCoordinator() {
    if (!syncCoordinatorRef.current) {
      syncCoordinatorRef.current = createSessionSyncCoordinator<
        { session: Session | null; forceServerCheck?: boolean },
        InternalResolution
      >({
        resolve: async ({ session, forceServerCheck }) => {
          try {
            return await resolveSessionIdentity(session, { forceServerCheck })
          } catch (err) {
            return classifyRoleLookupError(err) === 'auth_invalid'
              ? { status: 'none' }
              : { status: 'error', userId: session?.user?.id ?? null }
          }
        },
        apply: async (result) => {
          if (result.status === 'ok') {
            applyIdentity(result.identity)
            return
          }

          if (result.status === 'error') {
            const activeIdentity = currentIdentityRef.current
            const currentUserId =
              activeIdentity.kind === 'customer'
                ? activeIdentity.customer.id
                : activeIdentity.kind === 'admin'
                  ? activeIdentity.admin.id
                  : activeIdentity.kind === 'staff'
                    ? activeIdentity.staff.id
                    : null

            if (
              shouldPreserveIdentityOnTransientError(
                currentUserId,
                result.userId ?? null
              )
            ) {
              return
            }

            applyIdentity({ kind: 'anonymous' })
            return
          }

          applyIdentity({ kind: 'anonymous' })

          if (
            result.status === 'denied' &&
            shouldSignOutOnPassiveSession(result.roleEval)
          ) {
            lastResolvedRef.current = { token: null, userId: null }
            await supabase?.auth.signOut().catch(() => undefined)
          }
        },
      })
    }
    return syncCoordinatorRef.current
  }

  async function syncSession(
    session: Session | null,
    options?: { force?: boolean; forceServerCheck?: boolean }
  ): Promise<InternalResolution> {
    const token = session?.access_token ?? null
    const result = await getSyncCoordinator().run(
      { session, forceServerCheck: options?.forceServerCheck },
      token,
      { force: options?.force }
    )
    if (result.status === 'ok') {
      const id =
        result.identity.kind === 'customer'
          ? result.identity.customer.id
          : result.identity.kind === 'admin'
            ? result.identity.admin.id
            : result.identity.staff.id
      lastResolvedRef.current = { token, userId: id }
    } else if (result.status !== 'error') {
      lastResolvedRef.current = { token: null, userId: null }
    }
    return result
  }

  useEffect(() => {
    safeStorageRemove('session', 'gfh-demo-customer')
    safeStorageRemove('local', 'gfh-demo-customer')
    safeStorageRemove('session', 'gfh-demo-order')
    purgeLegacyDemoAccountData()

    if (!supabase) return

    let active = true

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return
        return syncSession(data.session)
      })
      .catch(() => {
        if (active) applyIdentity({ kind: 'anonymous' })
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return

        if (event === 'SIGNED_OUT') {
          getSyncCoordinator().invalidate()
          lastResolvedRef.current = { token: null, userId: null }
          refreshAttemptedForUserRef.current = null
          applyIdentity({ kind: 'anonymous' })
          return
        }

        if (event === 'TOKEN_REFRESHED') {
          if (
            session?.access_token &&
            session.user?.id &&
            lastResolvedRef.current.userId === session.user.id
          ) {
            lastResolvedRef.current = {
              token: session.access_token,
              userId: session.user.id,
            }
            return
          }
          window.setTimeout(() => {
            if (active) void syncSession(session, { force: true })
          }, 0)
          return
        }

        if (
          event === 'INITIAL_SESSION' ||
          event === 'PASSWORD_RECOVERY'
        ) {
          return
        }

        const nextToken = session?.access_token ?? null
        const nextUserId = session?.user?.id ?? null
        if (
          event === 'SIGNED_IN' &&
          nextToken !== null &&
          lastResolvedRef.current.token === nextToken &&
          lastResolvedRef.current.userId === nextUserId
        ) {
          return
        }

        window.setTimeout(() => {
          if (active) void syncSession(session)
        }, 0)
      }
    )

    const handleStorageSync = (event: StorageEvent) => {
      if (!active || !supabase) return
      if (
        event.key !== null &&
        !(event.key.startsWith('sb-') && event.key.endsWith('-auth-token'))
      ) {
        return
      }
      void supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!active) return
          return syncSession(data.session, { force: true })
        })
        .catch(() => undefined)
    }

    window.addEventListener('storage', handleStorageSync)

    return () => {
      active = false
      listener.subscription.unsubscribe()
      window.removeEventListener('storage', handleStorageSync)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function signInCustomer(
    email: string,
    password: string
  ): Promise<AuthResult> {
    if (!supabase) {
      return {
        ok: false,
        error: null,
        message: 'Authentication is not configured. Please contact support.',
      }
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (error) {
        return { ok: false, error, message: authErrorMessage(error) }
      }

      clearRecoveryState()
      refreshAttemptedForUserRef.current = null
      const result = await syncSession(data.session, { force: true })
      if (result.status === 'ok' && result.identity.kind === 'customer') {
        setAuthNotice(null)
        return { ok: true, customer: result.identity.customer }
      }

      getSyncCoordinator().invalidate()
      lastResolvedRef.current = { token: null, userId: null }
      applyIdentity({ kind: 'anonymous' })
      await supabase.auth.signOut().catch(() => undefined)

      return {
        ok: false,
        error: null,
        message:
          result.status === 'ok' || result.status === 'denied'
            ? CUSTOMER_DENIED_MESSAGE
            : ACCESS_ERROR_MESSAGE,
      }
    } catch (error) {
      return { ok: false, error, message: authErrorMessage(error) }
    }
  }

  async function signInAdmin(
    email: string,
    password: string
  ): Promise<AdminAuthResult> {
    if (!supabase) {
      return {
        ok: false,
        error: null,
        message: 'Authentication is not configured. Please contact support.',
      }
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (error) {
        return { ok: false, error, message: authErrorMessage(error) }
      }

      clearRecoveryState()
      refreshAttemptedForUserRef.current = null
      const result = await syncSession(data.session, { force: true })
      if (result.status === 'ok' && result.identity.kind === 'admin') {
        setAuthNotice(null)
        return { ok: true, admin: result.identity.admin }
      }

      getSyncCoordinator().invalidate()
      lastResolvedRef.current = { token: null, userId: null }
      applyIdentity({ kind: 'anonymous' })
      await supabase.auth.signOut().catch(() => undefined)

      return {
        ok: false,
        error: null,
        message:
          result.status === 'ok' || result.status === 'denied'
            ? ADMIN_DENIED_MESSAGE
            : ACCESS_ERROR_MESSAGE,
      }
    } catch (error) {
      return { ok: false, error, message: authErrorMessage(error) }
    }
  }

  async function signInStaff(
    email: string,
    password: string
  ): Promise<StaffAuthResult> {
    if (!supabase) {
      return {
        ok: false,
        error: null,
        message: 'Authentication is not configured. Please contact support.',
      }
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (error) {
        return { ok: false, error, message: authErrorMessage(error) }
      }

      clearRecoveryState()
      refreshAttemptedForUserRef.current = null
      const result = await syncSession(data.session, {
        force: true,
        forceServerCheck: true,
      })
      if (result.status === 'ok' && result.identity.kind === 'staff') {
        setAuthNotice(null)
        return { ok: true, staff: result.identity.staff }
      }

      getSyncCoordinator().invalidate()
      lastResolvedRef.current = { token: null, userId: null }
      applyIdentity({ kind: 'anonymous' })
      await supabase.auth.signOut().catch(() => undefined)

      let message = ACCESS_ERROR_MESSAGE
      if (result.status === 'ok') {
        if (result.identity.kind === 'customer') {
          message = 'Customer accounts cannot sign in to the Staff POS Portal.'
        } else if (result.identity.kind === 'admin') {
          message =
            'Administrator accounts should sign in via the Administrator Portal (/admin/login) to access POS.'
        }
      } else if (result.status === 'denied') {
        message = STAFF_DENIED_MESSAGE
      }

      return {
        ok: false,
        error: null,
        message,
      }
    } catch (error) {
      return { ok: false, error, message: authErrorMessage(error) }
    }
  }

  async function signOut(): Promise<SignOutResult> {
    getSyncCoordinator().invalidate()
    lastResolvedRef.current = { token: null, userId: null }
    refreshAttemptedForUserRef.current = null
    setAuthNotice(null)

    if (!supabase) {
      applyIdentity({ kind: 'anonymous' })
      return { ok: true }
    }

    let signOutError: unknown = null
    try {
      const { error } = await supabase.auth.signOut()
      signOutError = error
    } catch (error) {
      signOutError = error
    }

    let remainingSession: Session | null = null
    try {
      const { data } = await supabase.auth.getSession()
      remainingSession = data.session
    } catch {
      remainingSession = null
    }

    if (remainingSession && signOutError) {
      try {
        await supabase.auth.signOut({ scope: 'local' })
        const { data } = await supabase.auth.getSession()
        remainingSession = data.session
      } catch {
        // Reflect actual remaining session state.
      }
    }

    if (!remainingSession) {
      applyIdentity({ kind: 'anonymous' })
      return { ok: true }
    }

    await syncSession(remainingSession, { force: true })
    return {
      ok: false,
      message: 'Unable to sign out right now. Please try again.',
    }
  }

  async function refreshCustomer(): Promise<CustomerResolution> {
    if (!supabase) return { status: 'error' }
    try {
      const { data } = await supabase.auth.getSession()
      const result = await syncSession(data.session, { force: true })
      if (result.status === 'ok') {
        return result.identity.kind === 'customer'
          ? { status: 'ok', customer: result.identity.customer }
          : { status: 'denied' }
      }
      return { status: result.status }
    } catch {
      return { status: 'error' }
    }
  }

  async function verifyEmployeeSession(
    options?: VerifyAdminSessionOptions
  ): Promise<InternalResolution> {
    if (!supabase) return { status: 'error' }
    try {
      const { data } = await supabase.auth.getSession()
      if (!data.session) {
        await syncSession(null, { force: true })
        return { status: 'none' }
      }

      if (options?.serverRejectedSession || options?.reason) {
        const userId = data.session.user?.id ?? null
        let serverUserCheck: 'ok' | 'auth_invalid' | 'transient' = 'ok'
        try {
          const { data: userData, error: userError } =
            await supabase.auth.getUser()
          if (userError) {
            serverUserCheck =
              classifyRoleLookupError(userError) === 'auth_invalid'
                ? 'auth_invalid'
                : 'transient'
          } else if (!userData.user || userData.user.id !== userId) {
            serverUserCheck = 'auth_invalid'
          }
        } catch (err) {
          serverUserCheck =
            classifyRoleLookupError(err) === 'auth_invalid'
              ? 'auth_invalid'
              : 'transient'
        }

        const action = resolveAdminAuthRejection({
          reason: options.reason ?? 'session_rejected',
          serverUserCheck,
          refreshAlreadyAttempted:
            userId !== null && refreshAttemptedForUserRef.current === userId,
        })

        if (action === 'force_reauth') {
          return options.reason === 'access_denied' ||
            options.reason === 'staff_inactive'
            ? { status: 'denied', roleEval: 'denied' }
            : { status: 'none' }
        }

        if (action === 'refresh_once') {
          if (userId) {
            refreshAttemptedForUserRef.current = userId
          }
          const { data: refreshData, error: refreshError } =
            await supabase.auth.refreshSession()
          if (refreshError) {
            return classifyRoleLookupError(refreshError) === 'auth_invalid'
              ? { status: 'none' }
              : { status: 'error' }
          }
          if (
            !refreshData.session ||
            !refreshData.session.access_token ||
            refreshData.session.access_token === data.session.access_token
          ) {
            return { status: 'none' }
          }

          return syncSession(refreshData.session, {
            force: true,
            forceServerCheck: true,
          })
        }
      }

      return syncSession(data.session, {
        force: true,
        forceServerCheck: Boolean(options?.forceServerCheck),
      })
    } catch {
      return { status: 'error' }
    }
  }

  async function verifyAdminSession(
    options?: VerifyAdminSessionOptions
  ): Promise<AdminResolution> {
    const result = await verifyEmployeeSession(options)
    if (result.status === 'ok') {
      return result.identity.kind === 'admin'
        ? { status: 'ok', admin: result.identity.admin }
        : { status: 'denied', reason: 'not_admin' }
    }
    if (result.status === 'none') return { status: 'none' }
    if (result.status === 'denied') {
      return { status: 'denied', reason: 'not_admin' }
    }
    return { status: 'error' }
  }

  async function verifyStaffSession(
    options?: VerifyAdminSessionOptions
  ): Promise<StaffResolution> {
    const result = await verifyEmployeeSession({
      forceServerCheck: true,
      ...options,
    })
    if (result.status === 'ok') {
      return result.identity.kind === 'staff'
        ? { status: 'ok', staff: result.identity.staff }
        : { status: 'denied', reason: 'not_staff' }
    }
    if (result.status === 'none') return { status: 'none' }
    if (result.status === 'denied') {
      return {
        status: 'denied',
        reason:
          options?.reason === 'staff_inactive' ? 'inactive' : 'not_staff',
      }
    }
    return { status: 'error' }
  }

  async function invalidateSessionForReauth(notice?: string): Promise<void> {
    getSyncCoordinator().invalidate()
    lastResolvedRef.current = { token: null, userId: null }
    refreshAttemptedForUserRef.current = null
    if (notice) {
      setAuthNotice(notice)
    }
    applyIdentity({ kind: 'anonymous' })
    await supabase?.auth.signOut({ scope: 'local' }).catch(() => undefined)
  }

  const customer = identity.kind === 'customer' ? identity.customer : null
  const admin = identity.kind === 'admin' ? identity.admin : null
  const staff = identity.kind === 'staff' ? identity.staff : null

  return (
    <AuthContext.Provider
      value={{
        identity,
        customer,
        admin,
        staff,
        authLoading,
        authNotice,
        clearAuthNotice,
        signInCustomer,
        signInAdmin,
        signInStaff,
        signOut,
        refreshCustomer,
        verifyAdminSession,
        verifyStaffSession,
        invalidateSessionForReauth,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
