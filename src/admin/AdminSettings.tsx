import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './styles/adminReports.css'

function AdminSettings() {
  const { admin, theme } = useAdminOutletContext()

  return (
    <div className="adm67-page">
      <section className="admin-welcome-banner">
        <div className="admin-welcome-copy">
          <h1>System Settings &amp; Rules</h1>
          <p>
            Active business rules, reporting timezone, supported payment
            channels, and role authorization summary for the GFH Corp portal.
          </p>
        </div>
      </section>

      <div className="adm67-banner info">
        <strong>Configuration Governance:</strong> Core currency, timezone,
        packaging, payment, and role security policies are enforced directly by
        the backend database and application rules. They are displayed here for
        reference rather than editable toggles.
      </div>

      <div className="adm67-settings-grid">
        <div className="admin-card">
          <div className="admin-card-header">
            <h2 className="admin-card-title">Business &amp; Reporting Rules</h2>
            <AdminStatusPill label="Enforced" tone="success" />
          </div>
          <ul className="adm67-rule-list">
            <li>
              <span>Currency</span>
              <strong>Philippine Peso (PHP, ₱)</strong>
            </li>
            <li>
              <span>Reporting Timezone</span>
              <strong>Asia/Manila (UTC+08:00)</strong>
            </li>
            <li>
              <span>Reporting Week Start</span>
              <strong>Monday</strong>
            </li>
            <li>
              <span>Selling Model</span>
              <strong>Wholesale only (case)</strong>
            </li>
            <li>
              <span>Batch Allocation</span>
              <strong>FEFO (First-Expired, First-Out)</strong>
            </li>
            <li>
              <span>Maximum Report Span</span>
              <strong>3,660 days (3,659-day difference)</strong>
            </li>
          </ul>
        </div>

        <div className="admin-card">
          <div className="admin-card-header">
            <h2 className="admin-card-title">Supported Payment Methods</h2>
            <AdminStatusPill label="Cash Only" tone="info" />
          </div>
          <ul className="adm67-rule-list">
            <li>
              <span>Walk-in POS</span>
              <strong>Cash in Store</strong>
            </li>
            <li>
              <span>Online Delivery Orders</span>
              <strong>Cash on Delivery (COD)</strong>
            </li>
            <li>
              <span>Online Pickup Orders</span>
              <strong>Cash on Pickup (COP)</strong>
            </li>
            <li>
              <span>Online Digital Gateways</span>
              <strong>Not enabled</strong>
            </li>
          </ul>
        </div>

        <div className="admin-card">
          <div className="admin-card-header">
            <h2 className="admin-card-title">Role Access Matrix</h2>
            <AdminStatusPill label="Backend Enforced" tone="success" />
          </div>
          <ul className="adm67-rule-list">
            <li>
              <span>Administrator</span>
              <strong>
                Business management: Dashboard, Online Orders, Catalog,
                Inventory, Purchasing, POS Transactions (view &amp; print),
                Sales Ledger, Customers, Reports, Staff, Activity Logs
              </strong>
            </li>
            <li>
              <span>Staff Cashier</span>
              <strong>
                Exclusive walk-in POS Cashier workspace &amp; own walk-in
                receipts only
              </strong>
            </li>
            <li>
              <span>Registered Customer</span>
              <strong>
                Wholesale catalog, cart, checkout &amp; own online order history
              </strong>
            </li>
          </ul>
        </div>

        <div className="admin-card">
          <div className="admin-card-header">
            <h2 className="admin-card-title">Current Administrator Session</h2>
          </div>
          <ul className="adm67-rule-list">
            <li>
              <span>Signed-in Account</span>
              <strong>{admin.displayName}</strong>
            </li>
            <li>
              <span>Email</span>
              <strong>{admin.email}</strong>
            </li>
            <li>
              <span>Role</span>
              <strong>Administrator</strong>
            </li>
            <li>
              <span>Active Portal Theme</span>
              <strong>
                {theme === 'dark' ? 'Dark Mode' : 'Light Mode'} (toggle via
                header)
              </strong>
            </li>
          </ul>
        </div>
      </div>
    </div>
  )
}

export default AdminSettings
