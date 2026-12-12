import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { clearRecoveryState } from '../utils/recoveryState'
import { useCheckout } from '../context/CheckoutContext'
import {
  isProfileComplete,
  takeOAuthDestination,
} from '../utils/customerProfile'
import {
  resolveCustomerPostAuthRoute,
  sanitizeCustomerDestination,
} from '../utils/customerRedirect.ts'

const CALLBACK_TIMEOUT_MS = 15000

function readCallbackError(): string | null {
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const code = query.get('error') || hash.get('error')
  if (!code) return null

  if (code === 'access_denied') {
    return 'Google sign-in was cancelled. You can try again or sign in with your email and password.'
  }
  return 'Google sign-in could not be completed. Please try again.'
}

function AuthCallback() {
  const navigate = useNavigate()
  const { refreshCustomer } = useCheckout()
  const handled = useRef(false)
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (handled.current) return
    handled.current = true

    function fail(message: string) {
      takeOAuthDestination()
      setFailure(message)
      window.setTimeout(
        () => navigate('/login', { replace: true, state: { oauthError: message } }),
        2500
      )
    }

    async function finish() {
      const callbackError = readCallbackError()
      if (callbackError) {
        fail(callbackError)
        return
      }

      if (!supabase) {
        fail('Authentication is not configured. Please contact support.')
        return
      }

      try {
        // Waits for supabase-js to process the OAuth response in the URL.
        let { data } = await supabase.auth.getSession()

        if (!data.session) {
          data = await new Promise((resolve) => {
            const timer = window.setTimeout(() => {
              listener.subscription.unsubscribe()
              resolve({ session: null })
            }, CALLBACK_TIMEOUT_MS)
            const { data: listener } = supabase!.auth.onAuthStateChange(
              (_event, session) => {
                if (!session) return
                window.clearTimeout(timer)
                listener.subscription.unsubscribe()
                resolve({ session })
              }
            )
          })
        }

        const session = data.session
        if (!session?.user) {
          fail('Google sign-in could not be completed. Please try again.')
          return
        }

        // A leftover password-recovery flag must not hide this new session.
        clearRecoveryState()

        // Strict database check: explicit 'customer' role plus a profile row.
        // On denial or failure the session is signed out by the context.
        const result = await refreshCustomer()
        if (result.status !== 'ok') {
          await supabase.auth.signOut().catch(() => undefined)
          fail(
            result.status === 'denied'
              ? 'This account cannot sign in through the customer portal.'
              : 'We could not verify your account. Please try again.'
          )
          return
        }

        const destination = sanitizeCustomerDestination(takeOAuthDestination())
        const nextRoute = resolveCustomerPostAuthRoute(
          isProfileComplete(result.customer),
          destination
        )
        navigate(nextRoute.to, { replace: true, state: nextRoute.state })
      } catch {
        fail('Google sign-in could not be completed. Please try again.')
      }
    }

    void finish()
    // Runs once (guarded by a ref); refreshCustomer is intentionally omitted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate])

  return (
    <div
      role={failure ? 'alert' : 'status'}
      aria-live="polite"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        alignItems: 'center',
        justifyContent: 'center',
        color: failure ? '#b91c1c' : '#475569',
        padding: 24,
        textAlign: 'center',
      }}
    >
      <span>{failure || 'Completing Google sign-in...'}</span>
      {failure && <Link to="/login">Back to sign in</Link>}
    </div>
  )
}

export default AuthCallback
