import { useOutletContext } from 'react-router-dom'
import type { AdminAccount, AdminAuthErrorReason } from '../utils/adminAuth.ts'
import type { AdminTheme } from '../utils/adminPreferences.ts'
import type { AdminDashboardData } from '../utils/adminModel.ts'
import type { AdminFulfillmentOverview } from '../utils/orderFulfillmentModel.ts'

export type AdminOutletContextValue = {
  admin: AdminAccount
  theme: AdminTheme
  operationsSummary: AdminDashboardData | null
  setOperationsSummary: (data: AdminDashboardData | null) => void
  fulfillmentOverview: AdminFulfillmentOverview | null
  setFulfillmentOverview: (data: AdminFulfillmentOverview | null) => void
  refreshOperationsSummary: () => Promise<void>
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}

export function useAdminOutletContext() {
  return useOutletContext<AdminOutletContextValue>()
}
