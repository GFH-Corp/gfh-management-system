import { Link } from 'react-router-dom'
import AccountNav from '../components/AccountNav'
import { useCart } from '../context/CartContext'
import { useCheckout } from '../context/CheckoutContext'
import './NotFound.css'

function NotFound() {
  const { cartCount } = useCart()
  const { customer } = useCheckout()

  return (
    <div className="not-found-page">
      <header className="not-found-header">
        <Link to={customer ? '/products' : '/'} className="not-found-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <nav className="not-found-navigation">
          {!customer && <Link to="/">Home</Link>}
          <Link to="/products">Products</Link>
        </nav>

        <div className="not-found-header-actions">
          <Link
            to="/cart"
            className="not-found-cart-link"
            aria-label="Shopping cart"
          >
            🛒 {cartCount}
          </Link>
          <AccountNav />
        </div>
      </header>

      <main className="not-found-main">
        <div className="not-found-card">
          <span className="not-found-code">404</span>
          <h1>Page not found</h1>
          <p>
            The page you requested could not be found or is not available.
          </p>

          <div className="not-found-actions">
            {!customer && (
              <Link to="/" className="not-found-primary">
                Back to home
              </Link>
            )}
            <Link
              to="/products"
              className={customer ? 'not-found-primary' : 'not-found-secondary'}
            >
              Browse products
            </Link>
          </div>
        </div>
      </main>

      <footer className="not-found-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>
    </div>
  )
}

export default NotFound
