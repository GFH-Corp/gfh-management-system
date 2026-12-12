import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCheckout } from '../context/CheckoutContext'
import './AccountNav.css'

export function AccountNav() {
  const navigate = useNavigate()
  const { customer, signOut } = useCheckout()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')

  async function handleSignOut() {
    if (signingOut) return
    setSignOutError('')
    setSigningOut(true)
    const result = await signOut()
    setSigningOut(false)

    if (result.ok) {
      navigate('/', { replace: true })
      return
    }

    setSignOutError(
      result.message || 'Unable to sign out right now. Please try again.'
    )
  }

  if (!customer) {
    return (
      <div className="account-nav">
        <Link to="/login" className="account-nav-sign-in">
          Sign in
        </Link>
      </div>
    )
  }

  const fullName = `${customer.firstName} ${customer.lastName}`.trim()

  return (
    <div className="account-nav" aria-label="Customer account">
      <Link to="/account" className="account-nav-summary">
        <span className="account-nav-label">
          {fullName || 'Customer account'}
        </span>
        <span className="account-nav-email">{customer.email}</span>
      </Link>
      <button
        type="button"
        className="account-nav-sign-out"
        disabled={signingOut}
        aria-busy={signingOut}
        onClick={handleSignOut}
      >
        {signingOut ? 'Signing out...' : 'Sign out'}
      </button>
      {signOutError && (
        <span role="alert" style={{ color: '#fecaca', fontSize: '12px' }}>
          {signOutError}
        </span>
      )}
    </div>
  )
}

export default AccountNav
