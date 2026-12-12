import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Link,
  Navigate,
  useNavigate,
} from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { authErrorMessage, classifyAuthError } from '../utils/authErrors'
import { normalizeEmail } from '../utils/storage'
import {
  clearRecoveryState,
  getRecoveryEmail,
  getVerifiedRecoveryEmail,
} from '../utils/recoveryState'
import './ResetPassword.css'

type SessionCheck = 'checking' | 'valid' | 'invalid'

function ResetPassword() {
  const navigate = useNavigate()

  const email = getRecoveryEmail()
  const verifiedEmail = getVerifiedRecoveryEmail()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] =
    useState(false)
  const [error, setError] = useState('')
  const [resetSuccessful, setResetSuccessful] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sessionCheck, setSessionCheck] = useState<SessionCheck>(
    email && verifiedEmail === email ? 'checking' : 'invalid'
  )

  // The recovery session must exist and belong to the verified account.
  useEffect(() => {
    if (sessionCheck !== 'checking') return
    let active = true

    async function check() {
      let valid = false
      try {
        const { data } = (await supabase?.auth.getSession()) ?? {
          data: { session: null },
        }
        valid =
          normalizeEmail(data.session?.user?.email || '') === verifiedEmail
      } catch {
        valid = false
      }

      if (!active) return
      if (!valid) {
        clearRecoveryState()
        await supabase?.auth.signOut().catch(() => undefined)
      }
      if (active) setSessionCheck(valid ? 'valid' : 'invalid')
    }

    void check()
    return () => {
      active = false
    }
  }, [sessionCheck, verifiedEmail])

  useEffect(() => {
    if (!resetSuccessful) return
    const timer = window.setTimeout(() => {
      navigate('/login', { replace: true })
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [resetSuccessful, navigate])

  if (!resetSuccessful && sessionCheck === 'invalid') {
    return <Navigate to="/forgot-password" replace />
  }

  if (!resetSuccessful && sessionCheck === 'checking') {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#475569',
        }}
      >
        Verifying your reset request...
      </div>
    )
  }

  async function handleReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setError('')

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      return
    }

    setSaving(true)
    try {
      const { data: current } = await supabase.auth.getSession()
      if (
        normalizeEmail(current.session?.user?.email || '') !== verifiedEmail
      ) {
        clearRecoveryState()
        await supabase.auth.signOut().catch(() => undefined)
        navigate('/forgot-password', { replace: true })
        return
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password,
      })

      if (updateError) {
        if (classifyAuthError(updateError) === 'expired_otp') {
          clearRecoveryState()
          await supabase.auth.signOut().catch(() => undefined)
          navigate('/forgot-password', { replace: true })
          return
        }
        setError(authErrorMessage(updateError))
        return
      }

      clearRecoveryState()
      await supabase.auth.signOut().catch(() => undefined)
      setPassword('')
      setConfirmPassword('')
      setResetSuccessful(true)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="reset-password-page">

      <header className="reset-password-header">

        <Link to="/" className="reset-password-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <Link to="/" className="reset-password-back-shop">
          ← Back to shop
        </Link>

      </header>

      <main className="reset-password-main">

        <div className="reset-password-card">

          {resetSuccessful ? (
            <>

              <div className="reset-password-success-icon">
                <svg
                  width="44"
                  height="44"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="m8 12 3 3 5-6" />
                </svg>
              </div>

              <div className="reset-password-heading">

                <h1>Password reset successful!</h1>

                <p>
                  Your password has been updated.
                  Redirecting you to the sign-in page.
                </p>

              </div>

              <Link
                to="/login"
                className="reset-password-continue-button"
                replace
              >
                Continue to sign in
              </Link>

            </>
          ) : (
            <>

              <div className="reset-password-icon">
                <svg
                  width="36"
                  height="36"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect
                    x="4"
                    y="10"
                    width="16"
                    height="12"
                    rx="2"
                  />
                  <path d="M8 10V6a4 4 0 0 1 8 0v4" />
                  <path d="M12 15v3" />
                </svg>
              </div>

              <div className="reset-password-heading">

                <h1>Reset your password</h1>

                <p>
                  Create a new password for your account.
                </p>

              </div>

              <form
                className="reset-password-form"
                onSubmit={handleReset}
              >

                <div className="reset-password-form-group">

                  <label htmlFor="new-password">
                    New password
                    <span className="reset-required"> *</span>
                  </label>

                  <div className="reset-password-input-wrapper">

                    <input
                      id="new-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter new password"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value)
                        setError('')
                      }}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />

                    <button
                      type="button"
                      className="reset-password-toggle"
                      onClick={() =>
                        setShowPassword(!showPassword)
                      }
                      aria-label={
                        showPassword
                          ? 'Hide new password'
                          : 'Show new password'
                      }
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>

                  </div>

                  <small
                    className={
                      password.length >= 8
                        ? 'reset-password-valid'
                        : 'reset-password-hint'
                    }
                  >
                    {password.length >= 8 ? '✓ ' : ''}
                    At least 8 characters
                  </small>

                </div>

                <div className="reset-password-form-group">

                  <label htmlFor="confirm-new-password">
                    Confirm new password
                    <span className="reset-required"> *</span>
                  </label>

                  <div className="reset-password-input-wrapper">

                    <input
                      id="confirm-new-password"
                      type={
                        showConfirmPassword
                          ? 'text'
                          : 'password'
                      }
                      placeholder="Confirm new password"
                      value={confirmPassword}
                      onChange={(event) => {
                        setConfirmPassword(event.target.value)
                        setError('')
                      }}
                      autoComplete="new-password"
                      required
                    />

                    <button
                      type="button"
                      className="reset-password-toggle"
                      onClick={() =>
                        setShowConfirmPassword(
                          !showConfirmPassword
                        )
                      }
                      aria-label={
                        showConfirmPassword
                          ? 'Hide confirmation password'
                          : 'Show confirmation password'
                      }
                    >
                      {showConfirmPassword ? 'Hide' : 'Show'}
                    </button>

                  </div>

                  {confirmPassword.length > 0 && (
                    <small
                      className={
                        password === confirmPassword
                          ? 'reset-password-valid'
                          : 'reset-password-invalid'
                      }
                    >
                      {password === confirmPassword
                        ? '✓ Passwords match'
                        : 'Passwords do not match'}
                    </small>
                  )}

                </div>

                {error && (
                  <div
                    className="reset-password-error"
                    role="alert"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  className="reset-password-submit-button"
                  disabled={saving}
                  aria-busy={saving}
                >
                  {saving ? 'Saving...' : 'Reset password'}
                </button>

              </form>

              <div className="reset-password-divider" />

              <Link
                to="/login"
                className="reset-password-back-login"
              >
                ← Back to sign in
              </Link>

            </>
          )}

        </div>

      </main>

      <footer className="reset-password-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>

    </div>
  )
}

export default ResetPassword
