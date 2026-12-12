import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/useAuth.ts'
import type { AdminAuthErrorReason, StaffAccount } from '../utils/adminAuth.ts'
import {
  loadAdminTheme,
  saveAdminTheme,
  type AdminTheme,
} from '../utils/adminPreferences.ts'
import '../admin/adminTheme.css'
import '../admin/adminCatalogInventory.css'
import './staffPos.css'

function StaffWorkspace({ staff }: { staff: StaffAccount }) {
  const { signOut, verifyStaffSession, invalidateSessionForReauth } = useAuth()
  const [theme, setTheme] = useState<AdminTheme>(loadAdminTheme)
  const [signingOut, setSigningOut] = useState(false)

  const activeStaffRef = useRef<string | null>(staff.id)
  const recheckInFlightRef = useRef<Promise<void> | null>(null)

  useEffect(() => {
    activeStaffRef.current = staff.id
    return () => {
      activeStaffRef.current = null
    }
  }, [staff.id])

  const handleAuthErrorRecheck = useCallback(
    async (reason: AdminAuthErrorReason = 'session_rejected') => {
      if (recheckInFlightRef.current) {
        return recheckInFlightRef.current
      }

      const promise = (async () => {
        const res = await verifyStaffSession({
          forceServerCheck: true,
          serverRejectedSession: reason === 'session_rejected',
          reason,
        })
        if (activeStaffRef.current !== staff.id) return
        if (res.status === 'none' || res.status === 'denied') {
          await invalidateSessionForReauth(
            reason === 'staff_inactive' ||
              (res.status === 'denied' && res.reason === 'inactive')
              ? 'Your staff access is currently suspended or inactive. Contact an administrator, then sign in again once reactivated.'
              : reason === 'access_denied'
                ? 'Staff authorization is required for this workspace.'
                : 'Your staff session expired or was superseded. Please sign in again.'
          )
        }
      })().finally(() => {
        recheckInFlightRef.current = null
      })

      recheckInFlightRef.current = promise
      return promise
    },
    [invalidateSessionForReauth, staff.id, verifyStaffSession]
  )

  useEffect(() => {
    let active = true

    const handleFocus = () => {
      void verifyStaffSession({ forceServerCheck: true }).then((res) => {
        if (!active) return
        if (res.status === 'none' || res.status === 'denied') {
          void invalidateSessionForReauth(
            res.status === 'denied'
              ? 'Your staff access is inactive or suspended. Please contact an administrator.'
              : 'Your staff session has expired. Please sign in again.'
          )
        }
      })
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleFocus()
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [invalidateSessionForReauth, verifyStaffSession])

  function handleToggleTheme() {
    const next: AdminTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    saveAdminTheme(next)
  }

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    await signOut()
    setSigningOut(false)
  }

  return (
    <div
      className="admin-theme-scope pos66-staff-shell"
      data-admin-theme={theme}
    >
      <header className="pos66-staff-header">
        <div className="pos66-staff-brand">
          <span className="pos66-staff-mark" aria-hidden="true">
            GFH
          </span>
          <div>
            <strong>GFH Corp POS</strong>
            <span>Staff Cashier Workspace</span>
          </div>
        </div>

        <nav className="pos66-staff-nav" aria-label="Staff navigation">
          <NavLink
            to="/staff/pos"
            className={({ isActive }) =>
              `pos66-staff-nav-link ${isActive ? 'active' : ''}`
            }
          >
            Cashier POS
          </NavLink>
          <NavLink
            to="/staff/receipts"
            className={({ isActive }) =>
              `pos66-staff-nav-link ${isActive ? 'active' : ''}`
            }
          >
            My Receipts
          </NavLink>
        </nav>

        <div className="pos66-staff-actions">
          <div className="pos66-staff-operator">
            <strong>{staff.displayName}</strong>
            <span>{staff.email}</span>
          </div>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handleToggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
          >
            {signingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>
      </header>

      <main className="pos66-staff-main">
        <Outlet
          context={{
            staff,
            theme,
            onAuthErrorRecheck: handleAuthErrorRecheck,
          }}
        />
      </main>
    </div>
  )
}

export function StaffLayout() {
  const { staff } = useAuth()
  if (!staff) return null
  return <StaffWorkspace key={staff.id} staff={staff} />
}

export default StaffLayout
