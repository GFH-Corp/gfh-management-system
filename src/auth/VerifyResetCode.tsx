import { useState, useRef, useEffect } from 'react'
import type { FormEvent } from 'react'
import {
  Link,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { authErrorMessage, classifyAuthError } from '../utils/authErrors'
import { OTP_LENGTH } from '../utils/otpState'
import { normalizeEmail } from '../utils/storage'
import {
  RECOVERY_EXPIRY_SECONDS,
  RECOVERY_RESEND_COOLDOWN_SECONDS,
  clearRecoveryState,
  getRecoveryEmail,
  markRecoveryCodeSent,
  markRecoveryVerified,
  recoveryCooldownRemaining,
  recoverySecondsSinceSent,
  setRecoveryEmail,
} from '../utils/recoveryState'
import './VerifyResetCode.css'

function VerifyResetCode() {
  const location = useLocation()
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)

  const stateEmail =
    typeof location.state?.email === 'string' ? location.state.email : ''
  const email = normalizeEmail(stateEmail || getRecoveryEmail())

  const [otp, setOtp] = useState('')
  const [focused, setFocused] = useState(false)
  const [cooldown, setCooldown] = useState(() =>
    email ? recoveryCooldownRemaining() : 0
  )
  const [error, setError] = useState('')
  const [message, setMessage] = useState(
    email
      ? 'If an account exists for this email, a verification code has been sent.'
      : ''
  )
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)

  useEffect(() => {
    if (stateEmail) setRecoveryEmail(stateEmail)
  }, [stateEmail])

  useEffect(() => {
    if (cooldown <= 0) return

    const timer = window.setTimeout(() => {
      setCooldown((previous) => previous - 1)
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [cooldown])

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (verifying) return
    setError('')
    setMessage('')

    if (!email) {
      setError('Please request a password reset code first.')
      return
    }

    if (otp.length !== OTP_LENGTH) {
      setError(`Please enter all ${OTP_LENGTH} digits.`)
      inputRef.current?.focus()
      return
    }

    const elapsed = recoverySecondsSinceSent()
    if (elapsed !== null && elapsed > RECOVERY_EXPIRY_SECONDS) {
      setError(authErrorMessage({ code: 'otp_expired' }))
      return
    }

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      return
    }

    setVerifying(true)
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: otp,
        type: 'recovery',
      })

      if (verifyError) {
        setError(authErrorMessage(verifyError))
        if (classifyAuthError(verifyError) === 'expired_otp') setOtp('')
        return
      }

      // The session must belong to the account the code was requested for.
      const sessionEmail = normalizeEmail(data.user?.email || '')
      if (!data.session || sessionEmail !== email) {
        await supabase.auth.signOut().catch(() => undefined)
        clearRecoveryState()
        setError(authErrorMessage({ code: 'otp_expired' }))
        return
      }

      setRecoveryEmail(email)
      markRecoveryVerified(email)
      navigate('/reset-password', { replace: true })
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setVerifying(false)
    }
  }

  async function handleResend() {
    if (cooldown > 0 || resending || !email) return
    setError('')
    setMessage('')

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      return
    }

    setResending(true)
    try {
      const { error: resendError } = await supabase.auth.resetPasswordForEmail(
        email
      )

      const kind = resendError ? classifyAuthError(resendError) : null
      if (kind === 'rate_limit') {
        setError(authErrorMessage(resendError))
        setCooldown(RECOVERY_RESEND_COOLDOWN_SECONDS)
        return
      }
      if (kind === 'network') {
        setError(authErrorMessage(resendError))
        return
      }

      markRecoveryCodeSent()
      setOtp('')
      setMessage(
        'If an account exists for this email, a new verification code has been sent.'
      )
      setCooldown(RECOVERY_RESEND_COOLDOWN_SECONDS)
      inputRef.current?.focus()
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="reset-code-page">

      <header className="reset-code-header">

        <Link to="/" className="reset-code-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <Link to="/" className="reset-code-back-shop">
          ← Back to shop
        </Link>

      </header>

      <main className="reset-code-main">

        <div className="reset-code-card">

          <div className="reset-code-icon">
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

          <div className="reset-code-heading">

            <h1>Verify your identity</h1>

            <p>
              Enter the password reset
              code sent to:
            </p>

            <strong>
              {email || 'Your registered email address'}
            </strong>

          </div>

          <form
            className="reset-code-form"
            onSubmit={handleVerify}
          >

            <label htmlFor="password-reset-code">
              Verification code
            </label>

            <div className="reset-code-otp-wrapper">

              <div
                className="reset-code-otp-boxes"
                aria-hidden="true"
              >

                {Array.from({ length: OTP_LENGTH }, (_, index) => (
                  <div
                    key={index}
                    className={[
                      'reset-code-otp-box',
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
                id="password-reset-code"
                className="reset-code-otp-input"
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

            <p className="reset-code-expiration">
              Verification code expires in 10 minutes.
            </p>

            {error && (
              <div
                className="reset-code-error"
                role="alert"
              >
                {error}
              </div>
            )}

            {message && (
              <div
                className="reset-code-message"
                role="status"
              >
                {message}
              </div>
            )}

            <button
              type="submit"
              className="reset-code-submit-button"
              disabled={verifying}
              aria-busy={verifying}
            >
              {verifying ? 'Verifying...' : 'Verify code'}
            </button>

          </form>

          <div className="reset-code-resend">

            <span>Didn't receive the code?</span>

            <button
              type="button"
              disabled={cooldown > 0 || resending || !email}
              onClick={handleResend}
            >
              {cooldown > 0
                ? `Resend in ${cooldown}s`
                : resending ? 'Sending...' : 'Resend code'}
            </button>

          </div>

          <div className="reset-code-divider" />

          <Link
            to="/login"
            className="reset-code-back-login"
          >
            ← Back to sign in
          </Link>

        </div>

      </main>

      <footer className="reset-code-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>

    </div>
  )
}

export default VerifyResetCode
