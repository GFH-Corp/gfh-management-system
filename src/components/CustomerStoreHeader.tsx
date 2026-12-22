import { Link } from 'react-router-dom'
import AccountNav from './AccountNav'
import './CustomerStoreHeader.css'

type CustomerStoreHeaderProps = {
  cartCount: number
  showHome?: boolean
}

export function CartIcon({ size = 21 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3h2l2.6 12.4a1.5 1.5 0 0 0 1.5 1.2h9.7a1.5 1.5 0 0 0 1.5-1.1L22 7H6" />
      <circle cx="9.5" cy="20.5" r="1.5" />
      <circle cx="18" cy="20.5" r="1.5" />
    </svg>
  )
}

export default function CustomerStoreHeader({ cartCount, showHome = false }: CustomerStoreHeaderProps) {
  return (
    <header className="account-header">
      <Link to={showHome ? '/' : '/products'} className="account-brand">
        <h2>GFH Corp</h2>
        <span>FOOD &amp; BEVERAGES</span>
      </Link>

      <nav className="account-header-nav" aria-label="Store navigation">
        {showHome && <Link className="account-home-link" to="/">Home</Link>}
        <Link to="/products" className="account-products-link">
          <svg
            width="23"
            height="23"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 10v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10" />
            <path d="M9.5 21v-7h5v7M2 8l2-5h16l2 5" fill="#bce5ff" />
            <path d="M2 8v1a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0V8ZM7 9l1-6m4 6V3m5 6-1-6" />
          </svg>
          Products
          <svg
            className="account-products-arrow"
            width="17"
            height="17"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 10h14m-6-6 6 6-6 6" />
          </svg>
        </Link>
      </nav>

      <div className="account-header-actions">
        <Link
          to="/cart"
          className="account-cart"
          aria-label={`Shopping cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}
        >
          <CartIcon />
          <span>{cartCount}</span>
        </Link>
        <AccountNav />
      </div>
    </header>
  )
}
