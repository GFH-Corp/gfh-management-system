import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useCheckout } from '../context/CheckoutContext'
import { isProfileComplete } from '../utils/customerProfile'

/**
 * Guards customer-only routes. Waits for the Supabase session to be restored
 * before deciding, so a page refresh never bounces a signed-in customer.
 */
export function ProtectedCustomerRoute({ children }: { children: ReactNode }) {
  const { customer, authLoading } = useCheckout()
  const location = useLocation()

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
          fontFamily: 'inherit',
        }}
      >
        Loading your account…
      </div>
    )
  }

  if (!customer) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    )
  }

  // Google sign-in users must finish their personal details first.
  if (!isProfileComplete(customer)) {
    return (
      <Navigate
        to="/auth/complete-profile"
        replace
        state={{ from: location.pathname + location.search }}
      />
    )
  }

  return <>{children}</>
}

export default ProtectedCustomerRoute
