import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom'

// EAGER CUSTOMER STOREFRONT & PRIMARY AUTH

import CustomerHome from './customer/CustomerHome'
import ProductCatalog from './customer/ProductCatalog'
import ProductDetails from './customer/ProductDetails'
import ShoppingCart from './customer/ShoppingCart'
import CustomerLogin from './auth/CustomerLogin'
import CustomerRegister from './auth/CustomerRegister'
import VerifyEmail from './auth/VerifyEmail'
import NotFound from './customer/NotFound'

// LAZY SECONDARY CUSTOMER & AUTH ROUTES

const Checkout = lazy(() => import('./customer/Checkout'))
const OrderConfirmation = lazy(() => import('./customer/OrderConfirmation'))
const CustomerAccount = lazy(() => import('./customer/CustomerAccount'))
const ForgotPassword = lazy(() => import('./auth/ForgotPassword'))
const VerifyResetCode = lazy(() => import('./auth/VerifyResetCode'))
const ResetPassword = lazy(() => import('./auth/ResetPassword'))
const AuthCallback = lazy(() => import('./auth/AuthCallback'))
const CompleteProfile = lazy(() => import('./auth/CompleteProfile'))
const EmployeeLogin = lazy(() => import('./auth/EmployeeLogin'))
const StaffLogin = lazy(() => import('./auth/StaffLogin.tsx'))
const StaffRegister = lazy(() => import('./auth/StaffRegister.tsx'))

// LAZY ADMINISTRATOR PORTAL

const AdminAccessGuard = lazy(
  () => import('./admin/components/AdminAccessGuard.tsx')
)
const AdminLayout = lazy(() => import('./admin/AdminLayout.tsx'))
const AdminDashboard = lazy(() => import('./admin/AdminDashboard.tsx'))
const AdminOrders = lazy(() => import('./admin/AdminOrders.tsx'))
const AdminOrderDetails = lazy(() => import('./admin/AdminOrderDetails.tsx'))
const AdminProducts = lazy(() => import('./admin/AdminProducts.tsx'))
const AdminAddProduct = lazy(() => import('./admin/AdminAddProduct.tsx'))
const AdminProductEditor = lazy(() => import('./admin/AdminProductEditor.tsx'))
const AdminInventory = lazy(() => import('./admin/AdminInventory.tsx'))
const AdminInventoryBatches = lazy(
  () => import('./admin/AdminInventoryBatches.tsx')
)
const AdminProcurementLayout = lazy(() => import('./admin/AdminProcurementLayout.tsx'))
const AdminSuppliers = lazy(() => import('./admin/AdminSuppliers.tsx'))
const AdminPurchasing = lazy(() => import('./admin/AdminPurchasing.tsx'))
const AdminNewPurchase = lazy(() => import('./admin/AdminNewPurchase.tsx'))
const AdminPurchaseEditor = lazy(
  () => import('./admin/AdminPurchaseEditor.tsx')
)
const AdminPurchaseDetails = lazy(
  () => import('./admin/AdminPurchaseDetails.tsx')
)
const AdminPosReceipts = lazy(() => import('./admin/AdminPosReceipts.tsx'))
const AdminPosReceiptDetail = lazy(
  () => import('./admin/AdminPosReceiptDetail.tsx')
)
const AdminSalesAndReports = lazy(
  () => import('./admin/AdminSalesAndReports.tsx')
)
const AdminSaleDetail = lazy(() => import('./admin/AdminSaleDetail.tsx'))
const AdminCustomers = lazy(() => import('./admin/AdminCustomers.tsx'))
const AdminCustomerDetail = lazy(
  () => import('./admin/AdminCustomerDetail.tsx')
)
const AdminSettingsLayout = lazy(() => import('./admin/AdminSettingsLayout.tsx'))
const AdminStaff = lazy(() => import('./admin/AdminStaff.tsx'))
const AdminActivityLogs = lazy(() => import('./admin/AdminActivityLogs.tsx'))
const DeliveryRates = lazy(() => import('./admin/DeliveryRates.tsx'))
const AdminSettings = lazy(() => import('./admin/AdminSettings.tsx'))

// LAZY STAFF POS PORTAL

const StaffAccessGuard = lazy(() => import('./staff/StaffAccessGuard.tsx'))
const StaffLayout = lazy(() => import('./staff/StaffLayout.tsx'))
const StaffPos = lazy(() => import('./staff/StaffPos.tsx'))
const StaffReceipts = lazy(() => import('./staff/StaffReceipts.tsx'))
const StaffReceiptDetail = lazy(() => import('./staff/StaffReceiptDetail.tsx'))

// CONTEXT PROVIDERS

import ProtectedCustomerRoute from './components/ProtectedCustomerRoute'
import StagingBanner from './components/StagingBanner'
import { AuthProvider } from './context/AuthContext.tsx'
import { CartProvider } from './context/CartContext'
import { CheckoutProvider } from './context/CheckoutContext'

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '40vh',
        padding: '2rem',
        color: '#475569',
        fontSize: '0.95rem',
        fontWeight: 500,
      }}
    >
      Loading workspace...
    </div>
  )
}

