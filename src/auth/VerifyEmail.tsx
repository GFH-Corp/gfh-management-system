
import { useState, useRef, useEffect } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { authErrorMessage, classifyAuthError } from '../utils/authErrors'
import {
  OTP_EXPIRY_SECONDS,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SECONDS,
  clearPendingVerification,
  getPendingVerificationEmail,
  markOtpSent,
  secondsSinceOtpSent,
  setPendingVerificationEmail,
} from '../utils/otpState'
import './VerifyEmail.css'

function remainingCooldown(email: string): number {
  const elapsed = secondsSinceOtpSent(email)
  if (elapsed === null) return 0
  return Math.max(0, OTP_RESEND_COOLDOWN_SECONDS - elapsed)
}

function VerifyEmail() {
  const location = useLocation()
  const stateEmail =
    typeof location.state?.email === 'string' ? location.state.email : ''
  const email = stateEmail || getPendingVerificationEmail()

  const inputRef = useRef<HTMLInputElement>(null)
  const [otp, setOtp] = useState('')
  const [focused, setFocused] = useState(false)
  const [cooldown, setCooldown] = useState(() =>
    email ? remainingCooldown(email) : 0
  )
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [verified, setVerified] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)

  useEffect(() => {
    if (stateEmail) setPendingVerificationEmail(stateEmail)
  }, [stateEmail])

  useEffect(() => {
    if (cooldown <= 0) return

    const timer = window.setTimeout(() => {
      setCooldown((previous) => previous - 1)
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [cooldown])

  if (!email) {
    return <Navigate to="/register" replace />
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (verifying) return
    setError('')
    setMessage('')

    if (otp.length !== OTP_LENGTH) {
      setError(`Please enter all ${OTP_LENGTH} digits.`)
      inputRef.current?.focus()
      return
    }

    const elapsed = secondsSinceOtpSent(email)
    if (elapsed !== null && elapsed > OTP_EXPIRY_SECONDS) {
      setError(authErrorMessage({ code: 'otp_expired' }))
      return
    }

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      return
    }

    setVerifying(true)
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: otp,
        type: 'email',
      })

      if (verifyError) {
        setError(authErrorMessage(verifyError))
        if (classifyAuthError(verifyError) === 'expired_otp') setOtp('')
        return
      }

      clearPendingVerification(email)
      setVerified(true)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setVerifying(false)
    }
  }

  async function handleResend() {
    if (cooldown > 0 || resending) return
    setError('')
    setMessage('')

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      return
    }

    setResending(true)
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email,
      })

      if (resendError) {
        setError(authErrorMessage(resendError))
        if (classifyAuthError(resendError) === 'rate_limit') {
          setCooldown(OTP_RESEND_COOLDOWN_SECONDS)
        }
        return
      }

      markOtpSent(email)
      setOtp('')
      setMessage('A new verification code has been sent to your email.')
      setCooldown(OTP_RESEND_COOLDOWN_SECONDS)
      inputRef.current?.focus()
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setResending(false)
    }
  }
  if (verified) {
    return (
      <div className="verify-email-page">

        <header className="verify-email-header">

          <Link to="/" className="verify-brand">
            <strong>GFH Corp</strong>
            <span>FOOD & BEVERAGES</span>
          </Link>

          <Link to="/" className="verify-back-shop">
            ← Back to shop
          </Link>

        </header>

        <main className="verify-email-main">

          <div className="verify-email-card">

            <div className="verify-success-icon">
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

            <div className="verify-heading">
              <h1>Email verified successfully!</h1>

              <p>
                Your account is now active and you
                are signed in.
              </p>

              <strong>{email}</strong>
            </div>

            <div className="verify-divider" />

            <p className="verify-success-description">
              You can now continue shopping.
            </p>

            <Link
              to="/products"
              className="verify-continue-button"
            >
              Continue to shop
            </Link>

          </div>

        </main>

        <footer className="verify-email-footer">
          © 2026 GFH Corp. All rights reserved.
        </footer>

      </div>
    )
  }

  return (
    <div className="verify-email-page">

      <header className="verify-email-header">
        <Link to="/" className="verify-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <Link to="/" className="verify-back-shop">
          ← Back to shop
        </Link>
      </header>

      <main className="verify-email-main">

        <div className="verify-email-card">

          <div className="verify-email-icon">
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
                x="2"
                y="4"
                width="20"
                height="16"
                rx="3"
              />
              <path d="m3 6 9 7 9-7" />
            </svg>
          </div>

          <div className="verify-heading">
            <h1>Verify your email</h1>

            <p>
              Enter the six-digit verification code
              sent to your email address.
            </p>

            <strong>{email || 'your registered email address'}</strong>          </div>

          <form
            className="verify-email-form"
            onSubmit={handleVerify}
          >

            <label htmlFor="verification-code">
              Verification code
            </label>

            <div className="verify-otp-wrapper">

              <div
                className="verify-otp-boxes"
                aria-hidden="true"
              >
                {Array.from({ length: OTP_LENGTH }, (_, index) => (
                  <div
                    key={index}
                    className={[
                      'verify-otp-box',
                      focused &&
                      index === Math.min(otp.length, OTP_LENGTH - 1)
                        ? 'active'
                        : '',
                      error ? 'invalid' : '',
                    ].join(' ')}
                  >
                    {otp[index] || ''}
                  </div>
                ))}
              </div>

              <input
                ref={inputRef}
                id="verification-code"
                className="verify-otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={otp}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(event) => {
                  setOtp(
                    event.target.value
                      .replace(/\D/g, '')
                      .slice(0, OTP_LENGTH)
                  )

                  setError('')
                  setMessage('')
                }}
              />

            </div>

            <p className="verify-expiration">
              Verification code expires in 10 minutes.
            </p>

            {error && (
              <div className="verify-error" role="alert">
                {error}
              </div>
            )}

            {message && (
              <div className="verify-message" role="status">
                {message}
              </div>
            )}

            <button
              type="submit"
              className="verify-submit-button"
              disabled={verifying}
              aria-busy={verifying}
            >
              {verifying ? 'Verifying...' : 'Verify email'}
            </button>

          </form>

          <div className="verify-resend">

            <span>Didn't receive the code?</span>

            <button
              type="button"
              disabled={cooldown > 0 || resending}
              onClick={handleResend}
            >
              {cooldown > 0
                ? `Resend in ${cooldown}s`
                : resending ? 'Sending...' : 'Resend code'}
            </button>

          </div>

          <div className="verify-divider" />

          <Link
            to="/login"
            className="verify-back-login"
          >
            ← Back to sign in
          </Link>

        </div>

      </main>

      <footer className="verify-email-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>

    </div>
  )
}

export default VerifyEmail
