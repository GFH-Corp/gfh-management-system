import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth.ts'
import { sanitizeAdminDestination } from '../utils/adminAuth.ts'
import { loadAdminTheme, saveAdminTheme } from '../utils/adminPreferences.ts'
import type { AdminTheme } from '../utils/adminPreferences.ts'
import './EmployeeLogin.css'

function EmployeeLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    admin,
    customer,
    staff,
    authLoading,
    authNotice,
    clearAuthNotice,
    signInAdmin,
  } = useAuth()

  const [theme, setTheme] = useState<AdminTheme>(loadAdminTheme)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const destination = sanitizeAdminDestination(location.state?.from)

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
      setErrorMessage('Please enter your administrator email and password.')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.')
      return
    }

    setErrorMessage('')
    clearAuthNotice()
    setSubmitting(true)
    const result = await signInAdmin(trimmedEmail, password)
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
        Verifying administrator session...
      </div>
    )
  }

  if (admin && !submitting) {
    return <Navigate to={destination} replace />
  }

  return (
    <div className="admin-login-page" data-admin-theme={theme}>
      <aside className="admin-login-brand" aria-label="GFH Corp executive overview">
        <div className="admin-login-brand-decor" aria-hidden="true">
          <svg viewBox="0 0 600 600" fill="none" preserveAspectRatio="none">
            <circle cx="480" cy="90" r="170" stroke="rgba(79,145,247,0.22)" strokeWidth="1.5" />
            <circle cx="480" cy="90" r="115" stroke="rgba(79,145,247,0.16)" strokeWidth="1.5" />
            <path d="M-40 470 Q 160 390 360 470 T 660 440" stroke="rgba(79,145,247,0.2)" strokeWidth="2" />
          </svg>
        </div>

        <div className="admin-login-brand-top">
          <div className="admin-login-logo">
            <span className="admin-login-mark" aria-hidden="true">GFH</span>
            <div>
              <strong>GFH Corp</strong>
              <span>Food &amp; Beverages</span>
            </div>
          </div>

          <span className="admin-login-pill">Executive Workspace</span>
        </div>

        <div className="admin-login-copy">
          <h1>
            Operations, Analytics
            <br />
            &amp; Wholesale Control
          </h1>
          <p>
            Authorized administrator access for executive reporting, historical
            sales performance, inventory visibility, and order oversight.
          </p>

          <div className="admin-login-highlights">
            <div className="admin-login-highlight">
              <strong>Role-Verified Access</strong>
              <span>Strict database authorization verified on sign-in and session sync.</span>
            </div>
            <div className="admin-login-highlight">
              <strong>Philippine Business Calendar</strong>
              <span>Manila-aligned historical analytics and live operational tracking.</span>
            </div>
            <div className="admin-login-highlight">
              <strong>Audit-Safe Snapshots</strong>
              <span>Complete wholesale order, allocation, and payment visibility.</span>
            </div>
          </div>
        </div>

        <footer className="admin-login-footer">
          <span>© 2026 GFH Corp Management System</span>
          <Link to="/">Customer storefront</Link>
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
          <span className="admin-portal-tag">Administrator Portal</span>
          <h2>Sign in</h2>
          <p className="admin-login-subtitle">
            Enter your authorized GFH Corp administrator credentials.
          </p>

          {staff && (
            <div className="admin-login-info" role="status">
              A staff cashier session ({staff.email}) is currently active.{' '}
              <Link to="/staff/pos" style={{ fontWeight: 700, color: 'inherit' }}>
                Go to Staff POS
              </Link>{' '}
              or sign in with an administrator account below.
            </div>
          )}

          {customer && (
            <div className="admin-login-info" role="status">
              A customer session ({customer.email}) is currently active on this
              browser. Signing in below with an administrator account switches
              this session to the Administrator Portal.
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
              <label htmlFor="admin-email">Work email</label>
              <input
                id="admin-email"
                type="email"
                placeholder="admin@gfhcorp.example"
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
              <label htmlFor="admin-password">Password</label>
              <div className="admin-login-pw-wrap">
                <input
                  id="admin-password"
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
              {submitting ? 'Verifying authorization...' : 'Sign in to Admin Portal'}
            </button>
          </form>

          <div className="admin-login-notice">
            <p>Restricted to database-verified administrators only.</p>
            <p>
              Staff cashier or invited employee?{' '}
              <Link to="/staff/login" style={{ fontWeight: 700 }}>
                Staff POS Portal
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

export default EmployeeLogin
