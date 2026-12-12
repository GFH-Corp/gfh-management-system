import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { authErrorMessage, classifyAuthError } from '../utils/authErrors'
import { normalizeEmail } from '../utils/storage'
import {
  clearRecoveryState,
  getRecoveryEmail,
  isRecoveryActive,
  markRecoveryCodeSent,
  recoveryCooldownRemaining,
  setRecoveryEmail,
} from '../utils/recoveryState'
import './ForgotPassword.css'

function ForgotPassword() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    // Starting recovery again discards any earlier recovery session.
    if (isRecoveryActive()) {
      clearRecoveryState()
      supabase?.auth.signOut().catch(() => undefined)
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    setError('')

    const cleanEmail = normalizeEmail(email)
    if (!cleanEmail) {
      setError('Please enter your email address.')
      return
    }

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      return
    }

    // Do not re-send while the 60-second cooldown for this email is running.
    if (getRecoveryEmail() === cleanEmail && recoveryCooldownRemaining() > 0) {
      navigate('/verify-reset-code', { state: { email: cleanEmail } })
      return
    }

    setSending(true)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        cleanEmail
      )

      // Unknown accounts do not produce an error, and every failure other than
      // rate limiting / network problems is hidden, so the response never
      // reveals whether an account exists.
      const kind = resetError ? classifyAuthError(resetError) : null
      if (kind === 'network' || kind === 'rate_limit') {
        setError(authErrorMessage(resetError))
        return
      }

      clearRecoveryState()
      setRecoveryEmail(cleanEmail)
      markRecoveryCodeSent()
      navigate('/verify-reset-code', { state: { email: cleanEmail } })
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="forgot-password-page">

      <header className="forgot-password-header">

        <Link to="/" className="forgot-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <Link to="/" className="forgot-back-shop">
          ← Back to shop
        </Link>

      </header>

      <main className="forgot-password-main">

        <div className="forgot-password-card">

          <div className="forgot-password-icon">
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
              <circle cx="8" cy="15" r="5" />
              <path d="m11.5 11.5 9-9" />
              <path d="m17 6 3 3" />
              <path d="m14 9 3 3" />
            </svg>
          </div>

          <div className="forgot-heading">

            <h1>Forgot password?</h1>

            <p>
              Enter your registered email address
              to receive a password reset verification
              code.
            </p>

          </div>

          {error && (
            <p
              role="alert"
              style={{ textAlign: 'center', color: '#b91c1c', margin: '0 0 12px' }}
            >
              {error}
            </p>
          )}

          <form
            className="forgot-password-form"
            onSubmit={handleSubmit}
          >

            <div className="forgot-form-group">

              <label htmlFor="forgot-email">
                Email address
              </label>

              <input
                id="forgot-email"
                type="email"
                placeholder="Enter your email address"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setError('')
                }}
                autoComplete="email"
                required
              />

            </div>

            <button
              type="submit"
              className="forgot-submit-button"
              disabled={sending}
              aria-busy={sending}
            >
              {sending ? 'Sending...' : 'Send verification code'}
            </button>

          </form>

          <div className="forgot-divider" />

          <Link
            to="/login"
            className="forgot-back-login"
          >
            ← Back to sign in
          </Link>

        </div>

      </main>

      <footer className="forgot-password-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>

    </div>
  )
}

export default ForgotPassword
