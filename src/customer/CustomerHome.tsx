
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import './CustomerHome.css'
import { useCart } from '../context/CartContext'
import { useCheckout } from '../context/CheckoutContext'
import {
  fetchCatalog,
  resolveCatalogImageUrl,
  type CatalogCategory,
  type CatalogSnapshot,
} from '../services/catalogService'
import { isProfileComplete } from '../utils/customerProfile'
import { resolveCustomerPostAuthRoute } from '../utils/customerRedirect.ts'
import AccountNav from '../components/AccountNav'
import foodHero from '../assets/food-hero.png'

const featuredProducts: Record<string, string[]> = {
  Beverages: ['Cola', 'Mango Juice', 'Lemon-Lime Soda'],
  'Coffee & Dairy': ['3-in-1 Coffee', 'Instant Coffee', 'UHT Milk'],
  'Snacks & Confectionery': ['Cheese Corn Puffs', 'Potato Chips', 'Milk Chocolate Bar'],
  Biscuits: ['Butter Cookies', 'Chocolate-Coated Cookies', 'Cream Biscuits'],
  'Canned Goods': ['Canned Mackerel', 'Corned Beef', 'Sardines in Tomato Sauce'],
  'Noodles & Grains': ['Beef Noodles', 'Rolled Oats', 'Instant Noodles'],
  'Condiments & Pantry': ['Banana Ketchup', 'Cane Vinegar', 'Soy Sauce'],
}

type HomeCategory = CatalogCategory & { photos: string[] }

function categoriesWithPhotos({ categories, products }: CatalogSnapshot): HomeCategory[] {
  return categories.map((category) => {
    const featured = Object.hasOwn(featuredProducts, category.name) ? featuredProducts[category.name] : []
    const matches = products.filter((product) => product.categoryId === category.id)
    const preferred = featured.map((name) => matches.find((product) => product.name === name))
    const photos = new Set<string>()
    for (const product of [...preferred, ...matches]) {
      if (!product) continue
      const path = product.imagePath ?? product.variants.find((variant) => variant.imagePath)?.imagePath
      const url = resolveCatalogImageUrl(path)
      if (url) photos.add(url)
      if (photos.size === 3) break
    }
    return { ...category, photos: [...photos] }
  })
}

function CategoryPhotos({ photos, category }: { photos: string[]; category?: string }) {
  const [failed, setFailed] = useState<string[]>([])
  const visible = photos.filter((url) => !failed.includes(url))
  if (!visible.length) return null
  const narrow = category === 'Beverages' || category === 'Coffee & Dairy' || category === 'Condiments & Pantry'

  return (
    <div className={narrow ? 'category-photos category-photos-narrow' : 'category-photos'}>
      {visible.map((url) => (
        <img
          key={url}
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed((previous) => [...previous, url])}
        />
      ))}
    </div>
  )
}