function App() {
  return (
    <AuthProvider>
      <CheckoutProvider>
        <CartProvider>
          <BrowserRouter>
            <StagingBanner />
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                {/* CUSTOMER PORTAL */}

                <Route path="/" element={<CustomerHome />} />

                <Route path="/products" element={<ProductCatalog />} />

                <Route path="/products/:id" element={<ProductDetails />} />

                <Route path="/cart" element={<ShoppingCart />} />

                <Route
                  path="/checkout"
                  element={
                    <ProtectedCustomerRoute>
                      <Checkout />
                    </ProtectedCustomerRoute>
                  }
                />

                <Route
                  path="/account"
                  element={
                    <ProtectedCustomerRoute>
                      <CustomerAccount />
                    </ProtectedCustomerRoute>
                  }
                />

                <Route
                  path="/order-confirmation"
                  element={
                    <ProtectedCustomerRoute>
                      <OrderConfirmation />
                    </ProtectedCustomerRoute>
                  }
                />

                {/* CUSTOMER AUTHENTICATION */}

                <Route path="/login" element={<CustomerLogin />} />

                <Route path="/register" element={<CustomerRegister />} />

                <Route path="/verify-email" element={<VerifyEmail />} />

                {/* GOOGLE SIGN-IN */}

                <Route path="/auth/callback" element={<AuthCallback />} />
                <Route
                  path="/auth/complete-profile"
                  element={<CompleteProfile />}
                />

                {/* PASSWORD RECOVERY */}

                <Route path="/forgot-password" element={<ForgotPassword />} />

                <Route
                  path="/verify-reset-code"
                  element={<VerifyResetCode />}
                />

                <Route path="/reset-password" element={<ResetPassword />} />

                {/* ADMINISTRATOR PORTAL */}

                <Route path="/admin/login" element={<EmployeeLogin />} />

                <Route
                  path="/admin"
                  element={
                    <AdminAccessGuard>
                      <AdminLayout />
                    </AdminAccessGuard>
                  }
                >
                  <Route
                    index
                    element={<Navigate to="/admin/dashboard" replace />}
                  />
                  <Route path="dashboard" element={<AdminDashboard />} />
                  <Route path="orders" element={<AdminOrders />} />
                  <Route
                    path="orders/:orderId"
                    element={<AdminOrderDetails />}
                  />
                  <Route path="products" element={<AdminProducts />} />
                  <Route path="products/new" element={<AdminAddProduct />} />
                  <Route
                    path="products/:productId"
                    element={<AdminProductEditor />}
                  />
                  <Route path="inventory" element={<AdminInventory />} />
                  <Route
                    path="inventory/:variantId"
                    element={<AdminInventoryBatches />}
                  />
                  <Route element={<AdminProcurementLayout />}>
                    <Route path="suppliers" element={<AdminSuppliers />} />
                    <Route path="purchasing" element={<AdminPurchasing />} />
                  </Route>
                  <Route
                    path="purchasing/new"
                    element={<AdminNewPurchase />}
                  />
                  <Route
                    path="purchasing/:purchaseOrderId"
                    element={<AdminPurchaseDetails />}
                  />
                  <Route
                    path="purchasing/:purchaseOrderId/edit"
                    element={<AdminPurchaseEditor />}
                  />
                  <Route path="suppliers/prices" element={<AdminNewPurchase priceList />} />
                  <Route
                    path="pos"
                    element={<Navigate to="/admin/pos/receipts" replace />}
                  />
                  <Route path="pos/receipts" element={<AdminPosReceipts />} />
                  <Route
                    path="pos/receipts/:saleId"
                    element={<AdminPosReceiptDetail />}
                  />
                  <Route
                    path="sales"
                    element={<AdminSalesAndReports section="sales" />}
                  />
                  <Route path="sales/:saleId" element={<AdminSaleDetail />} />
                  <Route path="customers" element={<AdminCustomers />} />
                  <Route
                    path="customers/:customerId"
                    element={<AdminCustomerDetail />}
                  />
                  <Route
                    path="reports"
                    element={<AdminSalesAndReports section="reports" />}
                  />
                  <Route path="delivery-rates" element={<DeliveryRates />} />
                  <Route element={<AdminSettingsLayout />}>
                    <Route path="settings" element={<AdminSettings />} />
                    <Route path="staff" element={<AdminStaff />} />
                    <Route path="activity-logs" element={<AdminActivityLogs />} />
                  </Route>
                  <Route
                    path="*"
                    element={<Navigate to="/admin/dashboard" replace />}
                  />
                </Route>

                {/* STAFF POS PORTAL */}

                <Route path="/staff/login" element={<StaffLogin />} />
                <Route path="/staff/register" element={<StaffRegister />} />

                <Route
                  path="/staff"
                  element={
                    <StaffAccessGuard>
                      <StaffLayout />
                    </StaffAccessGuard>
                  }
                >
                  <Route index element={<Navigate to="/staff/pos" replace />} />
                  <Route path="pos" element={<StaffPos />} />
                  <Route path="receipts" element={<StaffReceipts />} />
                  <Route
                    path="receipts/:saleId"
                    element={<StaffReceiptDetail />}
                  />
                  <Route
                    path="*"
                    element={<Navigate to="/staff/pos" replace />}
                  />
                </Route>

                {/* FALLBACK */}

                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </CartProvider>
      </CheckoutProvider>
    </AuthProvider>
  )
}

export default App
