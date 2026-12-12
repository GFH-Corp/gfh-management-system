import { isCaseCartLine } from '../utils/storage.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import {
  fetchCatalog,
  fetchCatalogAvailability,
  formatPhpPrice,
} from '../services/catalogService'
import type { CatalogProduct } from '../services/catalogService'
import { useCart } from '../context/CartContext'
import { useCheckout } from '../context/CheckoutContext'
import { isSupabaseConfigured } from '../lib/supabaseClient'
import {
  UNSUPPORTED_BROWSER_STORAGE_MESSAGE,
  hasCrossTabLockSupport,
} from '../utils/cartStorage.ts'
import { isProfileComplete, toNationalPhoneDigits } from '../utils/customerProfile'
import {
  clearCheckoutAttemptLocked,
  createAndPersistCheckoutAttemptLocked,
  markCheckoutAttemptCleanupPendingLocked,
  markCheckoutAttemptUncertainLocked,
} from '../utils/checkoutAttemptStorage.ts'
import type { PersistedCheckoutAttempt } from '../utils/checkoutAttemptStorage.ts'
import { formatExpectedUnitPrice } from '../utils/orderModel.ts'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import type {
  CustomerOrder,
  DeliveryAddressSnapshot,
  FulfillmentMethod,
  PlaceOrderRpcPayload,
} from '../utils/orderModel.ts'
import {
  ADDRESS_FIELD_LIMITS,
  buildCheckoutDeliveryPayload,
  formatCustomerAddressLine,
  isCheckoutFormEditedFromSaved,
  isCurrentAddressRequest,
  reconcileCheckoutAddressesOnRefresh,
  toAddressPhoneDigits,
  validateDeliverySnapshotInput,
} from '../utils/addressModel.ts'
import type { CustomerAddress } from '../utils/addressModel.ts'
import {
  AddressServiceError,
  fetchCustomerAddresses,
} from '../services/addressService.ts'
import {
  getCustomerOrderByRequest,
  placeCustomerOrder,
} from '../services/orderService.ts'
import './Checkout.css'

const MAX_ORDER_LINES = 100

type AddressReviewNotice =
  | { kind: 'changed'; updatedAddress: CustomerAddress; message: string }
  | { kind: 'missing'; message: string }
  | null

