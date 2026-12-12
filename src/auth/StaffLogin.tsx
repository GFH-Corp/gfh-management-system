import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth.ts'
import { sanitizeStaffDestination } from '../utils/adminAuth.ts'
import { loadAdminTheme, saveAdminTheme, type AdminTheme } from '../utils/adminPreferences.ts'
import './EmployeeLogin.css'

function StaffLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    staff,
    admin,
    customer,
    authLoading,
    authNotice,
    clearAuthNotice,
    signInStaff,
  } = useAuth()

  const [theme, setTheme] = useState<AdminTheme>(loadAdminTheme)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const destination = sanitizeStaffDestination(location.state?.from)

  function toggleTheme() {
    const next: AdminTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    saveAdminTheme(next)
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter your staff email and password.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.')
      return
    }

    setErrorMessage('')
    clearAuthNotice()
    setSubmitting(true)
    const result = await signInStaff(trimmedEmail, password)
    setSubmitting(false)

    if (result.ok) {
      navigate(destination, { replace: true })
      return
    }
    setErrorMessage(result.message)
  }

  if (authLoading) {
    return (
      <div
        className="admin-login-loading"
        data-admin-theme={theme}
        role="status"
        aria-live="polite"
      >
        Verifying staff cashier session...
      </div>
    )
  }

  if (staff && !submitting) {
    return <Navigate to={destination} replace />
  }

  return (
    <div className="admin-login-page" data-admin-theme={theme}>
      <aside className="admin-login-brand" aria-label="GFH Corp Staff POS Portal">
        <div className="admin-login-brand-decor" aria-hidden="true">
          <svg viewBox="0 0 600 600" fill="none" preserveAspectRatio="none">
            <circle cx="480" cy="90" r="170" stroke="rgba(79,145,247,0.22)" strokeWidth="1.5" />
            <circle cx="480" cy="90" r="115" stroke="rgba(79,145,247,0.16)" strokeWidth="1.5" />
            <path d="M-40 470 Q 160 390 360 470 T 660 440" stroke="rgba(79,145,247,0.2)" strokeWidth="2" />
          </svg>
        </div>

        <div className="admin-login-brand-top">
          <div className="admin-login-logo">
            <span className="admin-login-mark" aria-hidden="true">
              GFH
            </span>
            <div>
              <strong>GFH Corp</strong>
              <span>Food &amp; Beverages</span>
            </div>
          </div>

          <span className="admin-login-pill">Cashier POS</span>
        </div>

        <div className="admin-login-copy">
          <h1>
            Walk-In Wholesale
            <br />
            Point of Sale
          </h1>
          <p>
            Fast, FEFO-verified walk-in cash counter for case
            transactions with instant printable customer receipts.
          </p>

          <div className="admin-login-highlights">
            <div className="admin-login-highlight">
              <strong>Invited Employee Access</strong>
              <span>
                Only email-verified enrollments activated by an administrator
                can sign in.
              </span>
            </div>
            <div className="admin-login-highlight">
              <strong>Live Warehouse Availability</strong>
              <span>
                Protects online reservations and prevents selling expired stock.
              </span>
            </div>
            <div className="admin-login-highlight">
              <strong>Own Receipt History</strong>
              <span>
                Review and reprint walk-in receipts processed on your cashier
                account.
              </span>
            </div>
          </div>
        </div>

        <footer className="admin-login-footer">
          <span>© 2026 GFH Corp Management System</span>
          <Link to="/admin/login">Administrator portal</Link>
        </footer>
      </aside>

      <main className="admin-login-main">
        <div className="admin-login-topbar">
          <button
            type="button"
            className="admin-login-theme-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
        </div>

        <div className="admin-login-card">
          <span className="admin-portal-tag">Staff POS Portal</span>
          <h2>Cashier sign in</h2>
          <p className="admin-login-subtitle">
            Sign in with your activated GFH Corp employee account.
          </p>

          {admin && (
            <div className="admin-login-info" role="status">
              An administrator session ({admin.email}) is active on this browser.{' '}
              <Link
                to="/admin/dashboard"
                style={{ fontWeight: 700, color: 'inherit' }}
              >
                Open Admin Portal
              </Link>{' '}
              or sign in below as a staff cashier to process walk-in POS sales.
            </div>
          )}

          {customer && !admin && (
            <div className="admin-login-info" role="status">
              A customer session ({customer.email}) is active on this browser.
              Signing in below switches this browser session to Staff POS.
            </div>
          )}

          {authNotice && !errorMessage && (
            <div className="admin-login-error" role="alert">
              {authNotice}
            </div>
          )}

          {errorMessage && (
            <div className="admin-login-error" role="alert">
              {errorMessage}
            </div>
          )}

          <form className="admin-login-form" onSubmit={handleLogin} noValidate>
            <div className="admin-login-field">
              <label htmlFor="staff-email">Employee email</label>
              <input
                id="staff-email"
                type="email"
                placeholder="cashier@gfhcorp.example"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (errorMessage) setErrorMessage('')
                }}
                required
              />
            </div>

            <div className="admin-login-field">
              <label htmlFor="staff-password">Password</label>
              <div className="admin-login-pw-wrap">
                <input
                  id="staff-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (errorMessage) setErrorMessage('')
                  }}
                  required
                />
                <button
                  type="button"
                  className="admin-login-pw-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="admin-login-submit"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? 'Verifying staff access...' : 'Sign in to Staff POS'}
            </button>
          </form>

          <div className="admin-login-notice">
            <p>
              Invited employee setting up your account?{' '}
              <Link to="/staff/register" style={{ fontWeight: 700 }}>
                Complete employee registration
              </Link>
            </p>
            <p>
              Administrator account?{' '}
              <Link to="/admin/login" style={{ fontWeight: 700 }}>
                Go to Administrator Portal
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

export default StaffLogin
