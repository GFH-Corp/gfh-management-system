import { useOutletContext } from 'react-router-dom'
import type { AdminAuthErrorReason, StaffAccount } from '../utils/adminAuth.ts'
import type { AdminTheme } from '../utils/adminPreferences.ts'

export type StaffOutletContextValue = {
  staff: StaffAccount
  theme: AdminTheme
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}

export function useStaffOutletContext() {
  return useOutletContext<StaffOutletContextValue>()
}
