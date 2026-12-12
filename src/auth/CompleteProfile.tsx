import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useCheckout } from '../context/CheckoutContext'
import { supabase } from '../lib/supabaseClient'
import {
  isProfileComplete,
  namesFromUser,
  saveCustomerProfile,
} from '../utils/customerProfile'
import { sanitizeCustomerDestination } from '../utils/customerRedirect.ts'
import './CustomerRegister.css'

function CompleteProfile() {
  const navigate = useNavigate()
  const location = useLocation()
  const { customer, authLoading, signOut, refreshCustomer } = useCheckout()

  const destination = sanitizeCustomerDestination(location.state?.from)

  const [firstName, setFirstName] = useState(customer?.firstName ?? '')
  const [lastName, setLastName] = useState(customer?.lastName ?? '')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Google details only prefill fields that the database profile leaves empty.
  useEffect(() => {
    let active = true
    supabase?.auth
      .getUser()
      .then(({ data }) => {
        if (!active || !data.user) return
        const prefill = namesFromUser(data.user)
        setFirstName((value) => value || prefill.firstName)
        setLastName((value) => value || prefill.lastName)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  if (authLoading) {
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
        Loading your account...
      </div>
    )
  }

  if (!customer) {
    return <Navigate to="/login" replace />
  }

  if (isProfileComplete(customer) && !submitting) {
    return <Navigate to={destination} replace />
  }

  const current = customer

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError('')

    if (!firstName.trim() || !lastName.trim()) {
      setError('Please enter your first and last name.')
      return
    }

    if (!/^9\d{9}$/.test(phone)) {
      setError('Please enter a valid Philippine mobile number.')
      return
    }

    setSubmitting(true)
    const saved = await saveCustomerProfile(current.id, {
      firstName,
      lastName,
      phoneDigits: phone,
    })

    // Success is reported only after the database confirms the saved row.
    if (!saved) {
      setSubmitting(false)
      setError('We could not save your details. Please try again.')
      return
    }

    const refreshed = await refreshCustomer()
    if (refreshed.status !== 'ok' || !isProfileComplete(refreshed.customer)) {
      setSubmitting(false)
      setError('We could not confirm your saved details. Please try again.')
      return
    }

    navigate(destination, { replace: true })
  }

  async function handleCancel() {
    await signOut()
    navigate('/login', { replace: true })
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
            <h1>Complete your profile</h1>
            <p>
              Signed in as {current.email}. Please add the details we
              need to process your orders.
            </p>
          </div>

          <form
            className="customer-register-form"
            onSubmit={handleSubmit}
          >

            <div className="register-name-row">

              <div className="register-form-group">
                <label htmlFor="profile-first-name">
                  First name <span>*</span>
                </label>
                <input
                  id="profile-first-name"
                  type="text"
                  placeholder="First name"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  autoComplete="given-name"
                  required
                />
              </div>

              <div className="register-form-group">
                <label htmlFor="profile-last-name">
                  Last name <span>*</span>
                </label>
                <input
                  id="profile-last-name"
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
              <label htmlFor="profile-phone">
                Contact number <span>*</span>
              </label>

              <div className="register-phone-wrapper">
                <span className="register-country-code">
                  🇵🇭 +63
                </span>

                <input
                  id="profile-phone"
                  type="tel"
                  inputMode="numeric"
                  placeholder="9XX XXX XXXX"
                  value={phone}
                  maxLength={10}
                  onChange={(event) =>
                    setPhone(event.target.value.replace(/\D/g, ''))
                  }
                  autoComplete="tel-national"
                  required
                />
              </div>
            </div>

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
              {submitting ? 'Saving...' : 'Save and continue'}
            </button>

          </form>

          <div className="register-login-prompt">
            <button
              type="button"
              onClick={handleCancel}
              disabled={submitting}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'inherit',
                textDecoration: 'underline',
                cursor: 'pointer',
                font: 'inherit',
              }}
            >
              Sign out
            </button>
          </div>

        </div>

      </main>

    </div>
  )
}

export default CompleteProfile
