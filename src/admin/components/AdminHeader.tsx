import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { AdminAccount } from '../../utils/adminAuth.ts'
import type { AdminTheme } from '../../utils/adminPreferences.ts'
import type { AdminDashboardData } from '../../utils/adminModel.ts'
import type { AdminFulfillmentOverview } from '../../utils/orderFulfillmentModel.ts'
import {
  BellIcon,
  LogoutIcon,
  MenuIcon,
  MoonIcon,
  SearchIcon,
  SunIcon,
} from './AdminIcons.tsx'

type BreadcrumbItem = {
  label: string
  to?: string
}

const ROUTE_TITLES: Record<string, string> = {
  '/admin/dashboard': 'Dashboard',
  '/admin/orders': 'Orders',
  '/admin/delivery-rates': 'Delivery Rates',
  '/admin/products': 'Products',
  '/admin/inventory': 'Inventory',
  '/admin/purchasing': 'Supplier & Purchasing',
  '/admin/suppliers': 'Supplier & Purchasing',
  '/admin/pos/receipts': 'POS Transactions',
  '/admin/sales': 'Sales & Reports',
  '/admin/customers': 'Customers',
  '/admin/reports': 'Sales & Reports',
  '/admin/staff': 'Staff Management',
  '/admin/activity-logs': 'Activity Logs',
  '/admin/settings': 'Settings',
}

function getBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const normalized =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname

  if (normalized.startsWith('/admin/orders/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Orders', to: '/admin/orders' },
      { label: 'Order Details' },
    ]
  }

  if (normalized === '/admin/products/new') {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Products', to: '/admin/products' },
      { label: 'Add Product' },
    ]
  }

  if (normalized.startsWith('/admin/products/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Products', to: '/admin/products' },
      { label: 'Product Details' },
    ]
  }

  if (normalized.startsWith('/admin/inventory/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Inventory', to: '/admin/inventory' },
      { label: 'Variant Batches' },
    ]
  }

  if (normalized === '/admin/suppliers/prices') {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Suppliers', to: '/admin/suppliers' },
      { label: 'Supplier Price List' },
    ]
  }

  if (normalized === '/admin/purchasing/new') {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Purchasing', to: '/admin/purchasing' },
      { label: 'New Purchase' },
    ]
  }

  if (
    normalized.startsWith('/admin/purchasing/') &&
    normalized.endsWith('/edit')
  ) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Purchasing', to: '/admin/purchasing' },
      { label: 'Edit Draft Purchase Order' },
    ]
  }

  if (normalized.startsWith('/admin/purchasing/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Purchasing', to: '/admin/purchasing' },
      { label: 'Purchase Order Details' },
    ]
  }

  if (normalized.startsWith('/admin/pos/receipts/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'POS Transactions', to: '/admin/pos/receipts' },
      { label: 'Transaction Details' },
    ]
  }

  if (normalized.startsWith('/admin/sales/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Sales & Reports', to: '/admin/sales' },
      { label: 'Transaction Details' },
    ]
  }

  if (normalized.startsWith('/admin/customers/')) {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Customers', to: '/admin/customers' },
      { label: 'Customer Profile' },
    ]
  }

  const label = ROUTE_TITLES[normalized] ?? 'Workspace'
  if (normalized === '/admin/staff' || normalized === '/admin/activity-logs') {
    return [
      { label: 'Admin', to: '/admin/dashboard' },
      { label: 'Settings', to: '/admin/settings' },
      { label },
    ]
  }

  return [{ label: 'Admin', to: '/admin/dashboard' }, { label }]
}

function getInitials(admin: AdminAccount): string {
  const parts = admin.displayName.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  }
  return (admin.displayName.slice(0, 2) || 'AD').toUpperCase()
}

