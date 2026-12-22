import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { PurchasingIcon, SuppliersIcon } from './components/AdminIcons.tsx'
import './styles/adminReports.css'

const sections = [
  { to: '/admin/suppliers', label: 'Suppliers', Icon: SuppliersIcon },
  { to: '/admin/purchasing', label: 'Purchasing', Icon: PurchasingIcon },
]

export default function AdminProcurementLayout() {
  const context = useAdminOutletContext()

  return (
    <div className="adm67-page">
      <nav className="adm67-tabs adm67-no-print admin-procurement-tabs" aria-label="Supplier &amp; Purchasing">
        {sections.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) => isActive ? 'adm67-tab-btn active' : 'adm67-tab-btn'}
          >
            <Icon size={16} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <Suspense fallback={<div className="admin-state-box" role="status">Loading…</div>}>
        <Outlet context={context} />
      </Suspense>
    </div>
  )
}
