import { lazy, Suspense } from 'react'
import { NavLink } from 'react-router-dom'
import { ReportsIcon, SalesIcon } from './components/AdminIcons.tsx'
import './styles/adminReports.css'

const AdminSales = lazy(() => import('./AdminSales.tsx'))
const AdminReports = lazy(() => import('./AdminReports.tsx'))

export function AdminSalesAndReports({
  section,
}: {
  section: 'sales' | 'reports'
}) {
  return (
    <div>
      <nav
        className="adm67-tabs adm67-no-print"
        aria-label="Sales and reports sections"
        style={{ marginBottom: '1.25rem' }}
      >
        <NavLink
          to="/admin/sales"
          end
          className={({ isActive }) =>
            `adm67-tab-btn ${isActive ? 'active' : ''}`
          }
          style={{ textDecoration: 'none' }}
        >
          <SalesIcon size={16} />
          <span>Sales &amp; Transactions</span>
        </NavLink>
        <NavLink
          to="/admin/reports"
          end
          className={({ isActive }) =>
            `adm67-tab-btn ${isActive ? 'active' : ''}`
          }
          style={{ textDecoration: 'none' }}
        >
          <ReportsIcon size={16} />
          <span>Reports &amp; Analytics</span>
        </NavLink>
      </nav>

      <Suspense
        fallback={
          <div className="admin-card">
            <div className="admin-state-box" role="status">
              <strong>Loading section...</strong>
            </div>
          </div>
        }
      >
        {section === 'sales' ? <AdminSales /> : <AdminReports />}
      </Suspense>
    </div>
  )
}

export default AdminSalesAndReports
