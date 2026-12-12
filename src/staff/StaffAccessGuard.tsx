import { useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth.ts'
import { loadAdminTheme } from '../utils/adminPreferences.ts'
import '../admin/adminTheme.css'

/**
 * Protects every nested /staff route. Strictly requires an active verified staff
 * identity with pos_sell permission; never permits customer or unverified sessions.
 */
export function StaffAccessGuard({ children }: { children: ReactNode }) {
  const { staff, authLoading } = useAuth()
  const location = useLocation()
  const [theme] = useState(loadAdminTheme)

  if (authLoading) {
    return (
      <div
        className="admin-theme-scope"
        data-admin-theme={theme}
        role="status"
        aria-live="polite"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 14,
          fontWeight: 500,
        }}
      >
        Verifying cashier authorization...
      </div>
    )
  }

  if (!staff || !staff.permissions.includes('pos_sell')) {
    return (
      <Navigate
        to="/staff/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  return <>{children}</>
}

export default StaffAccessGuard
