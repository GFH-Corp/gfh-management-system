import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom'
import foodHero from '../assets/food-hero.png'
import { useCheckout } from '../context/CheckoutContext'
import { normalizeEmail } from '../utils/storage'
import { supabase } from '../lib/supabaseClient'
import { authErrorMessage, classifyAuthError } from '../utils/authErrors'
import {
  isProfileComplete,
  rememberOAuthDestination,
} from '../utils/customerProfile'
import {
  DEFAULT_CUSTOMER_ROUTE,
  resolveCustomerPostAuthRoute,
  sanitizeCustomerDestination,
} from '../utils/customerRedirect.ts'
import { markOtpSent, setPendingVerificationEmail } from '../utils/otpState'
import './CustomerLogin.css'

const SERVICE_HIGHLIGHTS = [
  {
    id: 'products',
    label: 'Food and beverage products',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    ),
  },
  {
    id: 'purchasing',
    label: 'Wholesale bulk purchasing',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <path d="m3.3 7 8.7 5 8.7-5" />
        <path d="M12 22V12" />
      </svg>
    ),
  },
  {
    id: 'fulfillment',
    label: 'Store pickup and delivery',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
        <path d="M15 18H9" />
        <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
        <circle cx="17" cy="18" r="2" />
        <circle cx="7" cy="18" r="2" />
      </svg>
    ),
  },
]

function GoogleLogo() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="cl-google-icon"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v2.98h3.86c2.26-2.09 3.56-5.17 3.56-8.8Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-2.98c-1.08.72-2.45 1.16-4.07 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.31a7.18 7.18 0 0 1 0-4.62V6.6H1.29a11.99 11.99 0 0 0 0 10.8l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.29 6.6l3.99 3.09c.95-2.85 3.6-4.94 6.72-4.94Z"
      />
    </svg>
  )
}

function CustomerLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const { customer, authLoading, signIn, checkoutItems } = useCheckout()
  const [submitting, setSubmitting] = useState(false)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [formError, setFormError] = useState(() =>
    typeof location.state?.oauthError === 'string'
      ? location.state.oauthError
      : ''
  )
  const [googleLoading, setGoogleLoading] = useState(false)

  function resolvePostAuthDestination(targetEmail?: string): string {
    const switchingAccounts =
      customer !== null &&
      typeof targetEmail === 'string' &&
      normalizeEmail(customer.email) !== normalizeEmail(targetEmail)

    const requestedFrom =
      typeof location.state?.from === 'string' ? location.state.from : ''
    const safeRequestedFrom = sanitizeCustomerDestination(requestedFrom, '')

    if (safeRequestedFrom) {
      if (safeRequestedFrom === '/checkout' && switchingAccounts) {
        return DEFAULT_CUSTOMER_ROUTE
      }
      return safeRequestedFrom
    }

    if (!switchingAccounts && checkoutItems.length > 0) {
      return '/checkout'
    }

    return DEFAULT_CUSTOMER_ROUTE
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    if (submitting) return
    event.preventDefault()

    const trimmedEmail = email.trim()

    if (!trimmedEmail || !password) {
      setFormError('Please enter your email address and password.')
      return
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailPattern.test(trimmedEmail)) {
      setFormError('Please enter a valid email address.')
      return
    }

    setFormError('')

    const destination = resolvePostAuthDestination(trimmedEmail)

    setSubmitting(true)
    const result = await signIn(trimmedEmail, password)
    setSubmitting(false)

    if (result.ok) {
      const nextRoute = resolveCustomerPostAuthRoute(
        isProfileComplete(result.customer),
        destination
      )
      navigate(nextRoute.to, { replace: true, state: nextRoute.state })
      return
    }

    if (classifyAuthError(result.error) === 'unverified') {
      // Send a fresh code and continue verification.
      const client = supabase
      if (client) {
        const { error: resendError } = await client.auth.resend({
          type: 'signup',
          email: trimmedEmail,
        })
        if (resendError && classifyAuthError(resendError) !== 'rate_limit') {
          setFormError(authErrorMessage(resendError))
          return
        }
        if (!resendError) markOtpSent(trimmedEmail)
      }
      setPendingVerificationEmail(trimmedEmail)
      navigate('/verify-email', { state: { email: trimmedEmail } })
      return
    }

    setFormError(result.message)
  }

  async function handleGoogleSignIn() {
    if (googleLoading || submitting) return
    setFormError('')

    if (!supabase) {
      setFormError('Authentication is not configured. Please contact support.')
      return
    }

    rememberOAuthDestination(resolvePostAuthDestination())

    setGoogleLoading(true)
    try {
      // Customers only: no role is ever assigned or elevated by this flow.
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })

      if (error) {
        setGoogleLoading(false)
        setFormError('Google sign-in could not be started. Please try again.')
      }
      // On success the browser is redirected to Google.
    } catch {
      setGoogleLoading(false)
      setFormError('Google sign-in could not be started. Please try again.')
    }
  }

  if (!authLoading && customer && !submitting && !googleLoading) {
    const nextRoute = resolveCustomerPostAuthRoute(
      isProfileComplete(customer),
      resolvePostAuthDestination()
    )
    return <Navigate to={nextRoute.to} replace state={nextRoute.state} />
  }

  return (
    <div className="cl-page">
      {/* LEFT BRANDING PANEL */}
      <aside className="cl-brand-panel" aria-label="GFH Corp branding">
        <div className="cl-brand-decor" aria-hidden="true">
          <span className="cl-orb cl-orb-top" />
          <span className="cl-orb cl-orb-mid" />
          <span className="cl-geo cl-geo-one" />
          <span className="cl-geo cl-geo-two" />
          <svg
            className="cl-wave-pattern"
            viewBox="0 0 600 400"
            fill="none"
            preserveAspectRatio="none"
          >
            <path
              d="M-60 280 C 120 190, 290 350, 640 210"
              stroke="rgba(152, 203, 255, 0.16)"
              strokeWidth="2"
            />
            <path
              d="M-60 330 C 150 240, 320 390, 640 260"
              stroke="rgba(152, 203, 255, 0.1)"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <div className="cl-brand-inner">
          <div className="cl-brand-top">
            <Link to={customer ? '/products' : '/'} className="cl-logo-link">
              <span className="cl-logo-mark" aria-hidden="true">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                  <path d="M3 6h18" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              </span>
              <span className="cl-logo-text">
                <strong>GFH Corp</strong>
                <span>FOOD &amp; BEVERAGES</span>
              </span>
            </Link>

            <span className="cl-retail-badge">Wholesale Only</span>
          </div>

          <div className="cl-brand-copy">
            <h2>
              Everyday essentials.
              <br />
              <span>More possibilities.</span>
            </h2>
            <p>
              Your wholesale food and beverage distribution destination for your
              store and business.
            </p>
          </div>

          <ul className="cl-highlights">
            {SERVICE_HIGHLIGHTS.map((item) => (
              <li key={item.id} className="cl-highlight-item">
                <span className="cl-highlight-icon">{item.icon}</span>
                <span>{item.label}</span>
              </li>
            ))}
          </ul>

          <div className="cl-showcase" aria-hidden="true">
            <div className="cl-showcase-frame">
              <img src={foodHero} alt="" loading="eager" />
              <div className="cl-showcase-fade" />
            </div>
          </div>

          <p className="cl-copyright">
            © 2026 GFH Corp. All rights reserved.
          </p>
        </div>

        {/* Smooth curved transition between left branding panel and right login area */}
        <svg
          className="cl-panel-curve-desktop"
          viewBox="0 0 90 1000"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M90 0 L90 1000 L28 1000 C -14 740, 84 490, 26 230 C 4 130, 36 50, 58 0 Z"
            fill="#F3F6FC"
          />
        </svg>

        <svg
          className="cl-panel-curve-mobile"
          viewBox="0 0 1000 64"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 64 L1000 64 L1000 18 C 730 66, 320 -16, 0 34 Z"
            fill="#F3F6FC"
          />
        </svg>
      </aside>

      {/* RIGHT LOGIN PANEL */}
      <main className="cl-auth-panel">
        <div className="cl-auth-decor" aria-hidden="true">
          <span className="cl-auth-glow cl-auth-glow-one" />
          <span className="cl-auth-glow cl-auth-glow-two" />
        </div>

        <div className="cl-top-bar">
          <Link to={customer ? '/products' : '/'} className="cl-back-btn">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            Back to shop
          </Link>
        </div>

        <div className="cl-form-shell">
          <div className="cl-card">
            <div className="cl-welcome">
              <div className="cl-account-badge" aria-hidden="true">
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>

              <h1>Welcome back!</h1>
              <p>Sign in to your GFH account to continue.</p>
            </div>

            <form className="cl-form" onSubmit={handleLogin} noValidate>
              {formError && (
                <div className="cl-error-banner" role="alert">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>{formError}</span>
                </div>
              )}

              <div className="cl-field">
                <label htmlFor="customer-email">Email address</label>
                <div className="cl-input-wrap">
                  <span className="cl-input-icon" aria-hidden="true">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect width="20" height="16" x="2" y="4" rx="2" />
                      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                    </svg>
                  </span>

                  <input
                    id="customer-email"
                    type="email"
                    placeholder="Enter your email address"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value)
                      if (formError) setFormError('')
                    }}
                    autoComplete="email"
                    required
                  />
                </div>
              </div>

              <div className="cl-field">
                <label htmlFor="customer-password">Password</label>
                <div className="cl-input-wrap">
                  <span className="cl-input-icon" aria-hidden="true">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect
                        width="18"
                        height="11"
                        x="3"
                        y="11"
                        rx="2"
                        ry="2"
                      />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>

                  <input
                    id="customer-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      if (formError) setFormError('')
                    }}
                    autoComplete="current-password"
                    required
                  />

                  <button
                    type="button"
                    className="cl-pw-toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <path d="m1 1 22 22" />
                        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                      </svg>
                    ) : (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div className="cl-options">
                <label className="cl-remember">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)}
                  />
                  <span className="cl-checkbox-box" aria-hidden="true" />
                  <span>Remember me</span>
                </label>

                <Link to="/forgot-password" className="cl-forgot-link">
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                className="cl-submit-btn"
                disabled={submitting}
                aria-busy={submitting}
              >
                <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              </button>
            </form>

            {/* GOOGLE AUTHENTICATION SECTION */}
            <div className="cl-divider" role="separator">
              <span>OR</span>
            </div>

            <div className="cl-oauth-section">
              <button
                type="button"
                className="cl-google-btn"
                onClick={handleGoogleSignIn}
                disabled={googleLoading || submitting}
                aria-busy={googleLoading}
              >
                <GoogleLogo />
                <span>
                  {googleLoading ? 'Redirecting to Google...' : 'Continue with Google'}
                </span>
              </button>

            </div>

            <p className="cl-register-prompt">
              Don&apos;t have an account?{' '}
              <Link to="/register">Create an account</Link>
            </p>
          </div>

          <p className="cl-mobile-copyright">
            © 2026 GFH Corp. All rights reserved.
          </p>
        </div>
      </main>
    </div>
  )
}

export default CustomerLogin
