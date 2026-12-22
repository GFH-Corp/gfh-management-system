import { DeliveryLocation, useDeliveryLocation } from '../components/DeliveryLocation.tsx'
import { provinceName } from '../utils/deliveryArea.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom'
import { useCheckout } from '../context/CheckoutContext'
import type { Customer, CustomerResolution } from '../context/CheckoutContext'
import { useCart } from '../context/CartContext'
import AccountNav from '../components/AccountNav'
import { loadAddresses } from '../utils/accountStore'
import type { SavedAddress } from '../utils/accountStore'
import {
  saveCustomerProfile,
  toNationalPhoneDigits,
} from '../utils/customerProfile'
import {
  ADDRESS_FIELD_LIMITS,
  buildSaveAddressRpcPayload,
  createDraftFromLegacyAddress,
  formatCustomerAddressLine,
  generateAddressUuid,
  isCurrentAddressRequest,
  resolveCreateAddressSubmission,
  toAddressPhoneDigits,
  validateAddressFormInput,
} from '../utils/addressModel.ts'
import type {
  ClassifiedAddressError,
  CustomerAddress,
} from '../utils/addressModel.ts'
import {
  AddressServiceError,
  deleteCustomerAddress,
  fetchCustomerAddressById,
  fetchCustomerAddresses,
  saveCustomerAddress,
  setCustomerDefaultAddress,
} from '../services/addressService.ts'
import {
  fetchCustomerOrders,
  getCustomerOrder,
} from '../services/orderService.ts'
import {
  OrderWorkflowServiceError,
  advanceOrderWorkflow,
  fetchOrderWorkflow,
} from '../services/orderWorkflowService.ts'
import {
  OrderFulfillmentServiceError,
  fetchOrderFulfillment,
} from '../services/orderFulfillmentService.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import { formatOrderTotalForStatus } from '../utils/adminModel.ts'
import {
  deriveOrderDisplayStatus,
  derivePaymentSummaryDisplay,
  selectOrdersForFulfillmentPreview,
} from '../utils/orderFulfillmentModel.ts'
import type { OrderFulfillmentState } from '../utils/orderFulfillmentModel.ts'
import {
  formatDeliveryAddressSnapshot,
  formatOrderItemTitle,
  formatOrderStatus,
  formatPaymentMethod,
} from '../utils/orderModel.ts'
import type { CustomerOrder } from '../utils/orderModel.ts'
import {
  createFrozenWorkflowSubmission,
  deriveQuotationBadge,
  hasAllowedWorkflowAction,
  isSafeWorkflowContext,
  selectPendingOrdersForWorkflowPreview,
} from '../utils/orderWorkflowModel.ts'
import type {
  FrozenWorkflowSubmission,
  OrderWorkflowState,
} from '../utils/orderWorkflowModel.ts'
import FulfillmentStatusBanner from '../components/fulfillment/FulfillmentStatusBanner.tsx'
import TransactionSummaryCard from '../components/fulfillment/TransactionSummaryCard.tsx'
import CancelOrderDialog from '../components/workflow/CancelOrderDialog.tsx'
import ConfirmWorkflowDialog from '../components/workflow/ConfirmWorkflowDialog.tsx'
import type { ConfirmDialogDetailRow } from '../components/workflow/ConfirmWorkflowDialog.tsx'
import WorkflowStatusBanner from '../components/workflow/WorkflowStatusBanner.tsx'
import './CustomerAccount.css'

type Tab = 'overview' | 'orders' | 'profile' | 'addresses'

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'orders', label: 'Orders & tracking' },
  { id: 'profile', label: 'Personal information' },
  { id: 'addresses', label: 'Delivery addresses' },
]

const STATUS_STEPS = [
  'Pending confirmation',
  'Confirmed',
  'Preparing',
  'Ready for pickup / Out for delivery',
  'Completed / Delivered',
]

function statusTimelineIndex(status: string): number {
  const normalized = status.trim().toLowerCase()
  switch (normalized) {
    case 'pending_confirmation':
      return 0
    case 'confirmed':
      return 1
    case 'preparing':
      return 2
    case 'ready_for_pickup':
    case 'out_for_delivery':
      return 3
    case 'completed':
    case 'delivered':
      return 4
    default:
      return -1
  }
}

type AddressFormState = {
  mode: 'create' | 'edit'
  addressId: string
  label: string
  recipientName: string
  phoneDigits: string
  province: string
  city: string
  barangay: string
  street: string
  zipCode: string
  landmark: string
  makeDefault: boolean
  isExistingDefault: boolean
  uncertainCreatePending: boolean
  fromLegacyReview: boolean
}

type AddressFormField =
  | 'label'
  | 'recipientName'
  | 'phoneDigits'
  | 'province'
  | 'city'
  | 'barangay'
  | 'street'
  | 'zipCode'
  | 'landmark'

function formatLegacyAddressLine(a: SavedAddress) {
  return [a.street, a.barangay, a.city, a.province, a.zipCode]
    .filter(Boolean)
    .join(', ')
}

function peso(value: number) {
  return value.toLocaleString('en-PH', {
    style: 'currency',
    currency: 'PHP',
  })
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
  })
}

function CustomerAccount() {
  const { customer, refreshCustomer } = useCheckout()
  const location = useLocation()

  if (!customer) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  return (
    <AccountContent
      key={customer.id}
      customer={customer}
      refreshCustomer={refreshCustomer}
    />
  )
}