function Checkout() {
  const navigate = useNavigate()
  const {
    customer,
    checkoutItems,
    refreshCustomer,
    clearCheckoutItems,
    recordPlacedOrder,
  } = useCheckout()
  const {
    pendingAttempt,
    refreshCartFromStorage,
    completeOrderCartCleanup,
    retryPendingCartCleanup,
  } = useCart()

  const customerId = customer?.id ?? null

  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([])
  const [availabilityMap, setAvailabilityMap] = useState<Map<string, number>>(
    () => new Map()
  )
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [availabilityError, setAvailabilityError] = useState('')
  const [catalogRefreshSeq, setCatalogRefreshSeq] = useState(0)

  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>([])
  const [addressesLoaded, setAddressesLoaded] = useState(false)
  const [addressLoadError, setAddressLoadError] = useState('')
  const [addressReviewNotice, setAddressReviewNotice] =
    useState<AddressReviewNotice>(null)
  const addressTouchedRef = useRef(false)
  const addressLoadSeqRef = useRef(0)
  const selectedSavedSnapshotRef = useRef<CustomerAddress | null>(null)

  const [fulfillment, setFulfillment] = useState<FulfillmentMethod>('pickup')
  const [selectedAddressId, setSelectedAddressId] = useState<string>('')
  const selectedAddressIdRef = useRef<string>('')
  const hasPendingAttemptRef = useRef(Boolean(pendingAttempt))

  const [recipientName, setRecipientName] = useState(() =>
    customer ? `${customer.firstName} ${customer.lastName}`.trim() : ''
  )
  const [recipientPhone, setRecipientPhone] = useState(() =>
    customer ? toNationalPhoneDigits(customer.phone) : ''
  )
  const [province, setProvince] = useState('')
  const [city, setCity] = useState('')
  const [barangay, setBarangay] = useState('')
  const [street, setStreet] = useState('')
  const [zipCode, setZipCode] = useState('')
  const [landmark, setLandmark] = useState('')

  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [recoveryNotice, setRecoveryNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(null)
  const recoveryCheckAttemptIdRef = useRef<string | null>(null)
  const activeCustomerIdRef = useRef<string | null>(customerId)

  const customerFallbackNameRef = useRef(
    customer ? `${customer.firstName} ${customer.lastName}`.trim() : ''
  )
  const customerFallbackPhoneRef = useRef(
    customer ? toNationalPhoneDigits(customer.phone) : ''
  )

  useEffect(() => {
    selectedAddressIdRef.current = selectedAddressId
  }, [selectedAddressId])

  useEffect(() => {
    hasPendingAttemptRef.current = Boolean(pendingAttempt)
  }, [pendingAttempt])

  useEffect(() => {
    customerFallbackNameRef.current = customer
      ? `${customer.firstName} ${customer.lastName}`.trim()
      : ''
    customerFallbackPhoneRef.current = customer
      ? toNationalPhoneDigits(customer.phone)
      : ''
  }, [customer])

  useEffect(() => {
    activeCustomerIdRef.current = customerId
    return () => {
      activeCustomerIdRef.current = null
    }
  }, [customerId])

  const effectiveCheckoutLines =
    pendingAttempt && pendingAttempt.submittedCartLines.length > 0
      ? pendingAttempt.submittedCartLines
      : checkoutItems

  useEffect(() => {
    if (!customerId) return
    let active = true

    Promise.allSettled([
      fetchCatalog(),
      fetchCatalogAvailability(),
    ]).then(([catalogRes, availabilityRes]) => {
      if (!active) return

      if (catalogRes.status === 'fulfilled') {
        setCatalogProducts(catalogRes.value.products)
        setCatalogError('')
      } else {
        setCatalogProducts([])
        setCatalogError(
          catalogRes.reason instanceof Error
            ? catalogRes.reason.message
            : 'Unable to load product catalog for checkout.'
        )
      }

      if (availabilityRes.status === 'fulfilled') {
        setAvailabilityMap(availabilityRes.value)
        setAvailabilityError('')
      } else {
        setAvailabilityMap(new Map())
        setAvailabilityError(
          'Unable to verify live inventory availability. Ordering is temporarily unavailable until availability loads.'
        )
      }

      setCatalogLoaded(true)
    })

    return () => {
      active = false
    }
  }, [customerId, catalogRefreshSeq])

  const applySavedAddressFields = useCallback((saved: CustomerAddress) => {
    setRecipientName(saved.recipientName || customerFallbackNameRef.current)
    setRecipientPhone(
      toAddressPhoneDigits(saved.phone || customerFallbackPhoneRef.current)
    )
    setProvince(saved.province)
    setCity(saved.city)
    setBarangay(saved.barangay)
    setStreet(saved.street)
    setZipCode(saved.zipCode)
    setLandmark(saved.landmark ?? '')
  }, [])

  const refreshSavedAddresses = useCallback(async () => {
    if (!customerId) return
    const requestOwner = customerId
    const requestSeq = ++addressLoadSeqRef.current

    try {
      const list = await fetchCustomerAddresses(requestOwner)
      if (
        !isCurrentAddressRequest(
          activeCustomerIdRef.current,
          requestOwner,
          addressLoadSeqRef.current,
          requestSeq
        )
      ) {
        return
      }

      setSavedAddresses(list)
      setAddressLoadError('')
      setAddressesLoaded(true)

      const reconciled = reconcileCheckoutAddressesOnRefresh({
        selectedAddressId: selectedAddressIdRef.current,
        selectedSavedSnapshot: selectedSavedSnapshotRef.current,
        addressTouched: addressTouchedRef.current,
        hasPendingAttempt: hasPendingAttemptRef.current,
        refreshedList: list,
      })

      if (reconciled.action === 'preselect_default') {
        selectedSavedSnapshotRef.current = reconciled.defaultAddress
        setSelectedAddressId(reconciled.defaultAddress.id)
        applySavedAddressFields(reconciled.defaultAddress)
        setAddressReviewNotice(null)
      } else if (reconciled.action === 'use_new') {
        selectedSavedSnapshotRef.current = null
        setSelectedAddressId('new')
      } else if (reconciled.action === 'require_selection') {
        selectedSavedSnapshotRef.current = null
        setSelectedAddressId('')
      } else if (reconciled.action === 'selected_changed') {
        setAddressReviewNotice({
          kind: 'changed',
          updatedAddress: reconciled.updatedAddress,
          message:
            'Your selected saved address changed in your account. Review the updated saved address or confirm your current entries below before placing this order.',
        })
      } else if (reconciled.action === 'selected_missing') {
        selectedSavedSnapshotRef.current = null
        setSelectedAddressId('')
        setAddressReviewNotice({
          kind: 'missing',
          message:
            'Your previously selected saved address is no longer in your account. Review your details below or choose another address before placing this order.',
        })
      } else if (reconciled.matchedAddress) {
        selectedSavedSnapshotRef.current = reconciled.matchedAddress
      }
    } catch (err) {
      if (
        !isCurrentAddressRequest(
          activeCustomerIdRef.current,
          requestOwner,
          addressLoadSeqRef.current,
          requestSeq
        )
      ) {
        return
      }

      const classified =
        err instanceof AddressServiceError ? err.classified : null
      if (classified?.requiresAuthRecheck) {
        void refreshCustomer()
      }
      if (classified?.requiresProfileCompletion) {
        navigate('/auth/complete-profile', {
          replace: true,
          state: { from: '/checkout' },
        })
        return
      }

      setAddressesLoaded(true)
      setAddressLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load saved addresses from your account. You can still enter a delivery address manually.'
      )
    }
  }, [applySavedAddressFields, customerId, navigate, refreshCustomer])

  useEffect(() => {
    if (!customerId) return
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void refreshSavedAddresses()
      }
    })

    const handleFocus = () => {
      void refreshSavedAddresses()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshSavedAddresses()
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [customerId, refreshSavedAddresses])

  async function finalizePlacedOrder(
    order: CustomerOrder,
    requestId: string,
    submittedLines: PersistedCheckoutAttempt['submittedCartLines']
  ) {
    if (!customerId) return
    recordPlacedOrder(order)
    setConfirmedOrderId(order.id)

    if (hasCrossTabLockSupport()) {
      await markCheckoutAttemptCleanupPendingLocked(
        customerId,
        requestId,
        order.id,
        order.orderNumber
      )
      await completeOrderCartCleanup(
        customerId,
        order.id,
        requestId,
        submittedLines
      )
      clearCheckoutItems()
    }

    void fetchCatalogAvailability().catch(() => undefined)
    navigate(`/order-confirmation?order=${encodeURIComponent(order.id)}`, {
      replace: true,
    })
  }

  useEffect(() => {
    if (!customerId || !pendingAttempt) return
    if (recoveryCheckAttemptIdRef.current === pendingAttempt.requestId) return
    recoveryCheckAttemptIdRef.current = pendingAttempt.requestId

    let active = true

    if (
      pendingAttempt.state === 'cleanup_pending' &&
      pendingAttempt.savedOrderId
    ) {
      if (!hasCrossTabLockSupport()) {
        void Promise.resolve().then(() => {
          if (active) setRecoveryNotice(UNSUPPORTED_BROWSER_STORAGE_MESSAGE)
        })
        return () => {
          active = false
        }
      }

      void retryPendingCartCleanup().then((res) => {
        if (!active) return
        if (res.ok && res.orderId) {
          setConfirmedOrderId(res.orderId)
          clearCheckoutItems()
          navigate(
            `/order-confirmation?order=${encodeURIComponent(res.orderId)}`,
            { replace: true }
          )
        } else {
          setRecoveryNotice(
            res.message ||
              'Your order was already saved, but cart cleanup still needs to be retried.'
          )
        }
      })
      return () => {
        active = false
      }
    }

    void Promise.resolve()
      .then(() => {
        if (!active) return null
        setRecovering(true)
        return getCustomerOrderByRequest(pendingAttempt.requestId, customerId)
      })
      .then(async (lookup) => {
        if (!active || !lookup) return
        if (lookup.ok && lookup.found) {
          await finalizePlacedOrder(
            lookup.order,
            pendingAttempt.requestId,
            pendingAttempt.submittedCartLines
          )
          return
        }

        if (lookup.ok && !lookup.found) {
          if (hasCrossTabLockSupport()) {
            await markCheckoutAttemptUncertainLocked(
              customerId,
              pendingAttempt.requestId
            )
            refreshCartFromStorage()
          }
          setRecoveryNotice(
            'A previous checkout attempt has not been confirmed yet. You can safely retry the same order request below without creating a duplicate.'
          )
          return
        }

        if (!lookup.ok) {
          if (hasCrossTabLockSupport()) {
            await markCheckoutAttemptUncertainLocked(
              customerId,
              pendingAttempt.requestId
            )
            refreshCartFromStorage()
          }
          if (lookup.error.requiresAuthRecheck) {
            await refreshCustomer()
          }
          setError(lookup.error.userMessage)
        }
      })
      .finally(() => {
        if (active) setRecovering(false)
      })

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, pendingAttempt?.requestId, pendingAttempt?.state])

  if (!customer) {
    return (
      <Navigate
        to="/login"
        state={{ from: '/checkout' }}
        replace
      />
    )
  }

  if (!isProfileComplete(customer)) {
    return (
      <Navigate
        to="/auth/complete-profile"
        state={{ from: '/checkout' }}
        replace
      />
    )
  }

  const savedFullName = `${customer.firstName} ${customer.lastName}`.trim()
  const savedPhoneDigits = toNationalPhoneDigits(customer.phone)

  const items = effectiveCheckoutLines.flatMap((item) => {
    const product = catalogProducts.find((p) => p.id === item.productId)
    const variant = product?.variants.find((v) => v.id === item.variantId)
    const unit = variant?.sellingUnits.find((u) => u.id === item.sellingUnitId)

    if (!isCaseCartLine(item) || !product || !variant || !unit) return []

    const availablePieces = availabilityMap.has(variant.id)
      ? (availabilityMap.get(variant.id) ?? null)
      : null

    const combinedVariantPieces = effectiveCheckoutLines
      .filter((entry) => entry.variantId === variant.id)
      .reduce((sum, entry) => {
        const matched = variant.sellingUnits.find(
          (u) => u.id === entry.sellingUnitId
        )
        return sum + (matched ? entry.quantity * matched.piecesPerUnit : 0)
      }, 0)

    const exceedsStock =
      availablePieces === null || combinedVariantPieces > availablePieces

    return [
      {
        ...item,
        product,
        variant,
        unit,
        availablePieces,
        exceedsStock,
        subtotal: unit.price * item.quantity,
        totalPieces: unit.piecesPerUnit * item.quantity,
      },
    ]
  })

  if (
    catalogLoaded &&
    !catalogError &&
    !submitting &&
    !recovering &&
    !confirmedOrderId &&
    !pendingAttempt &&
    (items.length === 0 || items.length !== effectiveCheckoutLines.length)
  ) {
    return <Navigate to="/cart" replace />
  }

  const subtotal = items.reduce((total, item) => total + item.subtotal, 0)
  const totalPieces = items.reduce((total, item) => total + item.totalPieces, 0)
  const hasStockIssue = items.some((item) => item.exceedsStock)
  const hasTooManyLines = items.length > MAX_ORDER_LINES

  const deliveryFee = fulfillment === 'pickup' ? 0 : null
  const total = deliveryFee === null ? null : subtotal + deliveryFee

  const selectedSavedAddress =
    selectedAddressId !== '' && selectedAddressId !== 'new'
      ? savedAddresses.find((a) => a.id === selectedAddressId) ?? null
      : null

  const addressEditedFromSaved =
    selectedSavedAddress !== null &&
    isCheckoutFormEditedFromSaved(selectedSavedAddress, {
      recipientName,
      phoneDigits: recipientPhone,
      province,
      city,
      barangay,
      street,
      zipCode,
      landmark,
    })

  function changeFulfillment(method: FulfillmentMethod) {
    if (pendingAttempt) return
    setFulfillment(method)
    setError('')
  }

  function selectSavedAddress(addressId: string) {
    if (pendingAttempt) return
    addressTouchedRef.current = true
    setSelectedAddressId(addressId)
    setAddressReviewNotice(null)
    setError('')

    if (addressId === 'new') {
      selectedSavedSnapshotRef.current = null
      setRecipientName(savedFullName)
      setRecipientPhone(savedPhoneDigits)
      setProvince('')
      setCity('')
      setBarangay('')
      setStreet('')
      setZipCode('')
      setLandmark('')
      return
    }

    const chosen = savedAddresses.find((item) => item.id === addressId)
    if (!chosen) return

    selectedSavedSnapshotRef.current = chosen
    applySavedAddressFields(chosen)
  }

  function handleDeliveryFieldEdit(setter: (value: string) => void, value: string) {
    addressTouchedRef.current = true
    if (!selectedAddressId) {
      selectedSavedSnapshotRef.current = null
      setSelectedAddressId('new')
    }
    setter(value)
  }

  async function submitAttempt(attempt: PersistedCheckoutAttempt) {
    if (!customer) return
    const attemptOwnerId = customer.id
    setSubmitting(true)
    setError('')

    const result = await placeCustomerOrder(attempt.payload, attemptOwnerId)
    if (activeCustomerIdRef.current !== attemptOwnerId) {
      setSubmitting(false)
      return
    }

    if (result.ok) {
      await finalizePlacedOrder(
        result.order,
        attempt.requestId,
        attempt.submittedCartLines
      )
      setSubmitting(false)
      return
    }

    setSubmitting(false)
    const classified = result.error
    const canWriteStorage = hasCrossTabLockSupport()

    if (classified.disposition === 'idempotency_conflict') {
      if (canWriteStorage) {
        await markCheckoutAttemptUncertainLocked(
          attemptOwnerId,
          attempt.requestId
        )
        refreshCartFromStorage()
      }
      const lookup = await getCustomerOrderByRequest(
        attempt.requestId,
        attemptOwnerId
      )
      if (activeCustomerIdRef.current !== attemptOwnerId) return
      if (lookup.ok && lookup.found) {
        await finalizePlacedOrder(
          lookup.order,
          attempt.requestId,
          attempt.submittedCartLines
        )
        return
      }
      setError(classified.userMessage)
      return
    }

    if (classified.disposition === 'preserve_retry') {
      if (canWriteStorage) {
        await markCheckoutAttemptUncertainLocked(
          attemptOwnerId,
          attempt.requestId
        )
        refreshCartFromStorage()
      }
      if (classified.requiresAuthRecheck) {
        await refreshCustomer()
      }
      setError(classified.userMessage)
      return
    }

    // Definitive rejection: clear the attempt when storage coordination is available.
    if (canWriteStorage) {
      await clearCheckoutAttemptLocked(attemptOwnerId, attempt.requestId)
      refreshCartFromStorage()
    }

    if (classified.requiresProfileCompletion) {
      navigate('/auth/complete-profile', {
        replace: true,
        state: { from: '/checkout' },
      })
      return
    }

    if (classified.refreshCatalog) {
      setCatalogRefreshSeq((n) => n + 1)
    }

    setError(classified.userMessage)
  }

  async function handleRetryPendingAttempt() {
    if (!customer || !pendingAttempt || submitting || recovering) return
    if (
      pendingAttempt.state === 'cleanup_pending' &&
      pendingAttempt.savedOrderId
    ) {
      if (!hasCrossTabLockSupport()) {
        setError(UNSUPPORTED_BROWSER_STORAGE_MESSAGE)
        return
      }
      setSubmitting(true)
      const res = await retryPendingCartCleanup()
      setSubmitting(false)
      if (res.ok && res.orderId) {
        setConfirmedOrderId(res.orderId)
        clearCheckoutItems()
        navigate(
          `/order-confirmation?order=${encodeURIComponent(res.orderId)}`,
          { replace: true }
        )
      } else if (res.message) {
        setError(res.message)
      }
      return
    }

    setRecoveryNotice('')
    const lookup = await getCustomerOrderByRequest(
      pendingAttempt.requestId,
      customer.id
    )
    if (lookup.ok && lookup.found) {
      await finalizePlacedOrder(
        lookup.order,
        pendingAttempt.requestId,
        pendingAttempt.submittedCartLines
      )
      return
    }

    await submitAttempt(pendingAttempt)
  }

  async function handlePlaceOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!customer || submitting || recovering) return

    if (pendingAttempt) {
      await handleRetryPendingAttempt()
      return
    }

    setError('')
    setRecoveryNotice('')

    if (!isSupabaseConfigured) {
      setError('Ordering is unavailable because Supabase is not configured.')
      return
    }

    if (!crossTabLocksSupported) {
      setError(UNSUPPORTED_BROWSER_STORAGE_MESSAGE)
      return
    }

    if (!catalogLoaded || catalogError || availabilityError) {
      setError(
        'Catalog and live inventory availability must load before placing an order.'
      )
      return
    }

    if (items.length === 0 || items.length !== effectiveCheckoutLines.length) {
      setError('Please review unavailable items in your cart and select current cases.')
      return
    }

    if (hasTooManyLines) {
      setError(`Maximum ${MAX_ORDER_LINES} selected items per order.`)
      return
    }

    if (hasStockIssue) {
      setError(
        'One or more selected items exceed current available stock. Please adjust quantities in your cart.'
      )
      return
    }

    const seenUnits = new Set<string>()
    for (const item of items) {
      if (seenUnits.has(item.sellingUnitId)) {
        setError(
          'Duplicate selling unit detected. Please review your cart before submitting.'
        )
        return
      }
      seenUnits.add(item.sellingUnitId)
    }

    let addressIdToSend: string | null = null
    let deliverySnapshotToSend: DeliveryAddressSnapshot | null = null

    if (fulfillment === 'delivery') {
      if (addressReviewNotice) {
        setError(addressReviewNotice.message)
        return
      }

      if (savedAddresses.length > 0 && selectedAddressId === '') {
        setError(
          'Please choose one of your saved delivery addresses or select "Use a new delivery address".'
        )
        return
      }

      const validatedAddress = validateDeliverySnapshotInput({
        recipientName,
        phoneDigits: recipientPhone,
        province,
        city,
        barangay,
        street,
        zipCode,
        landmark,
      })
      if (!validatedAddress.ok) {
        setError(validatedAddress.message)
        return
      }

      const frozen = buildCheckoutDeliveryPayload(validatedAddress.address)
      deliverySnapshotToSend = frozen.p_delivery_address
      addressIdToSend = frozen.p_address_id
    }

    const trimmedNotes = notes.trim()
    setSubmitting(true)
    const attemptResult = await createAndPersistCheckoutAttemptLocked(
      customer.id,
      (requestId): PlaceOrderRpcPayload => ({
        p_request_id: requestId,
        p_items: items.map((item) => ({
          selling_unit_id: item.sellingUnitId,
          quantity: item.quantity,
          expected_unit_price: formatExpectedUnitPrice(item.unit.price),
        })),
        p_fulfillment_method: fulfillment,
        p_payment_method:
          fulfillment === 'pickup' ? 'cash_on_pickup' : 'cash_on_delivery',
        p_delivery_address: deliverySnapshotToSend,
        p_notes: trimmedNotes ? trimmedNotes : null,
        p_address_id: addressIdToSend,
      }),
      items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        sellingUnitId: item.sellingUnitId,
        unitName: item.unit.unitName,
        quantity: item.quantity,
      }))
    )

    if (!attemptResult.ok) {
      setSubmitting(false)
      if (attemptResult.cartChanged) {
        refreshCartFromStorage()
      }
      setError(attemptResult.message)
      return
    }

    refreshCartFromStorage()

    if (attemptResult.reused) {
      if (
        attemptResult.attempt.state === 'cleanup_pending' &&
        attemptResult.attempt.savedOrderId
      ) {
        const res = await retryPendingCartCleanup()
        setSubmitting(false)
        if (res.ok && res.orderId) {
          setConfirmedOrderId(res.orderId)
          clearCheckoutItems()
          navigate(
            `/order-confirmation?order=${encodeURIComponent(res.orderId)}`,
            { replace: true }
          )
        } else if (res.message) {
          setError(res.message)
        }
        return
      }

      const lookup = await getCustomerOrderByRequest(
        attemptResult.attempt.requestId,
        customer.id
      )
      if (lookup.ok && lookup.found) {
        await finalizePlacedOrder(
          lookup.order,
          attemptResult.attempt.requestId,
          attemptResult.attempt.submittedCartLines
        )
        setSubmitting(false)
        return
      }
    }

    await submitAttempt(attemptResult.attempt)
  }

  const crossTabLocksSupported = hasCrossTabLockSupport()

  const canSubmit =
    crossTabLocksSupported &&
    isSupabaseConfigured &&
    catalogLoaded &&
    !catalogError &&
    !availabilityError &&
    items.length > 0 &&
    items.length === effectiveCheckoutLines.length &&
    !hasTooManyLines &&
    !hasStockIssue &&
    !submitting &&
    !recovering

  return (
    <div className="checkout-page">
      <header className="checkout-header">
        <Link to="/products" className="checkout-brand">
          <strong>GFH Corp</strong>
          <span>FOOD & BEVERAGES</span>
        </Link>

        <span className="checkout-header-label">Checkout</span>
      </header>

      <main className="checkout-container">
        <div className="checkout-breadcrumb">
          <Link to="/products">Products</Link>
          <span>/</span>
          <Link to="/cart">Shopping Cart</Link>
          <span>/</span>
          <span>Checkout</span>
        </div>

        <h1>Checkout</h1>

        <Link to="/cart" className="checkout-back">
          ← Back to shopping cart
        </Link>

        {pendingAttempt && (
          <div className="checkout-demo-banner" role="status">
            {pendingAttempt.state === 'cleanup_pending' ? (
              <>
                <strong>Order {pendingAttempt.savedOrderNumber} saved.</strong>{' '}
                Your cart update is still pending.{' '}
                {pendingAttempt.savedOrderId && (
                  <Link
                    to={`/order-confirmation?order=${encodeURIComponent(pendingAttempt.savedOrderId)}`}
                  >
                    View order confirmation
                  </Link>
                )}
              </>
            ) : (
              <>
                <strong>Pending checkout attempt preserved.</strong>{' '}
                {recoveryNotice ||
                  'Submitting below will safely retry the same order request without creating a duplicate.'}
              </>
            )}
          </div>
        )}

        {(catalogError || availabilityError) && (
          <div className="checkout-error" role="alert">
            {catalogError || availabilityError}{' '}
            <button
              type="button"
              onClick={() => setCatalogRefreshSeq((n) => n + 1)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#173b56',
                fontWeight: 600,
                textDecoration: 'underline',
                cursor: 'pointer',
              }}
            >
              Refresh catalog &amp; stock
            </button>
          </div>
        )}

        <form className="checkout-layout" onSubmit={handlePlaceOrder}>
          <div className="checkout-left">
            {/* CONTACT INFORMATION (read-only from saved Supabase profile/Auth) */}
            <section className="checkout-card">
              <h2>Contact information</h2>
              <p className="checkout-fee-notice" style={{ marginTop: 0 }}>
                Orders use your saved account profile details.{' '}
                <Link to="/account?tab=profile">Edit in My Account</Link>
              </p>

              <div className="checkout-field">
                <label htmlFor="checkout-name">Full name</label>
                <input id="checkout-name" value={savedFullName} readOnly />
              </div>

              <div className="checkout-field">
                <label htmlFor="checkout-email">Email address</label>
                <input
                  id="checkout-email"
                  type="email"
                  value={customer.email}
                  readOnly
                />
              </div>

              <div className="checkout-field">
                <label htmlFor="checkout-phone">Contact number</label>
                <div className="checkout-phone">
                  <span>🇵🇭 +63</span>
                  <input
                    id="checkout-phone"
                    type="tel"
                    value={savedPhoneDigits}
                    readOnly
                  />
                </div>
              </div>
            </section>

            {/* FULFILLMENT METHOD */}
            <section className="checkout-card">
              <h2>Fulfillment method</h2>

              <label
                className={`checkout-option ${
                  fulfillment === 'pickup' ? 'selected' : ''
                }`}
              >
                <input
                  type="radio"
                  name="fulfillment"
                  checked={fulfillment === 'pickup'}
                  disabled={Boolean(pendingAttempt)}
                  onChange={() => changeFulfillment('pickup')}
                />

                <div>
                  <strong>Store Pickup</strong>
                  <p>Collect your order at our store.</p>
                </div>
              </label>

              <label
                className={`checkout-option ${
                  fulfillment === 'delivery' ? 'selected' : ''
                }`}
              >
                <input
                  type="radio"
                  name="fulfillment"
                  checked={fulfillment === 'delivery'}
                  disabled={Boolean(pendingAttempt)}
                  onChange={() => changeFulfillment('delivery')}
                />

                <div>
                  <strong>Delivery</strong>
                  <p>Deliver to your specified address.</p>
                </div>
              </label>

              {fulfillment === 'pickup' ? (
                <div className="checkout-pickup-info">
                  <h3>Pickup information</h3>
                  <strong>GFH Corp Store</strong>
                  <p>Pickup schedule will be confirmed once your order is verified.</p>
                  <hr />
                  <p>
                    You will be notified when your order is ready for pickup.
                  </p>
                </div>
              ) : (
                <div className="checkout-address">
                  <div className="checkout-address-header">
                    <h3>Delivery address</h3>
                    <Link
                      to="/account?tab=addresses"
                      className="checkout-inline-link"
                    >
                      Manage saved addresses
                    </Link>
                  </div>

                  {!addressesLoaded && (
                    <p className="checkout-fee-notice" role="status">
                      Loading your saved delivery addresses...
                    </p>
                  )}

                  {addressLoadError && (
                    <div className="checkout-fee-notice" role="status">
                      <span>{addressLoadError}</span>{' '}
                      <button
                        type="button"
                        className="checkout-inline-button"
                        onClick={() => void refreshSavedAddresses()}
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {addressReviewNotice && !pendingAttempt && (
                    <div className="checkout-error" role="alert">
                      <p style={{ margin: '0 0 8px' }}>
                        {addressReviewNotice.message}
                      </p>
                      <div className="checkout-notice-actions">
                        {addressReviewNotice.kind === 'changed' ? (
                          <>
                            <button
                              type="button"
                              className="checkout-inline-button"
                              onClick={() => {
                                const updated = addressReviewNotice.updatedAddress
                                selectedSavedSnapshotRef.current = updated
                                setSelectedAddressId(updated.id)
                                applySavedAddressFields(updated)
                                setAddressReviewNotice(null)
                                setError('')
                              }}
                            >
                              Load updated saved address
                            </button>
                            <button
                              type="button"
                              className="checkout-inline-button"
                              onClick={() => {
                                selectedSavedSnapshotRef.current = null
                                setSelectedAddressId('new')
                                setAddressReviewNotice(null)
                                setError('')
                              }}
                            >
                              Keep my current entries
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="checkout-inline-button"
                            onClick={() => {
                              selectedSavedSnapshotRef.current = null
                              setSelectedAddressId('new')
                              setAddressReviewNotice(null)
                              setError('')
                            }}
                          >
                            Use my entries below for this order
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {addressesLoaded && savedAddresses.length > 0 && (
                    <div className="checkout-saved-addresses">
                      <p className="checkout-saved-title">
                        Choose a saved delivery address
                      </p>

                      {selectedAddressId === '' && !addressReviewNotice && (
                        <p className="checkout-fee-notice" role="status">
                          Select one of your saved addresses below, or choose
                          &ldquo;Use a new delivery address&rdquo;.
                        </p>
                      )}

                      {savedAddresses.map((saved) => (
                        <label
                          key={saved.id}
                          className={`checkout-option ${
                            selectedAddressId === saved.id ? 'selected' : ''
                          }`}
                        >
                          <input
                            type="radio"
                            name="savedAddress"
                            checked={selectedAddressId === saved.id}
                            disabled={Boolean(pendingAttempt)}
                            onChange={() => selectSavedAddress(saved.id)}
                          />
                          <div>
                            <strong>
                              {saved.label}
                              {saved.isDefault ? ' (Default)' : ''}
                            </strong>
                            <p>
                              {saved.recipientName || savedFullName} ·{' '}
                              {saved.phone || `+63${savedPhoneDigits}`}
                            </p>
                            <p>{formatCustomerAddressLine(saved)}</p>
                            {saved.landmark && (
                              <p>Landmark: {saved.landmark}</p>
                            )}
                          </div>
                        </label>
                      ))}

                      <label
                        className={`checkout-option ${
                          selectedAddressId === 'new' ? 'selected' : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name="savedAddress"
                          checked={selectedAddressId === 'new'}
                          disabled={Boolean(pendingAttempt)}
                          onChange={() => selectSavedAddress('new')}
                        />
                        <div>
                          <strong>Use a new delivery address</strong>
                          <p>
                            Enter a structured delivery address for this order.
                          </p>
                        </div>
                      </label>
                    </div>
                  )}

                  {addressEditedFromSaved && (
                    <p className="checkout-fee-notice" role="status">
                      Address edited — this order will submit the updated
                      address snapshot below without modifying your saved
                      address.
                    </p>
                  )}

                  <div className="checkout-field">
                    <label htmlFor="recipient-name">
                      Recipient name <span>*</span>
                    </label>
                    <input
                      id="recipient-name"
                      maxLength={ADDRESS_FIELD_LIMITS.recipientName}
                      value={recipientName}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(
                          setRecipientName,
                          e.target.value
                        )
                      }
                      placeholder="Recipient full name"
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="recipient-phone">
                      Recipient phone <span>*</span>
                    </label>
                    <div className="checkout-phone">
                      <span>🇵🇭 +63</span>
                      <input
                        id="recipient-phone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={recipientPhone}
                        readOnly={Boolean(pendingAttempt)}
                        onChange={(e) =>
                          handleDeliveryFieldEdit(
                            setRecipientPhone,
                            e.target.value.replace(/\D/g, '')
                          )
                        }
                        placeholder="9171234567"
                        required
                      />
                    </div>
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="province">
                      Province <span>*</span>
                    </label>
                    <input
                      id="province"
                      maxLength={ADDRESS_FIELD_LIMITS.province}
                      value={province}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(setProvince, e.target.value)
                      }
                      placeholder="Enter province"
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="city">
                      City / Municipality <span>*</span>
                    </label>
                    <input
                      id="city"
                      maxLength={ADDRESS_FIELD_LIMITS.city}
                      value={city}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(setCity, e.target.value)
                      }
                      placeholder="Enter city or municipality"
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="barangay">
                      Barangay <span>*</span>
                    </label>
                    <input
                      id="barangay"
                      maxLength={ADDRESS_FIELD_LIMITS.barangay}
                      value={barangay}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(setBarangay, e.target.value)
                      }
                      placeholder="Enter barangay"
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="street">
                      Street / House number <span>*</span>
                    </label>
                    <textarea
                      id="street"
                      rows={2}
                      maxLength={ADDRESS_FIELD_LIMITS.street}
                      value={street}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(setStreet, e.target.value)
                      }
                      placeholder="Complete street address"
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="zip-code">
                      ZIP code <span>*</span>
                    </label>
                    <input
                      id="zip-code"
                      maxLength={ADDRESS_FIELD_LIMITS.zipCode}
                      value={zipCode}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(setZipCode, e.target.value)
                      }
                      placeholder="Enter ZIP code"
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="landmark">Landmark (optional)</label>
                    <input
                      id="landmark"
                      maxLength={ADDRESS_FIELD_LIMITS.landmark}
                      value={landmark}
                      readOnly={Boolean(pendingAttempt)}
                      onChange={(e) =>
                        handleDeliveryFieldEdit(setLandmark, e.target.value)
                      }
                      placeholder="Nearby landmark"
                    />
                  </div>
                </div>
              )}
            </section>

            {/* PAYMENT METHOD */}
            <section className="checkout-card">
              <h2>Payment method</h2>

              <label className="checkout-option selected">
                <input type="radio" name="payment" checked readOnly />

                <div>
                  <strong>
                    {fulfillment === 'pickup'
                      ? 'Cash on pickup'
                      : 'Cash on delivery'}
                  </strong>
                  <p>Pay cash when you receive your confirmed order.</p>
                </div>
              </label>

              <label className="checkout-option disabled">
                <input type="radio" name="payment" disabled />

                <div>
                  <strong>GCash (Unavailable)</strong>
                  <p>Online payment options are not yet available.</p>
                </div>
              </label>
            </section>

            {/* ORDER NOTES */}
            <section className="checkout-card">
              <h2>Order notes</h2>

              <div className="checkout-field">
                <label htmlFor="order-notes">
                  Special instructions (optional)
                </label>
                <textarea
                  id="order-notes"
                  rows={3}
                  maxLength={500}
                  value={notes}
                  readOnly={Boolean(pendingAttempt)}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Enter any special instructions"
                />
              </div>
            </section>
          </div>

          {/* ORDER SUMMARY */}
          <aside className="checkout-summary">
            <h2>Order summary</h2>

            {!catalogLoaded ? (
              <p className="checkout-fee-notice" role="status">
                Loading product details and live stock...
              </p>
            ) : (
              <div className="checkout-summary-items">
                {items.map((item) => (
                  <div
                    className="checkout-summary-item"
                    key={`${item.productId}-${item.variantId}-${item.sellingUnitId}`}
                  >
                    <ProductImageFrame
                      variant="checkout"
                      className="checkout-product-image"
                      variantImagePath={item.variant.imagePath}
                      productImagePath={item.product.imagePath}
                      alt={`${item.product.brandName} ${item.product.name}`}
                    />

                    <div className="checkout-product-info">
                      <small>{item.product.brandName}</small>
                      <strong>{item.product.name}</strong>
                      <span>
                        {item.quantity} × case · {item.unit.piecesPerUnit} pcs per case
                      </span>
                      <span>{item.totalPieces} pieces</span>
                      <b>{formatPhpPrice(item.subtotal)}</b>
                      {item.exceedsStock && (
                        <span style={{ color: '#dc2626', fontWeight: 600 }}>
                          {item.availablePieces === null
                            ? 'Availability unavailable'
                            : `Only ${Math.floor(item.availablePieces / item.unit.piecesPerUnit)} complete cases available`}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="checkout-summary-row">
              <span>Subtotal</span>
              <strong>{formatPhpPrice(subtotal)}</strong>
            </div>

            <div className="checkout-summary-row">
              <span>Delivery fee</span>
              <strong>
                {deliveryFee === null
                  ? 'To be confirmed'
                  : formatPhpPrice(deliveryFee)}
              </strong>
            </div>

            <div className="checkout-total">
              <span>
                {total === null ? 'Total' : 'Total amount'}
              </span>
              <strong>
                {total === null ? 'To be confirmed' : formatPhpPrice(total)}
              </strong>
            </div>

            {fulfillment === 'delivery' && (
              <p className="checkout-fee-notice">
                Delivery fee is to be confirmed by our team. Your subtotal is{' '}
                {formatPhpPrice(subtotal)}, and final payable total is pending
                delivery fee confirmation.
              </p>
            )}

            {!crossTabLocksSupported &&
              (!pendingAttempt || pendingAttempt.state === 'cleanup_pending') && (
              <div className="checkout-error" role="alert">
                {UNSUPPORTED_BROWSER_STORAGE_MESSAGE}
              </div>
            )}

            {error && (
              <div className="checkout-error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="checkout-place-order"
              disabled={
                pendingAttempt
                  ? submitting ||
                    recovering ||
                    (pendingAttempt.state === 'cleanup_pending' &&
                      !crossTabLocksSupported)
                  : !canSubmit
              }
              aria-busy={submitting || recovering}
            >
              {recovering
                ? 'Checking pending order...'
                : submitting
                  ? 'Placing order...'
                  : pendingAttempt?.state === 'cleanup_pending'
                    ? 'Retry cart cleanup'
                    : pendingAttempt
                      ? 'Retry pending order'
                      : 'Place order'}
            </button>

            <p className="checkout-item-count">
              {items.length} order item(s) · {totalPieces} pieces
            </p>
          </aside>
        </form>
      </main>

      <footer className="checkout-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>
    </div>
  )
}

export default Checkout
