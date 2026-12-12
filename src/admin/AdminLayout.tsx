import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { useAuth } from '../context/useAuth.ts'
import { AdminServiceError, fetchAdminDashboard } from '../services/adminService.ts'
import {
  OrderFulfillmentServiceError,
  fetchAdminFulfillmentOverview,
} from '../services/orderFulfillmentService.ts'
import { isCurrentAdminRequest } from '../utils/adminAuth.ts'
import type { AdminAccount, AdminAuthErrorReason } from '../utils/adminAuth.ts'
import type { AdminDashboardData } from '../utils/adminModel.ts'
import type { AdminFulfillmentOverview } from '../utils/orderFulfillmentModel.ts'
import {
  loadAdminSidebarCollapsed,
  loadAdminTheme,
  saveAdminSidebarCollapsed,
  saveAdminTheme,
} from '../utils/adminPreferences.ts'
import type { AdminTheme } from '../utils/adminPreferences.ts'
import AdminHeader from './components/AdminHeader.tsx'
import AdminSidebar from './components/AdminSidebar.tsx'
import './adminTheme.css'
import './adminCatalogInventory.css'
import '../staff/staffPos.css'

function AdminWorkspace({ admin }: { admin: AdminAccount }) {
  const { signOut, verifyAdminSession, invalidateSessionForReauth } = useAuth()

  const [theme, setTheme] = useState<AdminTheme>(loadAdminTheme)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    loadAdminSidebarCollapsed
  )
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [operationsSummary, setOperationsSummary] =
    useState<AdminDashboardData | null>(null)
  const [fulfillmentOverview, setFulfillmentOverview] =
    useState<AdminFulfillmentOverview | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const summarySeqRef = useRef(0)
  const authRecheckInFlightRef = useRef<Promise<void> | null>(null)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const handleAuthErrorRecheck = useCallback(
    async (reason: AdminAuthErrorReason = 'session_rejected') => {
      if (authRecheckInFlightRef.current) {
        return authRecheckInFlightRef.current
      }

      const promise = (async () => {
        const res = await verifyAdminSession({
          forceServerCheck: true,
          serverRejectedSession: reason === 'session_rejected',
          reason,
        })
        if (activeAdminRef.current !== admin.id) return
        if (res.status === 'none' || res.status === 'denied') {
          await invalidateSessionForReauth(
            reason === 'staff_inactive' || reason === 'access_denied'
              ? 'Administrator privileges are required for this action. Please sign in with an authorized administrator account.'
              : 'Your administrator session expired or was signed out on the server. Please sign in again.'
          )
        }
      })().finally(() => {
        authRecheckInFlightRef.current = null
      })

      authRecheckInFlightRef.current = promise
      return promise
    },
    [admin.id, invalidateSessionForReauth, verifyAdminSession]
  )

  const loadHeaderSummary = useCallback(async () => {
    const requestAdminId = admin.id
    const reqSeq = ++summarySeqRef.current
    const [dashRes, fulRes] = await Promise.allSettled([
      fetchAdminDashboard(),
      fetchAdminFulfillmentOverview(),
    ])
    if (
      !isCurrentAdminRequest(
        activeAdminRef.current,
        requestAdminId,
        summarySeqRef.current,
        reqSeq
      )
    ) {
      return
    }
    if (dashRes.status === 'fulfilled') {
      setOperationsSummary(dashRes.value)
    } else if (
      dashRes.reason instanceof AdminServiceError &&
      dashRes.reason.classified.requiresAuthRecheck
    ) {
      void handleAuthErrorRecheck(
        dashRes.reason.classified.code === 'GFH_AUTH_REQUIRED'
          ? 'session_rejected'
          : 'access_denied'
      )
    }
    if (fulRes.status === 'fulfilled') {
      setFulfillmentOverview(fulRes.value)
    } else if (
      fulRes.reason instanceof OrderFulfillmentServiceError &&
      fulRes.reason.classified.requiresAuthRecheck
    ) {
      void handleAuthErrorRecheck(
        fulRes.reason.classified.code === 'GFH_AUTH_REQUIRED'
          ? 'session_rejected'
          : 'access_denied'
      )
    }
  }, [admin.id, handleAuthErrorRecheck])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadHeaderSummary()
      }
    })

    const handleFocus = () => {
      void verifyAdminSession({ forceServerCheck: true }).then((res) => {
        if (!active) return
        if (res.status === 'ok') {
          void loadHeaderSummary()
        } else if (res.status === 'none' || res.status === 'denied') {
          void invalidateSessionForReauth(
            'Your administrator session expired or was signed out on the server. Please sign in again.'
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
  }, [invalidateSessionForReauth, loadHeaderSummary, verifyAdminSession])

  function handleToggleTheme() {
    const next: AdminTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    saveAdminTheme(next)
  }

  function handleToggleSidebar() {
    if (window.innerWidth <= 960) {
      setMobileMenuOpen((prev) => !prev)
      return
    }
    setSidebarCollapsed((prev) => {
      const next = !prev
      saveAdminSidebarCollapsed(next)
      return next
    })
  }

  async function handleSignOut() {
    await signOut()
  }

  return (
    <div className="admin-theme-scope" data-admin-theme={theme}>
      <div className="admin-shell">
        <AdminSidebar
          collapsed={sidebarCollapsed}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="admin-body">
          <AdminHeader
            admin={admin}
            theme={theme}
            operationsSummary={operationsSummary}
            fulfillmentOverview={fulfillmentOverview}
            onToggleTheme={handleToggleTheme}
            onToggleSidebar={handleToggleSidebar}
            onSignOut={handleSignOut}
          />

          <main className="admin-main">
            <Outlet
              context={{
                admin,
                theme,
                operationsSummary,
                setOperationsSummary,
                fulfillmentOverview,
                setFulfillmentOverview,
                refreshOperationsSummary: loadHeaderSummary,
                onAuthErrorRecheck: handleAuthErrorRecheck,
              }}
            />
          </main>
        </div>
      </div>
    </div>
  )
}

export function AdminLayout() {
  const { admin } = useAuth()
  if (!admin) return null
  return <AdminWorkspace key={admin.id} admin={admin} />
}

export default AdminLayout