function CustomerHome() {
  const { cartCount } = useCart()
  const { customer, authLoading } = useCheckout()
  const [activeCategories, setActiveCategories] = useState<HomeCategory[]>([])

  const { hash } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    fetchCatalog()
      .then((snapshot) => {
        if (!active) return
        setActiveCategories(categoriesWithPhotos(snapshot))
      })
      .catch(() => {
        if (!active) return
        setActiveCategories([])
      })
    return () => {
      active = false
    }
  }, [])


  useEffect(() => {
    if (authLoading || customer) return

    if (hash) {
      const section = document.getElementById(
        hash.substring(1)
      )

      if (section) {
        section.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
      }
    }
  }, [authLoading, customer, hash])

  if (!authLoading && customer) {
    const nextRoute = resolveCustomerPostAuthRoute(
      isProfileComplete(customer),
      '/products'
    )
    return <Navigate to={nextRoute.to} replace state={nextRoute.state} />
  }





  return (
    <div className="storefront">

      <header className="store-header">

        <Link to="/" className="store-brand">
          <h2>GFH Corp</h2>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <nav className="store-navigation">
          <a href="#home">Home</a>
          <Link to="/products">Products</Link>
          <a href="#about">About us</a>
        </nav>

        <div className="store-actions">

          <button
  className="cart-button"
  aria-label="Shopping cart"
  onClick={() => navigate('/cart')}
>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M3 3H5L8 16H19L22 7H6" />
              <circle cx="9" cy="21" r="1" />
              <circle cx="18" cy="21" r="1" />
            </svg>
            <span>{cartCount}</span>
          </button>

          <AccountNav />

        </div>

      </header>

      
<main id="home">

  {/* Hero banner */}

  <section className="store-hero">

    <div className="hero-content">
      <span className="hero-label">
        WELCOME TO GFH CORP
      </span>

      <h1>
        Quality products for your everyday needs.
      </h1>

      <p>
        Discover a wide selection of wholesale food and
        beverages, all in one place.
      </p>

      <Link to="/products" className="shop-now-button">
      Shop Now
      </Link>
    </div>

    <div className="hero-image">
        <img src={foodHero} alt="Food and beverage products" />
        </div>

  </section>


{/* Company service highlights */}

<section className="service-highlights">

  <div className="service-card">
    <div className="service-icon">
      <svg width="28" height="28" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M12 3L4 6V12C4 17 8 20 12 22C16 20 20 17 20 12V6L12 3Z" />
        <path d="M8 12L11 15L16 9" />
      </svg>
    </div>

    <h3>Quality Products</h3>
    <p>Carefully selected food and beverages.</p>
  </div>

  <div className="service-card">
    <div className="service-icon">
      <svg width="28" height="28" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M12 3L3 7.5L12 12L21 7.5L12 3Z" />
        <path d="M3 7.5V17L12 21L21 17V7.5" />
        <path d="M12 12V21" />
      </svg>
    </div>

    <h3>Reliable Service</h3>
    <p>Committed to serving our customers.</p>
  </div>

  <div className="service-card">
    <div className="service-icon">
      <svg width="28" height="28" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M5 8H19L21 21H3L5 8Z" />
        <path d="M8 9V6A4 4 0 0 1 16 6V9" />
      </svg>
    </div>

    <h3>Easy Shopping</h3>
    <p>A convenient shopping experience.</p>
  </div>

</section>


{/* Product categories */}


<section id="products" className="category-section">

  <div className="section-heading">
    <h2>Shop by Category</h2>
    <p>Explore our selection of food and beverage products.</p>
  </div>

  <div className="category-grid">

    {activeCategories.map((category) => (
      <Link
        key={category.id}
        to={`/products?category=${encodeURIComponent(category.name)}`}
        className="category-card category-card-link"
      >
        <CategoryPhotos photos={category.photos} category={category.name} />

        <h3>{category.name}</h3>
      </Link>
    ))}

    <Link
      to="/products"
      className="category-card category-card-link all-products-card"
    >
      <CategoryPhotos photos={[foodHero]} />
      <h3>All Products</h3>
    </Link>

  </div>

</section>


{/* About us section */}

<section id="about" className="about-section">

  <div className="about-content">

    <span className="about-label">
      GET TO KNOW US
    </span>

    <h2>About GFH Corp</h2>

    <p>
      We aim to provide quality food and beverage
      products while creating a convenient and
      reliable shopping experience for our customers.
    </p>

    <p>
      Bringing quality and convenience together.
    </p>

  </div>

  <div className="about-brand">

    <svg
      width="60"
      height="60"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
    >
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 21V16H15V21" />
      <path d="M8 7H10M14 7H16" />
      <path d="M8 11H10M14 11H16" />
    </svg>

    <h2>GFH Corp</h2>

    <p>Goods, Furniture & Home/Aesthetic</p>

  </div>

</section>

</main>


{/* Website footer */}

<footer className="store-footer">

  <div className="footer-grid">

    <div className="footer-brand">
      <h2>GFH Corp</h2>
      <p>Food & Beverages</p>
      <p>Bringing quality and convenience together.</p>
    </div>

    <div className="footer-links">
      <h3>Quick Links</h3>

      <a href="#home">Home</a>
      <a href="#products">Products</a>
      <a href="#about">About us</a>
    </div>

    <div className="footer-links">
      <h3>Customer Account</h3>

      <Link to="/login">Sign in</Link>
      <Link to="/register">Create an account</Link>
      <Link to="/cart">Shopping cart</Link>
    </div>

  </div>

  <div className="footer-bottom">
    <p>© 2026 GFH Corp. All rights reserved.</p>
  </div>

</footer>


    </div>
  )
}

export default CustomerHome