export function AdminHeader({
  admin,
  theme,
  operationsSummary,
  fulfillmentOverview,
  onToggleTheme,
  onToggleSidebar,
  onSignOut,
}: {
  admin: AdminAccount
  theme: AdminTheme
  operationsSummary: AdminDashboardData | null
  fulfillmentOverview: AdminFulfillmentOverview | null
  onToggleTheme: () => void
  onToggleSidebar: () => void
  onSignOut: () => Promise<void>
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchQuery, setSearchQuery] = useState('')
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const headerRightRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        headerRightRef.current &&
        !headerRightRef.current.contains(event.target as Node)
      ) {
        setAlertsOpen(false)
        setAccountOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  const breadcrumbs = getBreadcrumbs(location.pathname)

  const operationalAlertCount =
    operationsSummary || fulfillmentOverview
      ? (operationsSummary
          ? operationsSummary.orders.pending +
            operationsSummary.stock.low_stock_variants +
            operationsSummary.stock.out_of_stock_variants +
            operationsSummary.stock.expiring_batches_30d
          : 0) +
        (fulfillmentOverview
          ? fulfillmentOverview.failed_delivery_orders +
            (fulfillmentOverview.expired_in_transit_pieces > 0 ? 1 : 0)
          : 0)
      : null

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = searchQuery.trim()
    navigate(
      trimmed
        ? `/admin/orders?search=${encodeURIComponent(trimmed)}`
        : '/admin/orders'
    )
  }

  async function handleLogoutClick() {
    if (signingOut) return
    setSigningOut(true)
    await onSignOut()
    setSigningOut(false)
  }

  return (
    <header className="admin-header">
      <div className="admin-header-left">
        <button
          type="button"
          className="admin-icon-btn"
          onClick={onToggleSidebar}
          aria-label="Toggle navigation sidebar"
          title="Toggle navigation sidebar"
        >
          <MenuIcon />
        </button>

        <nav className="admin-breadcrumbs" aria-label="Breadcrumb">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1
            return (
              <span
                key={`${crumb.label}-${idx}`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
              >
                {idx > 0 && (
                  <span className="admin-breadcrumb-sep" aria-hidden="true">
                    /
                  </span>
                )}
                {!isLast && crumb.to ? (
                  <Link to={crumb.to}>{crumb.label}</Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined}>
                    {crumb.label}
                  </span>
                )}
              </span>
            )
          })}
        </nav>
      </div>

      <div className="admin-header-right" ref={headerRightRef}>
        <form
          className="admin-header-search"
          onSubmit={handleSearchSubmit}
          role="search"
          aria-label="Search orders"
        >
          <span className="admin-header-search-icon">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order ref or customer..."
            aria-label="Search orders by reference or customer name"
          />
        </form>

        <button
          type="button"
          className="admin-icon-btn"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
          title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
        >
          {theme === 'light' ? <MoonIcon /> : <SunIcon />}
        </button>

        <div className="admin-popover-wrap">
          <button
            type="button"
            className="admin-icon-btn admin-bell-btn"
            onClick={() => {
              setAlertsOpen((prev) => !prev)
              setAccountOpen(false)
            }}
            aria-label={
              operationalAlertCount !== null
                ? `Operational alerts (${operationalAlertCount} active)`
                : 'Operational alerts'
            }
            aria-expanded={alertsOpen}
            title={
              operationalAlertCount !== null
                ? `Operational alerts (${operationalAlertCount} active — not unread messages)`
                : 'Operational alerts'
            }
          >
            <BellIcon />
            {operationalAlertCount !== null && operationalAlertCount > 0 && (
              <span className="admin-bell-count" aria-hidden="true">
                {operationalAlertCount}
              </span>
            )}
          </button>

          {alertsOpen && (
            <div className="admin-popover" role="dialog" aria-label="Operational alerts">
              <p className="admin-popover-title">Operational alerts (live)</p>

              {operationsSummary || fulfillmentOverview ? (
                <div className="admin-alert-list">
                  {operationsSummary && (
                    <>
                      <div className="admin-alert-item">
                        <span>Pending confirmation orders</span>
                        <strong>{operationsSummary.orders.pending}</strong>
                      </div>
                      <div className="admin-alert-item">
                        <span>Low-stock variants</span>
                        <strong>
                          {operationsSummary.stock.low_stock_variants}
                        </strong>
                      </div>
                      <div className="admin-alert-item">
                        <span>Out-of-stock variants</span>
                        <strong>
                          {operationsSummary.stock.out_of_stock_variants}
                        </strong>
                      </div>
                      <div className="admin-alert-item">
                        <span>Batches expiring in 30d</span>
                        <strong>
                          {operationsSummary.stock.expiring_batches_30d}
                        </strong>
                      </div>
                    </>
                  )}
                  {fulfillmentOverview && (
                    <>
                      <div className="admin-alert-item">
                        <span>Failed delivery orders</span>
                        <strong>
                          {fulfillmentOverview.failed_delivery_orders}
                        </strong>
                      </div>
                      <div className="admin-alert-item">
                        <span>Expired in-transit pieces</span>
                        <strong>
                          {fulfillmentOverview.expired_in_transit_pieces} pcs
                        </strong>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <p className="admin-popover-muted">
                  Operational alert counts are unavailable right now.
                </p>
              )}

              <Link
                to="/admin/orders?status=pending_confirmation"
                className="admin-menu-btn"
                onClick={() => setAlertsOpen(false)}
              >
                Review pending orders
              </Link>
              <Link
                to="/admin/inventory?tab=expiration"
                className="admin-menu-btn"
                onClick={() => setAlertsOpen(false)}
              >
                Review inventory &amp; expiry alerts
              </Link>
            </div>
          )}
        </div>

        <div className="admin-popover-wrap">
          <button
            type="button"
            className="admin-account-trigger"
            onClick={() => {
              setAccountOpen((prev) => !prev)
              setAlertsOpen(false)
            }}
            aria-expanded={accountOpen}
            aria-label="Administrator account menu"
          >
            <span className="admin-avatar" aria-hidden="true">
              {getInitials(admin)}
            </span>
            <span className="admin-account-meta">
              <strong>{admin.displayName}</strong>
              <small>Administrator</small>
            </span>
          </button>

          {accountOpen && (
            <div
              className="admin-popover admin-popover-sm"
              role="menu"
              aria-label="Account actions"
            >
              <p className="admin-popover-title">{admin.displayName}</p>
              <p className="admin-popover-muted">{admin.email}</p>
              <Link
                to="/admin/dashboard"
                className="admin-menu-btn"
                onClick={() => setAccountOpen(false)}
              >
                Executive Dashboard
              </Link>
              <Link
                to="/admin/orders"
                className="admin-menu-btn"
                onClick={() => setAccountOpen(false)}
              >
                Order Management
              </Link>
              <button
                type="button"
                className="admin-menu-btn danger"
                disabled={signingOut}
                onClick={() => void handleLogoutClick()}
              >
                <LogoutIcon />
                <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

export default AdminHeader
