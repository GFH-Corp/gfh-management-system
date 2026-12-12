import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { loadAdminTheme, saveAdminTheme, type AdminTheme } from '../utils/adminPreferences.ts'
import { authErrorMessage, classifyAuthError } from '../utils/authErrors'
import {
  OTP_EXPIRY_SECONDS,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SECONDS,
  clearPendingVerification,
  markOtpSent,
  secondsSinceOtpSent,
} from '../utils/otpState'
import './EmployeeLogin.css'

type RegisterStep = 'form' | 'verify_otp' | 'verified_waiting'

function StaffRegister() {
  const [theme, setTheme] = useState<AdminTheme>(loadAdminTheme)
  const [step, setStep] = useState<RegisterStep>('form')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [otp, setOtp] = useState('')
  const [cooldown, setCooldown] = useState(0)

  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [infoMessage, setInfoMessage] = useState('')

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => {
      setCooldown((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  function toggleTheme() {
    const next: AdminTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    saveAdminTheme(next)
  }

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setErrorMessage('')
    setInfoMessage('')

    const cleanEmail = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Enter the exact email address enrolled by your administrator.')
      return
    }
    if (password.length < 8) {
      setErrorMessage('Password must contain at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.')
      return
    }
    if (!supabase) {
      setErrorMessage(supabaseConfigError || 'Authentication is not configured.')
      return
    }

    setSubmitting(true)
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
      })

      if (error) {
        setErrorMessage(authErrorMessage(error))
        return
      }

      if (data.user && data.user.identities?.length === 0) {
        setErrorMessage(
          'An account with this email already exists. Invited employees must register a dedicated, unregistered email.'
        )
        return
      }

      markOtpSent(cleanEmail)
      setEmail(cleanEmail)
      setCooldown(OTP_RESEND_COOLDOWN_SECONDS)
      setOtp('')
      setStep('verify_otp')
    } catch (err) {
      setErrorMessage(authErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerifyOtpSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setErrorMessage('')
    setInfoMessage('')

    const cleanOtp = otp.replace(/\D/g, '')
    if (cleanOtp.length !== OTP_LENGTH) {
      setErrorMessage(`Enter the ${OTP_LENGTH}-digit verification code sent to ${email}.`)
      return
    }

    const elapsed = secondsSinceOtpSent(email)
    if (elapsed !== null && elapsed > OTP_EXPIRY_SECONDS) {
      setErrorMessage(authErrorMessage({ code: 'otp_expired' }))
      return
    }

    if (!supabase) {
      setErrorMessage('Authentication is not configured.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await supabase.auth.verifyOtp({
        email,
        token: cleanOtp,
        type: 'email',
      })

      if (error) {
        setErrorMessage(authErrorMessage(error))
        if (classifyAuthError(error) === 'expired_otp') setOtp('')
        return
      }

      clearPendingVerification(email)
      // Sign out the newly verified base account so the employee signs in fresh once activated.
      await supabase.auth.signOut().catch(() => undefined)
      setStep('verified_waiting')
    } catch (err) {
      setErrorMessage(authErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResendCode() {
    if (resending || cooldown > 0 || !supabase) return
    setErrorMessage('')
    setInfoMessage('')
    setResending(true)
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
      })
      if (error) {
        setErrorMessage(authErrorMessage(error))
        return
      }
      markOtpSent(email)
      setCooldown(OTP_RESEND_COOLDOWN_SECONDS)
      setInfoMessage('A fresh verification code has been sent to your email.')
    } catch (err) {
      setErrorMessage(authErrorMessage(err))
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="admin-login-page" data-admin-theme={theme}>
      <aside className="admin-login-brand" aria-label="GFH Corp Employee Registration">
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

          <span className="admin-login-pill">Employee Onboarding</span>
        </div>

        <div className="admin-login-copy">
          <h1>
            Dedicated Staff
            <br />
            Account Setup
          </h1>
          <p>
            For invited employees only. Register the exact email enrolled by
            your GFH Corp administrator and verify it via email code.
          </p>

          <div className="admin-login-highlights">
            <div className="admin-login-highlight">
              <strong>1. Administrator Enrollment First</strong>
              <span>
                Your email must be invited in Admin Staff Management before you
                register.
              </span>
            </div>
            <div className="admin-login-highlight">
              <strong>2. Verify Employee Email</strong>
              <span>
                No customer shopping history or delivery addresses are needed.
              </span>
            </div>
            <div className="admin-login-highlight">
              <strong>3. Wait for Activation</strong>
              <span>
                After verification, an administrator activates your access so you
                can sign in at Staff POS.
              </span>
            </div>
          </div>
        </div>

        <footer className="admin-login-footer">
          <span>© 2026 GFH Corp Management System</span>
          <Link to="/staff/login">Staff login</Link>
        </footer>
      </aside>

      <main className="admin-login-main">
        <div className="admin-login-topbar">
          <button
            type="button"
            className="admin-login-theme-btn"
            onClick={toggleTheme}
          >
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
        </div>

        <div className="admin-login-card">
          <span className="admin-portal-tag">Employee Enrollment</span>

          {step === 'form' && (
            <>
              <h2>Register invited email</h2>
              <p className="admin-login-subtitle">
                Enter the exact dedicated employee email created by your
                administrator.
              </p>

              {errorMessage && (
                <div className="admin-login-error" role="alert">
                  {errorMessage}
                </div>
              )}

              <form
                className="admin-login-form"
                onSubmit={handleRegisterSubmit}
                noValidate
              >
                <div className="admin-login-field">
                  <label htmlFor="staff-reg-email">Invited employee email</label>
                  <input
                    id="staff-reg-email"
                    type="email"
                    placeholder="employee@example.com"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="admin-login-field">
                  <label htmlFor="staff-reg-pw">Password (min. 8 characters)</label>
                  <div className="admin-login-pw-wrap">
                    <input
                      id="staff-reg-pw"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Choose a strong password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="admin-login-pw-toggle"
                      onClick={() => setShowPassword((p) => !p)}
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                <div className="admin-login-field">
                  <label htmlFor="staff-reg-confirm">Confirm password</label>
                  <input
                    id="staff-reg-confirm"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="admin-login-submit"
                  disabled={submitting}
                >
                  {submitting
                    ? 'Creating employee account...'
                    : 'Continue & Send Verification Code'}
                </button>
              </form>
            </>
          )}

          {step === 'verify_otp' && (
            <>
              <h2>Verify employee email</h2>
              <p className="admin-login-subtitle">
                Enter the {OTP_LENGTH}-digit code sent to <strong>{email}</strong>.
              </p>

              {errorMessage && (
                <div className="admin-login-error" role="alert">
                  {errorMessage}
                </div>
              )}
              {infoMessage && (
                <div className="admin-login-info" role="status">
                  {infoMessage}
                </div>
              )}

              <form
                className="admin-login-form"
                onSubmit={handleVerifyOtpSubmit}
                noValidate
              >
                <div className="admin-login-field">
                  <label htmlFor="staff-reg-otp">Verification code</label>
                  <input
                    id="staff-reg-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={OTP_LENGTH}
                    placeholder={`${OTP_LENGTH}-digit code`}
                    value={otp}
                    onChange={(e) =>
                      setOtp(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))
                    }
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="admin-login-submit"
                  disabled={submitting}
                >
                  {submitting ? 'Verifying code...' : 'Verify Employee Email'}
                </button>
              </form>

              <div
                style={{
                  marginTop: 14,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 13,
                }}
              >
                <button
                  type="button"
                  className="admin-login-pw-toggle"
                  disabled={resending || cooldown > 0}
                  onClick={() => void handleResendCode()}
                >
                  {cooldown > 0
                    ? `Resend code in ${cooldown}s`
                    : resending
                      ? 'Sending...'
                      : 'Resend code'}
                </button>
                <button
                  type="button"
                  className="admin-login-pw-toggle"
                  onClick={() => {
                    setStep('form')
                    setErrorMessage('')
                    setInfoMessage('')
                  }}
                >
                  Change email
                </button>
              </div>
            </>
          )}

          {step === 'verified_waiting' && (
            <>
              <h2>Email verified — awaiting activation</h2>
              <div className="admin-login-info" role="status" style={{ marginTop: 12 }}>
                <strong>{email}</strong> is verified. Ask your GFH Corp
                administrator to refresh the Staff Directory and activate your
                enrollment. Once activated, sign in fresh through the Staff POS
                Portal.
              </div>
              <div style={{ marginTop: 18 }}>
                <Link
                  to="/staff/login"
                  className="admin-login-submit"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textDecoration: 'none',
                  }}
                >
                  Go to Staff Sign In
                </Link>
              </div>
            </>
          )}

          <div className="admin-login-notice">
            <p>
              Already verified and activated?{' '}
              <Link to="/staff/login" style={{ fontWeight: 700 }}>
                Sign in to Staff POS
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

export default StaffRegister
