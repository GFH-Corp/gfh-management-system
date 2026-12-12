
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, supabaseConfigError } from '../lib/supabaseClient'
import { authErrorMessage } from '../utils/authErrors'
import { markOtpSent, setPendingVerificationEmail } from '../utils/otpState'
import './CustomerRegister.css'

function CustomerRegister() {
    const navigate = useNavigate()
  
    const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [agreeToTerms, setAgreeToTerms] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError('')

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.')
      return
    }

    if (!firstName.trim() || !lastName.trim()) {
      setError('Please enter your first and last name.')
      return
    }

    if (!/^9\d{9}$/.test(phone)) {
      setError('Please enter a valid Philippine mobile number.')
      return
    }

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    if (!agreeToTerms) {
      setError('Please accept the Terms and Privacy Policy.')
      return
    }

    if (!supabase) {
      setError(supabaseConfigError || 'Authentication is not configured.')
      return
    }

    const cleanEmail = email.trim()
    setSubmitting(true)

    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          // Read by the database profile trigger.
          data: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            phone: `+63${phone}`,
          },
        },
      })

      if (signUpError) {
        setError(authErrorMessage(signUpError))
        return
      }

      // Supabase hides existing confirmed emails by returning no identities.
      if (data.user && data.user.identities?.length === 0) {
        setError(authErrorMessage({ code: 'user_already_exists' }))
        return
      }

      setPendingVerificationEmail(cleanEmail)
      markOtpSent(cleanEmail)
      navigate('/verify-email', { state: { email: cleanEmail } })
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="customer-register-page">

      <header className="customer-register-header">
        <Link to="/" className="register-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <Link to="/" className="register-back-shop">
          ← Back to shop
        </Link>
      </header>

      <main className="customer-register-main">

        <div className="customer-register-card">

          <div className="register-heading">
            <h1>Create an account</h1>
            <p>Register to start placing your orders.</p>
          </div>

          <form
            className="customer-register-form"
            onSubmit={handleRegister}
          >

            <div className="register-name-row">

              <div className="register-form-group">
                <label htmlFor="first-name">
                  First name <span>*</span>
                </label>

                <input
                  id="first-name"
                  type="text"
                  placeholder="First name"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  autoComplete="given-name"
                  required
                />
              </div>

              <div className="register-form-group">
                <label htmlFor="last-name">
                  Last name <span>*</span>
                </label>

                <input
                  id="last-name"
                  type="text"
                  placeholder="Last name"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  autoComplete="family-name"
                  required
                />
              </div>

            </div>

            <div className="register-form-group">
              <label htmlFor="register-email">
                Email address <span>*</span>
              </label>

              <input
                id="register-email"
                type="email"
                placeholder="Enter your email address"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div className="register-form-group">
              <label htmlFor="register-phone">
                Contact number <span>*</span>
              </label>

              <div className="register-phone-wrapper">
                <span className="register-country-code">
                  🇵🇭 +63
                </span>

                <input
                  id="register-phone"
                  type="tel"
                  inputMode="numeric"
                  placeholder="9XX XXX XXXX"
                  value={phone}
                  maxLength={10}
                  onChange={(event) =>
                    setPhone(
                      event.target.value.replace(/\D/g, '')
                    )
                  }
                  autoComplete="tel-national"
                  required
                />
              </div>
            </div>

            <div className="register-form-group">
              <label htmlFor="register-password">
                Password <span>*</span>
              </label>

              <div className="register-password-wrapper">
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Create a password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />

                <button
                  type="button"
                  className="register-password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>

              <small
                className={
                  password.length >= 8
                    ? 'register-valid-message'
                    : 'register-password-hint'
                }
              >
                {password.length >= 8 ? '✓ ' : ''}
                At least 8 characters
              </small>
            </div>

            <div className="register-form-group">
              <label htmlFor="confirm-password">
                Confirm password <span>*</span>
              </label>

              <div className="register-password-wrapper">
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="Confirm your password"
                  value={confirmPassword}
                  onChange={(event) =>
                    setConfirmPassword(event.target.value)
                  }
                  autoComplete="new-password"
                  required
                />

                <button
                  type="button"
                  className="register-password-toggle"
                  onClick={() =>
                    setShowConfirmPassword(!showConfirmPassword)
                  }
                  aria-label={
                    showConfirmPassword
                      ? 'Hide confirmed password'
                      : 'Show confirmed password'
                  }
                >
                  {showConfirmPassword ? 'Hide' : 'Show'}
                </button>
              </div>

              {confirmPassword && (
                <small
                  className={
                    password === confirmPassword
                      ? 'register-valid-message'
                      : 'register-invalid-message'
                  }
                >
                  {password === confirmPassword
                    ? '✓ Passwords match'
                    : 'Passwords do not match'}
                </small>
              )}
            </div>

            <label className="register-terms">
              <input
                type="checkbox"
                checked={agreeToTerms}
                onChange={(event) =>
                  setAgreeToTerms(event.target.checked)
                }
                required
              />

              <span>
                I agree to the{' '}
                <strong>Terms and Conditions</strong>
                {' '}and{' '}
                <strong>Privacy Policy</strong>.
              </span>
            </label>

            {error && (
              <div className="register-error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="register-submit-button"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? 'Creating account...' : 'Create account'}
            </button>

          </form>

          <div className="register-divider" />

          <div className="register-login-prompt">
            Already have an account?{' '}
            <Link to="/login">Sign in</Link>
          </div>

        </div>

      </main>

      <footer className="customer-register-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>

    </div>
  )
}

export default CustomerRegister
