import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { ActivityIcon, SettingsIcon, StaffIcon } from './components/AdminIcons.tsx'
import './styles/adminReports.css'

const sections = [
  { to: '/admin/settings', label: 'Account Settings', Icon: SettingsIcon },
  { to: '/admin/staff', label: 'Staff Management', Icon: StaffIcon },
  { to: '/admin/activity-logs', label: 'Activity Logs', Icon: ActivityIcon },
]

export default function AdminSettingsLayout() {
  const context = useAdminOutletContext()

  return (
    <div className="adm67-page">
      <nav className="adm67-tabs adm67-no-print admin-settings-tabs" aria-label="Settings sections">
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
      <Suspense fallback={<div className="admin-state-box" role="status">Loading settings…</div>}>
        <Outlet context={context} />
      </Suspense>
    </div>
  )
}
