import { useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/useAuth.ts'
import { loadAdminTheme } from '../../utils/adminPreferences.ts'
import '../adminTheme.css'

/**
 * Protects every nested /admin route. Waits for Supabase session and database
 * role verification before rendering protected content to avoid auth flashing.
 */
export function AdminAccessGuard({ children }: { children: ReactNode }) {
  const { admin, authLoading } = useAuth()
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
        Verifying administrator access...
      </div>
    )
  }

  if (!admin) {
    return (
      <Navigate
        to="/admin/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  return <>{children}</>
}

export default AdminAccessGuard
