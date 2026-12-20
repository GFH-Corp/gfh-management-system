import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  ActivityIcon,
  CustomersIcon,
  CurrencyIcon,
  DashboardIcon,
  InventoryIcon,
  OrdersIcon,
  PosIcon,
  ProductsIcon,
  PurchasingIcon,
  SalesIcon,
  SettingsIcon,
  StaffIcon,
  SuppliersIcon,
} from './AdminIcons.tsx'

type SidebarNavItem = {
  to: string
  label: string
  icon: ReactNode
  soon?: boolean
  matchPrefixes?: string[]
}

type SidebarGroup = {
  heading: string
  items: SidebarNavItem[]
}

const NAV_GROUPS: SidebarGroup[] = [
  {
    heading: 'Overview',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: <DashboardIcon /> },
    ],
  },
  {
    heading: 'Operations',
    items: [
      { to: '/admin/orders', label: 'Orders', icon: <OrdersIcon /> },
      { to: '/admin/delivery-rates', label: 'Delivery Rates', icon: <CurrencyIcon /> },
      {
        to: '/admin/products',
        label: 'Products',
        icon: <ProductsIcon />,
      },
      {
        to: '/admin/inventory',
        label: 'Inventory',
        icon: <InventoryIcon />,
      },
    ],
  },
  {
    heading: 'Procurement',
    items: [
      {
        to: '/admin/purchasing',
        label: 'Purchasing',
        icon: <PurchasingIcon />,
      },
      {
        to: '/admin/suppliers',
        label: 'Suppliers',
        icon: <SuppliersIcon />,
      },
    ],
  },
  {
    heading: 'Business',
    items: [
      {
        to: '/admin/pos/receipts',
        label: 'POS Transactions',
        icon: <PosIcon />,
      },
      {
        to: '/admin/sales',
        label: 'Sales & Reports',
        icon: <SalesIcon />,
        matchPrefixes: ['/admin/sales', '/admin/reports'],
      },
      {
        to: '/admin/customers',
        label: 'Customers',
        icon: <CustomersIcon />,
      },
    ],
  },
  {
    heading: 'Administration',
    items: [
      {
        to: '/admin/staff',
        label: 'Staff Management',
        icon: <StaffIcon />,
      },
      {
        to: '/admin/activity-logs',
        label: 'Activity Logs',
        icon: <ActivityIcon />,
      },
      {
        to: '/admin/settings',
        label: 'Settings',
        icon: <SettingsIcon />,
      },
    ],
  },
]

export function AdminSidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean
  mobileOpen: boolean
  onCloseMobile: () => void
}) {
  const { pathname } = useLocation()

  return (
    <>
      <div
        className={`admin-sidebar-backdrop ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        className={`admin-sidebar ${collapsed ? 'collapsed' : ''} ${
          mobileOpen ? 'mobile-open' : ''
        }`}
        aria-label="Administrator navigation"
      >
        <Link
          to="/admin/dashboard"
          className="admin-sidebar-brand"
          onClick={onCloseMobile}
        >
          <span className="admin-brand-mark" aria-hidden="true">
            GFH
          </span>
          {!collapsed && (
            <div className="admin-brand-copy">
              <strong>GFH-Corp</strong>
              <span>Admin Portal</span>
            </div>
          )}
        </Link>

        <nav className="admin-sidebar-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <div className="admin-nav-group-label">{group.heading}</div>
              <div className="admin-nav-items">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={onCloseMobile}
                    title={
                      collapsed
                        ? `${item.label}${item.soon ? ' (Coming soon)' : ''}`
                        : undefined
                    }
                    data-tooltip={`${item.label}${item.soon ? ' — Coming soon' : ''}`}
                    className={({ isActive }) => {
                      const active =
                        isActive ||
                        Boolean(
                          item.matchPrefixes?.some(
                            (prefix) =>
                              pathname === prefix ||
                              pathname.startsWith(`${prefix}/`)
                          )
                        )
                      return `admin-nav-link ${active ? 'active' : ''} ${
                        item.soon ? 'upcoming' : ''
                      }`
                    }}
                  >
                    <span className="admin-nav-icon">{item.icon}</span>
                    <span className="admin-nav-label">{item.label}</span>
                    {item.soon && <span className="admin-nav-soon">Soon</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>
    </>
  )
}

export default AdminSidebar
