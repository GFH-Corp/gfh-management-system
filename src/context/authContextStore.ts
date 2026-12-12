import { createContext } from 'react'
import type {
  AdminAccount,
  AdminAuthErrorReason,
  AdminResolution,
  StaffAccount,
  StaffResolution,
} from '../utils/adminAuth.ts'
import type { Customer, CustomerResolution, AuthResult, SignOutResult } from './CheckoutContext'

export type AuthIdentity =
  | { kind: 'anonymous' }
  | { kind: 'customer'; customer: Customer }
  | { kind: 'admin'; admin: AdminAccount }
  | { kind: 'staff'; staff: StaffAccount }

export type AdminAuthResult =
  | { ok: true; admin: AdminAccount }
  | { ok: false; error: unknown; message: string }

export type StaffAuthResult =
  | { ok: true; staff: StaffAccount }
  | { ok: false; error: unknown; message: string }

export type VerifyAdminSessionOptions = {
  forceServerCheck?: boolean
  serverRejectedSession?: boolean
  reason?: AdminAuthErrorReason
}

export type AuthContextType = {
  identity: AuthIdentity
  customer: Customer | null
  admin: AdminAccount | null
  staff: StaffAccount | null
  authLoading: boolean
  authNotice: string | null
  clearAuthNotice: () => void
  signInCustomer: (email: string, password: string) => Promise<AuthResult>
  signInAdmin: (email: string, password: string) => Promise<AdminAuthResult>
  signInStaff: (email: string, password: string) => Promise<StaffAuthResult>
  signOut: () => Promise<SignOutResult>
  refreshCustomer: () => Promise<CustomerResolution>
  verifyAdminSession: (
    options?: VerifyAdminSessionOptions
  ) => Promise<AdminResolution>
  verifyStaffSession: (
    options?: VerifyAdminSessionOptions
  ) => Promise<StaffResolution>
  invalidateSessionForReauth: (notice?: string) => Promise<void>
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined)