function AccountContent({
  customer,
  refreshCustomer,
}: {
  customer: Customer
  refreshCustomer: () => Promise<CustomerResolution>
}) {
  const navigate = useNavigate()
  const userId = customer.id
  const email = customer.email
  const { cartCount } = useCart()
  const [searchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const initialTab: Tab =
    requestedTab === 'orders' ||
    requestedTab === 'profile' ||
    requestedTab === 'addresses'
      ? requestedTab
      : 'overview'

  const [tab, setTab] = useState<Tab>(initialTab)
  const [orders, setOrders] = useState<CustomerOrder[]>([])
  const [ordersLoadedKey, setOrdersLoadedKey] = useState<string | null>(null)
  const [ordersError, setOrdersError] = useState('')
  const [ordersRetrySeq, setOrdersRetrySeq] = useState(0)
  const [selectedOrder, setSelectedOrder] =
    useState<CustomerOrder | null>(null)

  const [orderWorkflowMap, setOrderWorkflowMap] = useState<
    Record<string, OrderWorkflowState>
  >({})
  const [orderFulfillmentMap, setOrderFulfillmentMap] = useState<
    Record<string, OrderFulfillmentState>
  >({})
  const [selectedWorkflow, setSelectedWorkflow] =
    useState<OrderWorkflowState | null>(null)
  const [selectedFulfillment, setSelectedFulfillment] =
    useState<OrderFulfillmentState | null>(null)
  const [selectedWorkflowLoading, setSelectedWorkflowLoading] = useState(false)
  const [selectedWorkflowError, setSelectedWorkflowError] = useState('')
  const [customerOrderDialog, setCustomerOrderDialog] = useState<
    null | 'accept_quote' | 'cancel'
  >(null)
  const [orderMutating, setOrderMutating] = useState(false)
  const [orderMutationError, setOrderMutationError] = useState('')
  const [orderMutationMessage, setOrderMutationMessage] = useState('')
  const [orderUncertainSubmission, setOrderUncertainSubmission] =
    useState<FrozenWorkflowSubmission | null>(null)

  const ordersFetchKey = `${userId}:${ordersRetrySeq}`
  const ordersLoading = ordersLoadedKey !== ordersFetchKey

  useEffect(() => {
    let active = true

    fetchCustomerOrders(userId)
      .then((list) => {
        if (!active) return
        setOrders(list)
        setOrdersError('')
        setOrdersLoadedKey(ordersFetchKey)
      })
      .catch((err) => {
        if (!active) return
        setOrders([])
        setOrdersError(
          err instanceof Error
            ? err.message
            : 'Unable to load your order history.'
        )
        setOrdersLoadedKey(ordersFetchKey)
      })

    return () => {
      active = false
    }
  }, [userId, ordersFetchKey])

  const [firstName, setFirstName] = useState(() => customer.firstName)
  const [lastName, setLastName] = useState(() => customer.lastName)
  const [phone, setPhone] = useState(() => toNationalPhoneDigits(customer.phone))
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMessage, setProfileMessage] = useState('')
  const [profileError, setProfileError] = useState('')

  const [addresses, setAddresses] = useState<CustomerAddress[]>([])
  const [addressesLoadedKey, setAddressesLoadedKey] = useState<string | null>(
    null
  )
  const [addressesError, setAddressesError] = useState('')
  const [addressRefreshWarning, setAddressRefreshWarning] = useState('')
  const [addressFeedback, setAddressFeedback] = useState('')
  const [noDefaultNotice, setNoDefaultNotice] = useState(false)
  const [addressForm, setAddressForm] = useState<AddressFormState | null>(null)
  const deliveryLocation = useDeliveryLocation(
    addressForm ? userId : null, addressForm?.province, addressForm?.city, addressForm?.barangay
  )
  const [addressError, setAddressError] = useState('')
  const [addressSaving, setAddressSaving] = useState(false)
  const [addressBusyId, setAddressBusyId] = useState<string | null>(null)

  const [legacyAddresses] = useState<SavedAddress[]>(() => loadAddresses(userId))

  const activeOwnerRef = useRef<string | null>(userId)
  const addressLoadSeqRef = useRef(0)
  const workflowPreviewSeqRef = useRef(0)
  const selectedOrderIdRef = useRef<string | null>(null)
  const selectedOrderSeqRef = useRef(0)
  const orderMutatingRef = useRef(false)
  const customerDialogOpenRef = useRef(false)
  const addressesLoadedForOwner = addressesLoadedKey === userId

  useEffect(() => {
    activeOwnerRef.current = userId
    return () => {
      activeOwnerRef.current = null
    }
  }, [userId])

  useEffect(() => {
    selectedOrderIdRef.current = selectedOrder?.id ?? null
  }, [selectedOrder])

  useEffect(() => {
    orderMutatingRef.current = orderMutating
  }, [orderMutating])

  useEffect(() => {
    customerDialogOpenRef.current = customerOrderDialog !== null
  }, [customerOrderDialog])

  // Bounded discovery of quotation and fulfillment status for active/recent orders.
  useEffect(() => {
    const workflowPreviewIds = selectPendingOrdersForWorkflowPreview(orders, 10)
    const fulfillmentPreviewIds = selectOrdersForFulfillmentPreview(orders, 10)
    if (
      workflowPreviewIds.length === 0 &&
      fulfillmentPreviewIds.length === 0
    ) {
      return
    }

    const reqSeq = ++workflowPreviewSeqRef.current
    const requestOwner = userId

    void Promise.all([
      Promise.allSettled(workflowPreviewIds.map((id) => fetchOrderWorkflow(id))),
      Promise.allSettled(
        fulfillmentPreviewIds.map((id) => fetchOrderFulfillment(id))
      ),
    ]).then(([wfResults, fulResults]) => {
      if (
        activeOwnerRef.current !== requestOwner ||
        workflowPreviewSeqRef.current !== reqSeq
      ) {
        return
      }

      if (wfResults.length > 0) {
        setOrderWorkflowMap((prev) => {
          const next = { ...prev }
          wfResults.forEach((res, idx) => {
            if (res.status === 'fulfilled') {
              next[workflowPreviewIds[idx]] = res.value
            }
          })
          return next
        })
      }

      if (fulResults.length > 0) {
        setOrderFulfillmentMap((prev) => {
          const next = { ...prev }
          fulResults.forEach((res, idx) => {
            if (res.status === 'fulfilled') {
              next[fulfillmentPreviewIds[idx]] = res.value
            }
          })
          return next
        })
      }
    })
  }, [orders, userId])

  const loadSelectedOrderAndWorkflow = useCallback(
    async (
      targetOrderId: string,
      options?: { silent?: boolean }
    ) => {
      const requestOwner = userId
      const reqSeq = ++selectedOrderSeqRef.current

      if (!options?.silent) {
        setSelectedWorkflowLoading(true)
        setSelectedWorkflowError('')
      }

      const [orderRes, workflowRes, fulfillmentRes] =
        await Promise.allSettled([
          getCustomerOrder(targetOrderId, requestOwner),
          fetchOrderWorkflow(targetOrderId),
          fetchOrderFulfillment(targetOrderId),
        ])

      if (
        !isSafeWorkflowContext(
          activeOwnerRef.current,
          requestOwner,
          selectedOrderIdRef.current,
          targetOrderId,
          selectedOrderSeqRef.current,
          reqSeq
        )
      ) {
        return
      }

      if (orderRes.status === 'fulfilled' && orderRes.value.ok) {
        const updatedOrder = orderRes.value.order
        setSelectedOrder(updatedOrder)
        setOrders((prev) =>
          prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
        )
      }

      const warnings: string[] = []
      if (workflowRes.status === 'fulfilled') {
        const wf = workflowRes.value
        setSelectedWorkflow(wf)
        setOrderWorkflowMap((prev) => ({ ...prev, [wf.order_id]: wf }))
      } else {
        setSelectedWorkflow(null)
        const reason = workflowRes.reason
        if (
          reason instanceof OrderWorkflowServiceError &&
          reason.classified.requiresAuthRecheck
        ) {
          void refreshCustomer()
        }
        warnings.push(
          reason instanceof Error
            ? reason.message
            : 'Unable to load order status.'
        )
      }

      if (fulfillmentRes.status === 'fulfilled') {
        const ful = fulfillmentRes.value
        setSelectedFulfillment(ful)
        setOrderFulfillmentMap((prev) => ({ ...prev, [ful.order_id]: ful }))
      } else {
        setSelectedFulfillment(null)
        const fulReason = fulfillmentRes.reason
        if (
          fulReason instanceof OrderFulfillmentServiceError &&
          fulReason.classified.requiresAuthRecheck
        ) {
          void refreshCustomer()
        }
        warnings.push(
          fulReason instanceof Error
            ? fulReason.message
            : 'Unable to load payment and delivery status.'
        )
      }

      setSelectedWorkflowError(warnings.join(' '))
      setSelectedWorkflowLoading(false)
    },
    [refreshCustomer, userId]
  )

  const selectedOrderIdValue = selectedOrder?.id ?? null

  useEffect(() => {
    if (!selectedOrderIdValue) return
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadSelectedOrderAndWorkflow(selectedOrderIdValue)
      }
    })

    const handleFocus = () => {
      if (!orderMutatingRef.current && !customerDialogOpenRef.current) {
        void loadSelectedOrderAndWorkflow(selectedOrderIdValue, { silent: true })
      }
    }
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        !orderMutatingRef.current &&
        !customerDialogOpenRef.current
      ) {
        void loadSelectedOrderAndWorkflow(selectedOrderIdValue, { silent: true })
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [loadSelectedOrderAndWorkflow, selectedOrderIdValue])

  useEffect(() => {
    if (tab !== 'orders' || selectedOrderIdValue) return
    const handleFocus = () => {
      setOrdersRetrySeq((n) => n + 1)
    }
    window.addEventListener('focus', handleFocus)
    return () => {
      window.removeEventListener('focus', handleFocus)
    }
  }, [selectedOrderIdValue, tab])

  const handleAddressAuthError = useCallback(
    (classified: ClassifiedAddressError) => {
      if (classified.requiresAuthRecheck) {
        void refreshCustomer()
      }
      if (classified.requiresProfileCompletion) {
        navigate('/auth/complete-profile', {
          replace: true,
          state: { from: '/account?tab=addresses' },
        })
      }
    },
    [navigate, refreshCustomer]
  )

  const refreshSavedAddresses = useCallback(
    async (options?: {
      isBackground?: boolean
    }): Promise<{ ok: true; list: CustomerAddress[] } | { ok: false }> => {
      const requestOwner = userId
      const requestSeq = ++addressLoadSeqRef.current

      try {
        const list = await fetchCustomerAddresses(requestOwner)
        if (
          !isCurrentAddressRequest(
            activeOwnerRef.current,
            requestOwner,
            addressLoadSeqRef.current,
            requestSeq
          )
        ) {
          return { ok: false }
        }
        setAddresses(list)
        setAddressesError('')
        setAddressRefreshWarning('')
        setAddressesLoadedKey(requestOwner)
        if (list.length === 0 || list.some((item) => item.isDefault)) {
          setNoDefaultNotice(false)
        }
        return { ok: true, list }
      } catch (err) {
        if (
          !isCurrentAddressRequest(
            activeOwnerRef.current,
            requestOwner,
            addressLoadSeqRef.current,
            requestSeq
          )
        ) {
          return { ok: false }
        }

        const classified =
          err instanceof AddressServiceError ? err.classified : null
        if (classified) {
          handleAddressAuthError(classified)
        }

        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load your delivery addresses.'

        if (!options?.isBackground) {
          setAddresses([])
          setAddressesError(message)
          setAddressesLoadedKey(requestOwner)
        } else {
          setAddressRefreshWarning(message)
        }
        return { ok: false }
      }
    },
    [handleAddressAuthError, userId]
  )

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void refreshSavedAddresses()
      }
    })

    const handleFocus = () => {
      void refreshSavedAddresses({ isBackground: true })
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshSavedAddresses({ isBackground: true })
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [refreshSavedAddresses])

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault()
    if (savingProfile) return
    setProfileMessage('')
    setProfileError('')

    const trimmedFirst = firstName.trim()
    const trimmedLast = lastName.trim()

    if (!trimmedFirst || !trimmedLast) {
      setProfileError('Please enter your first and last name.')
      return
    }

    if (!/^9\d{9}$/.test(phone)) {
      setProfileError('Please enter a valid Philippine mobile number.')
      return
    }

    setSavingProfile(true)
    const saved = await saveCustomerProfile(userId, {
      firstName: trimmedFirst,
      lastName: trimmedLast,
      phoneDigits: phone,
    })

    if (!saved) {
      setSavingProfile(false)
      setProfileError('We could not save your details. Please try again.')
      return
    }

    const refreshed = await refreshCustomer()
    setSavingProfile(false)

    if (refreshed.status !== 'ok') {
      setProfileError('We could not confirm your saved details. Please try again.')
      return
    }

    setFirstName(saved.firstName)
    setLastName(saved.lastName)
    setPhone(toNationalPhoneDigits(saved.phone))
    setProfileMessage('Your information was saved.')
  }

  function updateAddressField(field: AddressFormField, value: string) {
    setAddressForm((current) =>
      current ? { ...current, [field]: value } : current
    )
  }

  function mergeVerifiedSavedAddress(savedRow: CustomerAddress) {
    setAddresses((current) => {
      const filtered = current.filter((item) => item.id !== savedRow.id)
      const normalized = savedRow.isDefault
        ? filtered.map((item) =>
            item.isDefault ? { ...item, isDefault: false } : item
          )
        : filtered
      return [...normalized, savedRow].sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
        return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
      })
    })
  }

  async function handleSaveAddress(event: FormEvent) {
    event.preventDefault()
    if (!addressForm || addressSaving || addressBusyId) return

    setAddressError('')
    setAddressFeedback('')

    if (!deliveryLocation.rate || deliveryLocation.unmatched) {
      setAddressError('Choose an active delivery area.')
      return
    }
    const validated = validateAddressFormInput({
      label: addressForm.label,
      recipientName: addressForm.recipientName,
      phoneDigits: addressForm.phoneDigits,
      province: provinceName,
      city: deliveryLocation.rate.city,
      barangay: deliveryLocation.rate.barangay,
      street: addressForm.street,
      zipCode: addressForm.zipCode,
      landmark: addressForm.landmark,
    })

    if (!validated.ok) {
      setAddressError(validated.message)
      return
    }

    const effectiveMakeDefault =
      addressForm.mode === 'edit' && addressForm.isExistingDefault
        ? false
        : addressForm.makeDefault

    const payload = buildSaveAddressRpcPayload({
      addressId: addressForm.addressId,
      label: validated.label,
      address: validated.address,
      makeDefault: effectiveMakeDefault,
      create: addressForm.mode === 'create',
    })

    setAddressSaving(true)

    if (addressForm.mode === 'create') {
      const outcome = await resolveCreateAddressSubmission({
        userId,
        payload,
        checkExistingFirst: addressForm.uncertainCreatePending,
        fetchById: fetchCustomerAddressById,
        saveRpc: saveCustomerAddress,
      })

      if (activeOwnerRef.current !== userId) {
        return
      }

      setAddressSaving(false)

      if (outcome.status === 'saved') {
        mergeVerifiedSavedAddress(outcome.address)
        setAddressForm(null)
        setAddressError('')
        setAddressFeedback(
          outcome.recovered
            ? 'Your delivery address was already saved and is now confirmed.'
            : 'Delivery address saved.'
        )
        const refreshed = await refreshSavedAddresses({ isBackground: true })
        if (!refreshed.ok) {
          setAddressRefreshWarning(
            'Your delivery address was saved, but we could not refresh the full list.'
          )
        }
        return
      }

      if (outcome.status === 'uncertain') {
        setAddressForm((current) =>
          current ? { ...current, uncertainCreatePending: true } : current
        )
        setAddressError(outcome.error.userMessage)
        return
      }

      if (outcome.status === 'conflict') {
        setAddressForm((current) =>
          current ? { ...current, uncertainCreatePending: false } : current
        )
        setAddressError(outcome.error.userMessage)
        void refreshSavedAddresses({ isBackground: true })
        return
      }

      handleAddressAuthError(outcome.error)
      setAddressError(outcome.error.userMessage)
      return
    }

    const editRes = await saveCustomerAddress(userId, payload)
    if (activeOwnerRef.current !== userId) {
      return
    }

    setAddressSaving(false)

    if (editRes.ok) {
      mergeVerifiedSavedAddress(editRes.address)
      setAddressForm(null)
      setAddressError('')
      setAddressFeedback('Delivery address updated.')
      const refreshed = await refreshSavedAddresses({ isBackground: true })
      if (!refreshed.ok) {
        setAddressRefreshWarning(
          'Your delivery address was updated, but we could not refresh the full list.'
        )
      }
      return
    }

    handleAddressAuthError(editRes.error)
    if (editRes.error.shouldRefresh) {
      void refreshSavedAddresses({ isBackground: true })
    }
    setAddressError(editRes.error.userMessage)
  }

  async function handleSetDefaultAddress(address: CustomerAddress) {
    if (addressSaving || addressBusyId) return
    setAddressError('')
    setAddressFeedback('')
    setAddressBusyId(address.id)

    const res = await setCustomerDefaultAddress(userId, address.id)
    if (activeOwnerRef.current !== userId) {
      return
    }

    setAddressBusyId(null)

    if (res.ok) {
      mergeVerifiedSavedAddress(res.address)
      setNoDefaultNotice(false)
      setAddressFeedback(`${res.address.label} is now your default delivery address.`)
      const refreshed = await refreshSavedAddresses({ isBackground: true })
      if (!refreshed.ok) {
        setAddressRefreshWarning(
          'Your default address was updated, but we could not refresh the full list.'
        )
      }
      return
    }

    handleAddressAuthError(res.error)
    if (res.error.shouldRefresh) {
      void refreshSavedAddresses({ isBackground: true })
    }
    setAddressError(res.error.userMessage)
  }

  async function handleDeleteAddress(address: CustomerAddress) {
    if (addressSaving || addressBusyId) return
    if (!window.confirm(`Delete "${address.label}"?`)) return

    setAddressError('')
    setAddressFeedback('')
    setAddressBusyId(address.id)

    const res = await deleteCustomerAddress(address.id)
    if (activeOwnerRef.current !== userId) {
      return
    }

    const refreshed = await refreshSavedAddresses({ isBackground: true })
    if (activeOwnerRef.current !== userId) {
      return
    }

    setAddressBusyId(null)

    if (!res.ok) {
      handleAddressAuthError(res.error)
      setAddressError(res.error.userMessage)
      return
    }

    if (res.result.deleted) {
      setAddressFeedback(`"${address.label}" was deleted.`)
      if (
        address.isDefault &&
        refreshed.ok &&
        refreshed.list.length > 0 &&
        !refreshed.list.some((item) => item.isDefault)
      ) {
        setNoDefaultNotice(true)
      }
    } else {
      setAddressFeedback(
        'That address was already removed. Your address list has been refreshed.'
      )
    }

    if (!refreshed.ok) {
      setAddressRefreshWarning(
        'The delete request finished, but we could not refresh your address list.'
      )
    }
  }

  function openOrderDetails(order: CustomerOrder) {
    setTab('orders')
    setSelectedOrder(order)
    setSelectedWorkflow(null)
    setSelectedFulfillment(orderFulfillmentMap[order.id] ?? null)
    setSelectedWorkflowError('')
    setCustomerOrderDialog(null)
    setOrderMutationError('')
    setOrderMutationMessage('')
    setOrderUncertainSubmission(null)
  }

  function closeOrderDetails() {
    setSelectedOrder(null)
    setSelectedWorkflow(null)
    setSelectedFulfillment(null)
    setSelectedWorkflowError('')
    setCustomerOrderDialog(null)
    setOrderMutationError('')
    setOrderMutationMessage('')
    setOrderUncertainSubmission(null)
  }

  async function executeCustomerSubmission(
    submission: FrozenWorkflowSubmission,
    successText: string
  ) {
    if (orderMutatingRef.current) return
    const requestOwner = userId
    const targetOrderId = submission.orderId
    const seqAtStart = selectedOrderSeqRef.current

    setOrderMutating(true)
    orderMutatingRef.current = true
    setOrderMutationError('')
    setOrderMutationMessage('')

    try {
      const response = await advanceOrderWorkflow(submission.payload)

      if (
        activeOwnerRef.current !== requestOwner ||
        selectedOrderIdRef.current !== targetOrderId
      ) {
        return
      }

      setOrderMutating(false)
      orderMutatingRef.current = false
      setOrderUncertainSubmission(null)
      setCustomerOrderDialog(null)
      setSelectedWorkflow(response.workflow)
      setOrderWorkflowMap((prev) => ({
        ...prev,
        [response.workflow.order_id]: response.workflow,
      }))
      setOrderMutationMessage(
        response.replayed
          ? `${successText} (Confirmed from existing request receipt.)`
          : successText
      )

      await loadSelectedOrderAndWorkflow(targetOrderId, { silent: true })
      setOrdersRetrySeq((n) => n + 1)
    } catch (err) {
      if (
        activeOwnerRef.current !== requestOwner ||
        selectedOrderIdRef.current !== targetOrderId ||
        selectedOrderSeqRef.current !== seqAtStart
      ) {
        return
      }

      setOrderMutating(false)
      orderMutatingRef.current = false

      if (err instanceof OrderWorkflowServiceError) {
        const classified = err.classified
        if (classified.requiresAuthRecheck) {
          setOrderUncertainSubmission(null)
          setOrderMutationError(classified.userMessage)
          void refreshCustomer()
          return
        }

        if (classified.isUncertain) {
          setOrderUncertainSubmission(submission)
          setOrderMutationError(classified.userMessage)
          return
        }

        setOrderUncertainSubmission(null)
        if (classified.isQuoteChanged || classified.code === 'GFH_WORKFLOW_CHANGED') {
          setCustomerOrderDialog(null)
        }
        setOrderMutationError(classified.userMessage)
        if (classified.shouldRefreshWorkflow) {
          void loadSelectedOrderAndWorkflow(targetOrderId, { silent: true })
        }
        return
      }

      setOrderUncertainSubmission(submission)
      setOrderMutationError(
        'We could not confirm whether your request completed. Please refresh order status or retry the exact same request.'
      )
    }
  }

  function handleAcceptDeliveryQuote() {
    if (!selectedOrder || !selectedWorkflow?.quote) return
    const frozen = createFrozenWorkflowSubmission({
      orderId: selectedOrder.id,
      ownerId: userId,
      expectedVersion: selectedWorkflow.version,
      action: 'accept_delivery_quote',
      quoteId: selectedWorkflow.quote.id,
    })
    void executeCustomerSubmission(
      frozen,
      'Delivery quotation accepted. Your order is now confirmed!'
    )
  }

  function handleCustomerCancelSubmit(reason: string) {
    if (!selectedOrder || !selectedWorkflow) return
    const frozen = createFrozenWorkflowSubmission({
      orderId: selectedOrder.id,
      ownerId: userId,
      expectedVersion: selectedWorkflow.version,
      action: 'cancel',
      reason,
    })
    void executeCustomerSubmission(
      frozen,
      'Your order has been cancelled.'
    )
  }

  function handleRetryCustomerUncertain() {
    if (!orderUncertainSubmission) return
    const successText =
      orderUncertainSubmission.action === 'accept_delivery_quote'
        ? 'Delivery quotation accepted. Your order is now confirmed!'
        : 'Your order has been cancelled.'
    void executeCustomerSubmission(orderUncertainSubmission, successText)
  }

  function closeCustomerOrderDialog() {
    if (orderMutating) return
    setCustomerOrderDialog(null)
    setOrderUncertainSubmission(null)
    setOrderMutationError('')
  }

  function changeTab(next: Tab) {
    setTab(next)
    closeOrderDetails()
  }

  const savedFullName = `${customer.firstName} ${customer.lastName}`.trim()
  const savedPhone = toNationalPhoneDigits(customer.phone)
  const displayName = savedFullName || email

  return (
    <div className="account-page">
      <header className="account-header">
        <Link to="/products" className="account-brand">
          <h2>GFH Corp</h2>
          <span>FOOD &amp; BEVERAGES</span>
        </Link>

        <nav className="account-header-nav" aria-label="Store navigation">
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
            <svg
              width="21"
              height="21"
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
            <span>{cartCount}</span>
          </Link>
          <AccountNav />
        </div>
      </header>

      <main className="account-main">
        <div className="account-welcome">
          <h1>My Account</h1>
          <p>
            Signed in as <strong>{displayName}</strong>
          </p>
        </div>

        <div className="account-layout">
          <nav className="account-tabs" aria-label="Account sections">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={
                  tab === item.id
                    ? 'account-tab active'
                    : 'account-tab'
                }
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => changeTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <section className="account-panel">
            {/* OVERVIEW */}
            {tab === 'overview' && (
              <>
                <h2>Overview</h2>

                <div className="account-stats">
                  <div className="account-stat">
                    <span>Total orders</span>
                    <strong>{ordersLoading ? '…' : orders.length}</strong>
                  </div>
                  <div className="account-stat">
                    <span>Saved addresses</span>
                    <strong>
                      {!addressesLoadedForOwner
                        ? '…'
                        : addressesError
                          ? '—'
                          : addresses.length}
                    </strong>
                  </div>
                  <div className="account-stat">
                    <span>Items in cart</span>
                    <strong>{cartCount}</strong>
                  </div>
                </div>

                <h3>Latest order</h3>

                {ordersLoading ? (
                  <p className="account-empty" role="status">
                    Loading your recent orders...
                  </p>
                ) : ordersError ? (
                  <p className="account-error" role="alert">
                    {ordersError}{' '}
                    <button
                      type="button"
                      className="account-secondary"
                      onClick={() => setOrdersRetrySeq((n) => n + 1)}
                    >
                      Retry
                    </button>
                  </p>
                ) : orders.length > 0 ? (
                  (() => {
                    const latestOrder = orders[0]
                    const latestQuoteBadge = deriveQuotationBadge(
                      orderWorkflowMap[latestOrder.id] ?? null,
                      'customer'
                    )
                    const latestFulfillment =
                      orderFulfillmentMap[latestOrder.id] ?? null
                    const latestStatus = deriveOrderDisplayStatus(
                      latestOrder.status,
                      latestFulfillment
                    )
                    return (
                      <button
                        type="button"
                        className="account-order-row"
                        onClick={() => openOrderDetails(latestOrder)}
                      >
                        <span>
                          <strong>{latestOrder.orderNumber}</strong>
                          <small>{formatDate(latestOrder.createdAt)}</small>
                          {latestQuoteBadge && (
                            <span
                              className={`account-quote-pill ${latestQuoteBadge.tone}`}
                            >
                              {latestQuoteBadge.label}
                            </span>
                          )}
                        </span>
                        <span className="account-badge">
                          {latestStatus.label}
                        </span>
                      </button>
                    )
                  })()
                ) : (
                  <p className="account-empty">
                    You haven't placed any orders yet.{' '}
                    <Link to="/products">Browse products</Link>
                  </p>
                )}
              </>
            )}

            {/* ORDERS LIST */}
            {tab === 'orders' && !selectedOrder && (
              <>
                <h2>Order history</h2>

                {ordersLoading ? (
                  <p className="account-empty" role="status">
                    Loading your order history...
                  </p>
                ) : ordersError ? (
                  <div role="alert">
                    <p className="account-error">{ordersError}</p>
                    <button
                      type="button"
                      className="account-secondary"
                      onClick={() => setOrdersRetrySeq((n) => n + 1)}
                    >
                      Retry loading orders
                    </button>
                  </div>
                ) : orders.length === 0 ? (
                  <p className="account-empty">
                    You haven't placed any orders yet.{' '}
                    <Link to="/products">Browse products</Link>
                  </p>
                ) : (
                  <div className="account-order-list">
                    {orders.map((order) => {
                      const rowWf = orderWorkflowMap[order.id] ?? null
                      const rowFul = orderFulfillmentMap[order.id] ?? null
                      const quoteBadge = deriveQuotationBadge(rowWf, 'customer')
                      const statusDisplay = deriveOrderDisplayStatus(
                        order.status,
                        rowFul
                      )
                      const payDisplay = rowFul
                        ? derivePaymentSummaryDisplay(rowFul, order.status)
                        : null
                      return (
                        <button
                          type="button"
                          key={order.id}
                          className="account-order-row"
                          onClick={() => openOrderDetails(order)}
                        >
                          <span>
                            <strong>{order.orderNumber}</strong>
                            <small>{formatDate(order.createdAt)}</small>
                            {quoteBadge && (
                              <span
                                className={`account-quote-pill ${quoteBadge.tone}`}
                              >
                                {quoteBadge.label}
                              </span>
                            )}
                            {payDisplay && payDisplay.confirmedPayment && (
                              <span className="account-quote-pill success">
                                Paid · {peso(payDisplay.confirmedPayment.amount)}
                              </span>
                            )}
                          </span>
                          <span className="account-order-total">
                            {formatOrderTotalForStatus(
                              order.total,
                              order.status
                            )}
                          </span>
                          <span className="account-badge">
                            {statusDisplay.label}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </>
            )}

            {/* ORDER DETAIL */}
            {tab === 'orders' && selectedOrder && (() => {
              const effectiveStatus =
                selectedFulfillment?.status ??
                selectedWorkflow?.status ??
                selectedOrder.status
              const detailStatus = deriveOrderDisplayStatus(
                effectiveStatus,
                selectedFulfillment
              )
              const detailPayment = derivePaymentSummaryDisplay(
                selectedFulfillment,
                effectiveStatus
              )
              const effectiveSubtotal =
                selectedFulfillment?.subtotal ??
                selectedWorkflow?.subtotal ??
                selectedOrder.subtotal
              const effectiveDeliveryFee = selectedFulfillment
                ? selectedFulfillment.delivery_fee
                : selectedWorkflow
                  ? selectedWorkflow.delivery_fee
                  : selectedOrder.deliveryFee
              const effectiveTotal = selectedFulfillment
                ? selectedFulfillment.total
                : selectedWorkflow
                  ? selectedWorkflow.total
                  : selectedOrder.total

              return (
              <div className="account-order-detail">
                <div className="account-detail-actions">
                  <button
                    type="button"
                    className="account-secondary"
                    onClick={closeOrderDetails}
                  >
                    ← Back to orders
                  </button>
                  <div className="account-address-toolbar">
                    {hasAllowedWorkflowAction(selectedWorkflow, 'cancel') && (
                      <button
                        type="button"
                        className="account-danger"
                        disabled={orderMutating}
                        onClick={() => {
                          setOrderMutationError('')
                          setOrderMutationMessage('')
                          setOrderUncertainSubmission(null)
                          setCustomerOrderDialog('cancel')
                        }}
                      >
                        Cancel Order
                      </button>
                    )}
                    <button
                      type="button"
                      className="account-primary"
                      onClick={() => window.print()}
                    >
                      Print order summary
                    </button>
                  </div>
                </div>

                <h2>Order {selectedOrder.orderNumber}</h2>
                <p className="account-muted">
                  Placed {formatDate(selectedOrder.createdAt)} ·{' '}
                  <strong>{detailStatus.label}</strong> ·{' '}
                  <span>{detailPayment.label}</span>
                </p>

                {orderMutationMessage && (
                  <p className="account-success" role="status" style={{ marginBottom: 12 }}>
                    {orderMutationMessage}
                  </p>
                )}

                {orderMutationError && !customerOrderDialog && (
                  <div className="account-notice" role="alert" style={{ marginBottom: 12 }}>
                    <span className="account-error">{orderMutationError}</span>
                  </div>
                )}

                {selectedWorkflowLoading && !selectedWorkflow && (
                  <p className="account-muted" role="status">
                    Checking order, payment, and delivery status...
                  </p>
                )}

                {selectedWorkflowError && (
                  <div className="account-notice account-notice-actions" role="alert">
                    <span className="account-error">{selectedWorkflowError}</span>
                    <button
                      type="button"
                      className="account-secondary"
                      onClick={() =>
                        void loadSelectedOrderAndWorkflow(selectedOrder.id)
                      }
                    >
                      Retry
                    </button>
                  </div>
                )}

                {selectedWorkflow && (
                  <div style={{ marginBottom: 14 }}>
                    <WorkflowStatusBanner
                      workflow={selectedWorkflow}
                      orderNumber={selectedOrder.orderNumber}
                      audience="customer"
                      quoteActionSlot={
                        hasAllowedWorkflowAction(
                          selectedWorkflow,
                          'accept_delivery_quote'
                        ) &&
                        selectedWorkflow.quote?.state ===
                          'awaiting_acceptance' ? (
                          <button
                            type="button"
                            className="account-primary"
                            disabled={orderMutating}
                            onClick={() => {
                              setOrderMutationError('')
                              setOrderMutationMessage('')
                              setOrderUncertainSubmission(null)
                              setCustomerOrderDialog('accept_quote')
                            }}
                          >
                            Accept Delivery Quotation
                          </button>
                        ) : undefined
                      }
                    />
                  </div>
                )}

                {selectedFulfillment && (
                  <div style={{ marginBottom: 14 }}>
                    <FulfillmentStatusBanner
                      fulfillment={selectedFulfillment}
                      audience="customer"
                    />
                  </div>
                )}

                {selectedFulfillment && (
                  <div style={{ marginBottom: 18 }}>
                    <TransactionSummaryCard
                      orderNumber={selectedOrder.orderNumber}
                      fulfillment={selectedFulfillment}
                      audience="customer"
                    />
                  </div>
                )}

                <div className="account-print-status-summary">
                  <strong>Order Status:</strong> {detailStatus.label} ·{' '}
                  <strong>Payment:</strong> {detailPayment.label}
                  {effectiveStatus.trim().toLowerCase() === 'cancelled' &&
                    selectedWorkflow?.cancellation_reason && (
                      <span> — {selectedWorkflow.cancellation_reason}</span>
                    )}
                  {selectedOrder.statusHistory.length > 0 && (
                    <div className="account-print-status-history">
                      <strong>History:</strong>{' '}
                      {selectedOrder.statusHistory
                        .map(
                          (entry) =>
                            `${formatOrderStatus(entry.status)} (${formatDate(entry.createdAt)})`
                        )
                        .join(' → ')}
                    </div>
                  )}
                </div>

                {effectiveStatus.trim().toLowerCase() === 'cancelled' ? (
                  <p className="account-error account-screen-only" role="status">
                    Status: Cancelled
                    {selectedWorkflow?.cancellation_reason
                      ? ` — ${selectedWorkflow.cancellation_reason}`
                      : ''}
                  </p>
                ) : (
                  <ol className="account-timeline" aria-label="Order tracking">
                    {STATUS_STEPS.map((step, index) => {
                      const current = Math.max(
                        0,
                        statusTimelineIndex(effectiveStatus)
                      )
                      const state =
                        index < current
                          ? 'done'
                          : index === current
                            ? 'current'
                            : ''

                      return (
                        <li key={step} className={state}>
                          <span className="account-dot" />
                          {step}
                        </li>
                      )
                    })}
                  </ol>
                )}

                {selectedOrder.statusHistory.length > 0 && (
                  <div
                    className="account-muted account-screen-only"
                    style={{ marginBottom: '18px' }}
                  >
                    <strong>Status updates:</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                      {selectedOrder.statusHistory.map((entry) => (
                        <li key={entry.id}>
                          {formatOrderStatus(entry.status)} —{' '}
                          {formatDate(entry.createdAt)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="account-info-grid">
                  <div>
                    <span>Customer</span>
                    <strong>{selectedOrder.customerName}</strong>
                    <small>{selectedOrder.email}</small>
                    <small>{selectedOrder.phone}</small>
                  </div>
                  <div>
                    <span>
                      {selectedOrder.fulfillmentMethod === 'pickup'
                        ? 'Pickup'
                        : 'Delivery address'}
                    </span>
                    <strong>
                      {selectedOrder.fulfillmentMethod === 'pickup'
                        ? 'Store pickup'
                        : formatDeliveryAddressSnapshot(
                            selectedOrder.deliveryAddressSnapshot,
                            selectedOrder.deliveryAddress
                          )}
                    </strong>
                  </div>
                  <div>
                    <span>Payment method</span>
                    <strong>{formatPaymentMethod(selectedOrder.paymentMethod)}</strong>
                  </div>
                  <div>
                    <span>Payment status</span>
                    <strong>{detailPayment.label}</strong>
                    {detailPayment.confirmedPayment?.reference_number && (
                      <small>{detailPayment.confirmedPayment.reference_number}</small>
                    )}
                  </div>
                </div>

                <table className="account-items">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Unit</th>
                      <th>Qty</th>
                      <th>Price</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td>{formatOrderItemTitle(item)}</td>
                        <td>
                          {item.unitName} ({item.totalPieces} pcs)
                        </td>
                        <td>{item.quantity}</td>
                        <td>{peso(item.unitPrice)}</td>
                        <td>{peso(item.lineTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="account-totals">
                  <div>
                    <span>Subtotal</span>
                    <strong>{peso(effectiveSubtotal)}</strong>
                  </div>
                  <div>
                    <span>Delivery fee</span>
                    <strong>
                      {formatOrderTotalForStatus(
                        effectiveDeliveryFee,
                        effectiveStatus
                      )}
                    </strong>
                  </div>
                  {selectedWorkflow?.quote &&
                    selectedWorkflow.quote.state !== 'accepted' && (
                      <div>
                        <span>Proposed quoted total</span>
                        <strong>
                          {peso(selectedWorkflow.quote.quoted_total)}
                        </strong>
                      </div>
                    )}
                  <div className="grand">
                    <span>
                      {effectiveStatus.trim().toLowerCase() === 'cancelled' &&
                      effectiveTotal !== null
                        ? 'Cancelled accepted total (Unpaid)'
                        : 'Total'}
                    </span>
                    <strong>
                      {formatOrderTotalForStatus(
                        effectiveTotal,
                        effectiveStatus
                      )}
                    </strong>
                  </div>
                </div>

                {selectedOrder.notes && (
                  <p className="account-muted">
                    Notes: {selectedOrder.notes}
                  </p>
                )}

                <p className="account-muted account-screen-only">
                  <Link
                    to={`/order-confirmation?order=${encodeURIComponent(selectedOrder.id)}`}
                  >
                    Open order confirmation view
                  </Link>
                </p>

                <p className="account-print-disclaimer">
                  GFH Corp internal customer order summary. For reference only —
                  not a government-authorized BIR official sales invoice or VAT
                  receipt.
                </p>

                {customerOrderDialog === 'accept_quote' &&
                  selectedWorkflow?.quote && (
                    <ConfirmWorkflowDialog
                      open
                      title="Accept Delivery Quotation"
                      subtitle={`Confirm final Cash on Delivery amount for order ${selectedOrder.orderNumber}.`}
                      details={
                        [
                          {
                            label: 'Order reference',
                            value: selectedOrder.orderNumber,
                          },
                          {
                            label: 'Merchandise subtotal',
                            value: peso(selectedWorkflow.subtotal),
                          },
                          {
                            label: 'Quoted delivery fee',
                            value:
                              selectedWorkflow.quote.fee === 0
                                ? `${peso(0)} (Free delivery)`
                                : peso(selectedWorkflow.quote.fee),
                          },
                          {
                            label: 'Payment method',
                            value: 'Cash on Delivery',
                          },
                          {
                            label: 'Quotation expires (Manila)',
                            value: formatManilaDateTime(
                              selectedWorkflow.quote.expires_at
                            ),
                          },
                          {
                            label: 'Confirmed final total',
                            value: peso(selectedWorkflow.quote.quoted_total),
                            highlight: true,
                          },
                        ] satisfies ConfirmDialogDetailRow[]
                      }
                      warningText="By accepting this delivery quotation, your order moves to Confirmed with the final Cash on Delivery amount shown above."
                      confirmLabel="Accept Delivery Quotation"
                      submitting={orderMutating}
                      uncertainRetryAvailable={
                        orderUncertainSubmission?.action ===
                        'accept_delivery_quote'
                      }
                      errorMessage={orderMutationError}
                      onConfirm={handleAcceptDeliveryQuote}
                      onRetrySameRequest={handleRetryCustomerUncertain}
                      onRefreshStatus={() =>
                        void loadSelectedOrderAndWorkflow(selectedOrder.id)
                      }
                      onClose={closeCustomerOrderDialog}
                    />
                  )}

                <CancelOrderDialog
                  key={`${selectedOrder.id}:cust-cancel:${customerOrderDialog === 'cancel' ? 'open' : 'closed'}`}
                  open={customerOrderDialog === 'cancel'}
                  orderNumber={selectedOrder.orderNumber}
                  audience="customer"
                  submitting={orderMutating}
                  uncertainRetryAvailable={
                    orderUncertainSubmission?.action === 'cancel'
                  }
                  errorMessage={orderMutationError}
                  onClearError={() => setOrderMutationError('')}
                  onSubmitReason={handleCustomerCancelSubmit}
                  onRetrySameRequest={handleRetryCustomerUncertain}
                  onRefreshStatus={() =>
                    void loadSelectedOrderAndWorkflow(selectedOrder.id)
                  }
                  onClose={closeCustomerOrderDialog}
                />
              </div>
              )
            })()}

            {/* PROFILE */}
            {tab === 'profile' && (
              <form
                className="account-form"
                onSubmit={handleSaveProfile}
                noValidate
              >
                <h2>Personal information</h2>

                <label>
                  Email address
                  <input type="email" value={email} readOnly />
                </label>

                <label>
                  First name
                  <input
                    type="text"
                    value={firstName}
                    autoComplete="given-name"
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </label>

                <label>
                  Last name
                  <input
                    type="text"
                    value={lastName}
                    autoComplete="family-name"
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </label>

                <label>
                  Phone number (+63)
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="9XX XXX XXXX"
                    autoComplete="tel-national"
                    value={phone}
                    onChange={(e) =>
                      setPhone(e.target.value.replace(/\D/g, ''))
                    }
                  />
                </label>

                {profileError && (
                  <p className="account-error" role="alert">
                    {profileError}
                  </p>
                )}
                {profileMessage && (
                  <p className="account-success" role="status">
                    {profileMessage}
                  </p>
                )}

                <button
                  type="submit"
                  className="account-primary"
                  disabled={savingProfile}
                  aria-busy={savingProfile}
                >
                  {savingProfile ? 'Saving...' : 'Save changes'}
                </button>
              </form>
            )}

            {/* ADDRESSES */}
            {tab === 'addresses' && !addressForm && (
              <>
                <div className="account-detail-actions">
                  <h2>Delivery addresses</h2>
                  <button
                    type="button"
                    className="account-primary"
                    disabled={addressSaving || Boolean(addressBusyId)}
                    onClick={() => {
                      setAddressError('')
                      setAddressFeedback('')
                      setAddressForm({
                        mode: 'create',
                        addressId: generateAddressUuid(),
                        label: '',
                        recipientName: savedFullName,
                        phoneDigits: savedPhone,
                        province: '',
                        city: '',
                        barangay: '',
                        street: '',
                        zipCode: '',
                        landmark: '',
                        makeDefault: addresses.length === 0,
                        isExistingDefault: false,
                        uncertainCreatePending: false,
                        fromLegacyReview: false,
                      })
                    }}
                  >
                    + Add address
                  </button>
                </div>

                {addressFeedback && (
                  <p className="account-success" role="status">
                    {addressFeedback}
                  </p>
                )}

                {addressError && (
                  <p className="account-error" role="alert">
                    {addressError}
                  </p>
                )}

                {addressRefreshWarning && (
                  <div className="account-notice account-notice-actions" role="status">
                    <span>{addressRefreshWarning}</span>
                    <button
                      type="button"
                      className="account-secondary"
                      onClick={() => void refreshSavedAddresses({ isBackground: true })}
                    >
                      Retry refresh
                    </button>
                  </div>
                )}

                {noDefaultNotice && (
                  <div className="account-notice" role="status">
                    You no longer have a default delivery address. Choose one below
                    by clicking &ldquo;Set as default&rdquo;, or select an address
                    each time you check out.
                  </div>
                )}

                {!addressesLoadedForOwner ? (
                  <p className="account-empty" role="status">
                    Loading your saved delivery addresses...
                  </p>
                ) : addressesError ? (
                  <div role="alert">
                    <p className="account-error">{addressesError}</p>
                    <button
                      type="button"
                      className="account-secondary"
                      onClick={() => void refreshSavedAddresses()}
                    >
                      Retry loading addresses
                    </button>
                  </div>
                ) : addresses.length === 0 ? (
                  <p className="account-empty">
                    No saved addresses yet. Add a delivery address so you can
                    select it faster at checkout.
                  </p>
                ) : (
                  <div className="account-address-list">
                    {addresses.map((address) => {
                      const rowBusy = addressBusyId === address.id
                      return (
                        <article
                          key={address.id}
                          className="account-address"
                        >
                          <div className="account-address-header">
                            <strong>{address.label}</strong>
                            {address.isDefault && (
                              <span className="account-badge">Default</span>
                            )}
                          </div>
                          <span>
                            {address.recipientName} · {address.phone}
                          </span>
                          <span>{formatCustomerAddressLine(address)}</span>
                          {address.landmark && (
                            <small>Landmark: {address.landmark}</small>
                          )}
                          <div className="account-address-actions">
                            {!address.isDefault && (
                              <button
                                type="button"
                                className="account-secondary"
                                disabled={addressSaving || Boolean(addressBusyId)}
                                onClick={() => void handleSetDefaultAddress(address)}
                              >
                                {rowBusy ? 'Updating...' : 'Set as default'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="account-secondary"
                              disabled={addressSaving || Boolean(addressBusyId)}
                              onClick={() => {
                                setAddressError('')
                                setAddressFeedback('')
                                setAddressForm({
                                  mode: 'edit',
                                  addressId: address.id,
                                  label: address.label,
                                  recipientName: address.recipientName,
                                  phoneDigits: toAddressPhoneDigits(address.phone),
                                  province: address.province,
                                  city: address.city,
                                  barangay: address.barangay,
                                  street: address.street,
                                  zipCode: address.zipCode,
                                  landmark: address.landmark ?? '',
                                  makeDefault: false,
                                  isExistingDefault: address.isDefault,
                                  uncertainCreatePending: false,
                                  fromLegacyReview: false,
                                })
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="account-danger"
                              disabled={addressSaving || Boolean(addressBusyId)}
                              onClick={() => void handleDeleteAddress(address)}
                            >
                              {rowBusy ? 'Deleting...' : 'Delete'}
                            </button>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}

                {legacyAddresses.length > 0 && (
                  <section
                    className="account-legacy-section"
                    aria-label="Older addresses saved on this browser"
                  >
                    <h3>Older addresses saved on this browser</h3>
                    <p className="account-muted">
                      These older entries were saved only on this browser before
                      account syncing and are not yet part of your saved delivery
                      addresses. Review and save any entry you want to keep in
                      your account.
                    </p>
                    <div className="account-address-list">
                      {legacyAddresses.map((legacy) => (
                        <article
                          key={legacy.id}
                          className="account-address account-address-legacy"
                        >
                          <div className="account-address-header">
                            <strong>{legacy.label || 'Saved browser address'}</strong>
                            <span className="account-badge">Browser-only</span>
                          </div>
                          <span>
                            {legacy.recipient || savedFullName}
                            {legacy.phone
                              ? ` · +63 ${toAddressPhoneDigits(legacy.phone)}`
                              : ''}
                          </span>
                          <span>{formatLegacyAddressLine(legacy)}</span>
                          {legacy.landmark && (
                            <small>Landmark: {legacy.landmark}</small>
                          )}
                          <div className="account-address-actions">
                            <button
                              type="button"
                              className="account-secondary"
                              disabled={addressSaving || Boolean(addressBusyId)}
                              onClick={() => {
                                setAddressError('')
                                setAddressFeedback('')
                                const draft = createDraftFromLegacyAddress(
                                  legacy,
                                  addresses.length === 0
                                )
                                setAddressForm({
                                  mode: 'create',
                                  addressId: draft.addressId,
                                  label: draft.label,
                                  recipientName: draft.recipientName,
                                  phoneDigits: draft.phoneDigits,
                                  province: draft.province,
                                  city: draft.city,
                                  barangay: draft.barangay,
                                  street: draft.street,
                                  zipCode: draft.zipCode,
                                  landmark: draft.landmark,
                                  makeDefault: draft.makeDefault,
                                  isExistingDefault: false,
                                  uncertainCreatePending: false,
                                  fromLegacyReview: true,
                                })
                              }}
                            >
                              Review and save
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {tab === 'addresses' && addressForm && (
              <form
                className="account-form"
                onSubmit={(e) => void handleSaveAddress(e)}
                noValidate
              >
                <h2>
                  {addressForm.mode === 'edit'
                    ? 'Edit address'
                    : addressForm.fromLegacyReview
                      ? 'Review and save browser address'
                      : 'Add address'}
                </h2>

                {(
                  [
                    [
                      'label',
                      'Label (e.g. Home, Store)',
                      true,
                      ADDRESS_FIELD_LIMITS.label,
                    ],
                    [
                      'recipientName',
                      'Recipient name',
                      true,
                      ADDRESS_FIELD_LIMITS.recipientName,
                    ],
                    ['phoneDigits', 'Phone number (+63)', true, 10],
                    [
                      'street',
                      'Street / building / unit',
                      true,
                      ADDRESS_FIELD_LIMITS.street,
                    ],
                    [
                      'zipCode',
                      'ZIP code',
                      true,
                      ADDRESS_FIELD_LIMITS.zipCode,
                    ],
                    [
                      'landmark',
                      'Landmark (optional)',
                      false,
                      ADDRESS_FIELD_LIMITS.landmark,
                    ],
                  ] as [AddressFormField, string, boolean, number][]
                ).map(([field, fieldLabel, isRequired, maxLen]) => (
                  <div key={field} style={{display: 'contents'}}>
                    {field === 'street' && (
                      <DeliveryLocation location={deliveryLocation} disabled={addressSaving}
                        change={(province, city, barangay) => {
                          setAddressError('')
                          setAddressForm(old => old && ({ ...old, province, city, barangay }))
                        }}
                      />
                    )}
                  <label>
                    {fieldLabel}
                    {isRequired ? ' *' : ''}
                    <input
                      type={field === 'phoneDigits' ? 'tel' : 'text'}
                      inputMode={field === 'phoneDigits' ? 'numeric' : undefined}
                      placeholder={
                        field === 'phoneDigits' ? '9171234567' : undefined
                      }
                      value={addressForm[field]}
                      maxLength={maxLen}
                      onChange={(e) =>
                        updateAddressField(
                          field,
                          field === 'phoneDigits'
                            ? e.target.value.replace(/\D/g, '')
                            : e.target.value
                        )
                      }
                    />
                  </label>
                  </div>
                ))}

                {addressForm.mode === 'edit' && addressForm.isExistingDefault ? (
                  <p className="account-notice">
                    This is currently your default delivery address. Saving
                    changes keeps it as your default.
                  </p>
                ) : (
                  <label className="account-checkbox-row">
                    <input
                      type="checkbox"
                      checked={addressForm.makeDefault}
                      onChange={(e) =>
                        setAddressForm((current) =>
                          current
                            ? { ...current, makeDefault: e.target.checked }
                            : current
                        )
                      }
                    />
                    <span>Set as my default delivery address</span>
                  </label>
                )}

                {addressError && (
                  <p className="account-error" role="alert">
                    {addressError}
                  </p>
                )}

                <div className="account-detail-actions">
                  <button
                    type="submit"
                    className="account-primary"
                    disabled={addressSaving}
                    aria-busy={addressSaving}
                  >
                    {addressSaving
                      ? 'Saving...'
                      : addressForm.uncertainCreatePending
                        ? 'Check status & retry save'
                        : 'Save address'}
                  </button>
                  <button
                    type="button"
                    className="account-secondary"
                    disabled={addressSaving}
                    onClick={() => {
                      setAddressError('')
                      setAddressForm(null)
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>

      <footer className="account-footer">
        © 2026 GFH Corp. All rights reserved.
      </footer>
    </div>
  )
}

export default CustomerAccount
