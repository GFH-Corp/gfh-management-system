import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CashPaymentDialog from '../components/fulfillment/CashPaymentDialog.tsx'
import DispatchDeliveryDialog from '../components/fulfillment/DispatchDeliveryDialog.tsx'
import FulfillmentStatusBanner from '../components/fulfillment/FulfillmentStatusBanner.tsx'
import RecordDeliveryFailureDialog from '../components/fulfillment/RecordDeliveryFailureDialog.tsx'
import ReturnDeliveryDialog from '../components/fulfillment/ReturnDeliveryDialog.tsx'
import TransactionSummaryCard from '../components/fulfillment/TransactionSummaryCard.tsx'
import CancelOrderDialog from '../components/workflow/CancelOrderDialog.tsx'
import ConfirmWorkflowDialog from '../components/workflow/ConfirmWorkflowDialog.tsx'
import type { ConfirmDialogDetailRow } from '../components/workflow/ConfirmWorkflowDialog.tsx'
import DeliveryQuoteModal from '../components/workflow/DeliveryQuoteModal.tsx'
import WorkflowStatusBanner from '../components/workflow/WorkflowStatusBanner.tsx'
import { AdminServiceError, fetchAdminOrderDetail } from '../services/adminService.ts'
import {
  OrderFulfillmentServiceError,
  advanceOrderFulfillment,
  fetchOrderFulfillment,
} from '../services/orderFulfillmentService.ts'
import {
  OrderWorkflowServiceError,
  advanceOrderWorkflow,
  fetchOrderWorkflow,
} from '../services/orderWorkflowService.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import {
  formatAdminOrderStatus,
  formatAdminPaymentMethod,
  formatFulfillmentLabel,
  formatNullablePhpCurrency,
  formatOrderTotalForStatus,
  formatPhpCurrency,
} from '../utils/adminModel.ts'
import type { AdminOrderDetail } from '../utils/adminModel.ts'
import {
  formatManilaDateLabel,
  formatManilaDateTime,
} from '../utils/businessDates.ts'
import { formatDeliveryAddressSnapshot } from '../utils/orderModel.ts'
import {
  createFrozenFulfillmentSubmission,
  deriveOrderDisplayStatus,
  derivePaymentSummaryDisplay,
  getAdminCombinedActionPlan,
} from '../utils/orderFulfillmentModel.ts'
import type {
  FrozenFulfillmentSubmission,
  FulfillmentActionName,
  OrderFulfillmentState,
} from '../utils/orderFulfillmentModel.ts'
import {
  createFrozenWorkflowSubmission,
  isSafeWorkflowContext,
} from '../utils/orderWorkflowModel.ts'
import type {
  AdminPrimaryWorkflowAction,
  FrozenWorkflowSubmission,
  OrderWorkflowState,
} from '../utils/orderWorkflowModel.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { CopyIcon, RefreshIcon } from './components/AdminIcons.tsx'
import {
  AllocationStatusBadge,
  OrderStatusBadge,
  PaymentStateBadge,
} from './components/OrderStatusBadge.tsx'

type ActiveAdminDialog =
  | null
  | { kind: 'quote' }
  | { kind: 'confirm'; action: AdminPrimaryWorkflowAction }
  | { kind: 'cancel' }
  | { kind: 'cash_payment'; mode: 'complete_pickup' | 'complete_delivery' }
  | { kind: 'dispatch' }
  | { kind: 'delivery_failure' }
  | { kind: 'retry_delivery' }
  | { kind: 'return_delivery' }

function getConfirmCopy(action: AdminPrimaryWorkflowAction): {
  title: string
  subtitle: string
  warning: string
  confirmLabel: string
  successMessage: string
} {
  switch (action.action) {
    case 'confirm_pickup':
      return {
        title: 'Confirm Store Pickup Order',
        subtitle:
          'Confirm that this wholesale pickup order is accepted for fulfillment.',
        warning:
          'Confirming moves the order into Confirmed status. Stock remains reserved until pickup completion or cancellation.',
        confirmLabel: 'Confirm Order',
        successMessage: 'Pickup order confirmed.',
      }
    case 'start_preparing':
      return {
        title: 'Start Preparing Order',
        subtitle: 'Mark this order as currently being packed and prepared.',
        warning:
          'Stock batches remain reserved; warehouse stock is deducted only on delivery dispatch or pickup completion.',
        confirmLabel: 'Start Preparing',
        successMessage: 'Order moved to Preparing.',
      }
    case 'ready_for_pickup':
      return {
        title: 'Mark Ready for Pickup',
        subtitle:
          'Indicate that this wholesale order is packed and ready at the GFH Corp store.',
        warning:
          'Once ready, collect full cash payment at pickup to complete the order and record the online sale.',
        confirmLabel: 'Mark Ready for Pickup',
        successMessage: 'Order marked Ready for Pickup.',
      }
    case 'quote_delivery':
      return {
        title: 'Send Delivery Quotation',
        subtitle: 'Send delivery quotation to customer.',
        warning: '',
        confirmLabel: 'Send Quotation',
        successMessage: 'Delivery quotation sent.',
      }
  }
}

function getFulfillmentSuccessText(action: FulfillmentActionName): string {
  switch (action) {
    case 'dispatch_delivery':
      return 'Order dispatched. Inventory moved into in-transit tracking.'
    case 'complete_pickup':
      return 'Pickup completed, cash payment confirmed, and online sale recorded.'
    case 'complete_delivery':
      return 'Delivery completed, cash payment confirmed, and online sale recorded.'
    case 'record_delivery_failure':
      return 'Failed delivery attempt recorded. Dispatched inventory remains in transit.'
    case 'retry_delivery':
      return 'Delivery retry scheduled. Dispatched inventory remains in transit.'
    case 'return_delivery':
      return 'Intact physical return verified and order cancelled without recording a sale or payment.'
  }
}

function AdminOrderDetails() {
  const { orderId = '' } = useParams<{ orderId: string }>()
  const { admin, refreshOperationsSummary, onAuthErrorRecheck } =
    useAdminOutletContext()

  const [detail, setDetail] = useState<AdminOrderDetail | null>(null)
  const [workflow, setWorkflow] = useState<OrderWorkflowState | null>(null)
  const [fulfillment, setFulfillment] = useState<OrderFulfillmentState | null>(
    null
  )
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [workflowWarning, setWorkflowWarning] = useState('')
  const [copiedRef, setCopiedRef] = useState(false)

  const [activeDialog, setActiveDialog] = useState<ActiveAdminDialog>(null)
  const [mutating, setMutating] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [uncertainWorkflowSub, setUncertainWorkflowSub] =
    useState<FrozenWorkflowSubmission | null>(null)
  const [uncertainFulfillmentSub, setUncertainFulfillmentSub] =
    useState<FrozenFulfillmentSubmission | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const activeOrderRef = useRef<string | null>(orderId)
  const detailSeqRef = useRef(0)
  const mutatingRef = useRef(false)
  const dialogOpenRef = useRef(false)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  useEffect(() => {
    activeOrderRef.current = orderId
    void Promise.resolve().then(() => {
      setActiveDialog(null)
      setUncertainWorkflowSub(null)
      setUncertainFulfillmentSub(null)
      setActionError('')
      setActionSuccess('')
    })
  }, [orderId])

  useEffect(() => {
    mutatingRef.current = mutating
  }, [mutating])

  useEffect(() => {
    dialogOpenRef.current = activeDialog !== null
  }, [activeDialog])

  const loadAllOrderState = useCallback(
    async (options?: { silent?: boolean }) => {
      const requestAdminId = admin.id
      const targetOrderId = orderId
      const reqSeq = ++detailSeqRef.current

      if (!options?.silent) {
        setLoading(true)
        setError('')
        setWorkflowWarning('')
      }

      try {
        const [detailRes, workflowRes, fulfillmentRes] =
          await Promise.allSettled([
            fetchAdminOrderDetail(targetOrderId),
            fetchOrderWorkflow(targetOrderId),
            fetchOrderFulfillment(targetOrderId),
          ])

        if (
          !isSafeWorkflowContext(
            activeAdminRef.current,
            requestAdminId,
            activeOrderRef.current,
            targetOrderId,
            detailSeqRef.current,
            reqSeq
          )
        ) {
          return
        }

        if (detailRes.status === 'rejected') {
          const reason = detailRes.reason
          setDetail(null)
          setWorkflow(null)
          setFulfillment(null)
          setLoading(false)
          if (
            reason instanceof AdminServiceError &&
            reason.classified.requiresAuthRecheck
          ) {
            void onAuthErrorRecheck(
              getAdminAuthErrorReason(reason.classified.code)
            )
          }
          setError(
            reason instanceof Error
              ? reason.message
              : 'Unable to load order details right now.'
          )
          return
        }

        setDetail(detailRes.value)
        setError('')

        const warnings: string[] = []
        if (workflowRes.status === 'fulfilled') {
          setWorkflow(workflowRes.value)
        } else {
          setWorkflow(null)
          const wfReason = workflowRes.reason
          if (
            wfReason instanceof OrderWorkflowServiceError &&
            wfReason.classified.requiresAuthRecheck
          ) {
            void onAuthErrorRecheck(
              getAdminAuthErrorReason(wfReason.classified.code)
            )
          }
          warnings.push(
            wfReason instanceof Error
              ? wfReason.message
              : 'Unable to load workflow state.'
          )
        }

        if (fulfillmentRes.status === 'fulfilled') {
          setFulfillment(fulfillmentRes.value)
        } else {
          setFulfillment(null)
          const fulReason = fulfillmentRes.reason
          if (
            fulReason instanceof OrderFulfillmentServiceError &&
            fulReason.classified.requiresAuthRecheck
          ) {
            void onAuthErrorRecheck(
              getAdminAuthErrorReason(fulReason.classified.code)
            )
          }
          warnings.push(
            fulReason instanceof Error
              ? fulReason.message
              : 'Unable to load fulfillment state.'
          )
        }

        setWorkflowWarning(warnings.join(' '))
        setLoading(false)
      } catch (err) {
        if (
          !isSafeWorkflowContext(
            activeAdminRef.current,
            requestAdminId,
            activeOrderRef.current,
            targetOrderId,
            detailSeqRef.current,
            reqSeq
          )
        ) {
          return
        }
        setDetail(null)
        setWorkflow(null)
        setFulfillment(null)
        setLoading(false)
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load order details right now.'
        )
      }
    },
    [admin.id, onAuthErrorRecheck, orderId]
  )

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadAllOrderState()
      }
    })

    const handleFocus = () => {
      if (!mutatingRef.current && !dialogOpenRef.current) {
        void loadAllOrderState({ silent: true })
      }
    }
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        !mutatingRef.current &&
        !dialogOpenRef.current
      ) {
        void loadAllOrderState({ silent: true })
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [loadAllOrderState])

  async function executeWorkflowSubmission(
    submission: FrozenWorkflowSubmission,
    successFallback: string
  ) {
    if (mutatingRef.current) return
    const requestAdminId = admin.id
    const targetOrderId = orderId
    const seqAtStart = detailSeqRef.current

    setMutating(true)
    mutatingRef.current = true
    setActionError('')
    setActionSuccess('')

    try {
      const response = await advanceOrderWorkflow(submission.payload)

      if (
        activeAdminRef.current !== requestAdminId ||
        activeOrderRef.current !== targetOrderId
      ) {
        return
      }

      setMutating(false)
      mutatingRef.current = false
      setUncertainWorkflowSub(null)
      setUncertainFulfillmentSub(null)
      setActiveDialog(null)
      setWorkflow(response.workflow)
      setActionSuccess(
        response.replayed
          ? `${successFallback} (Confirmed from existing request receipt.)`
          : successFallback
      )

      await Promise.all([
        loadAllOrderState({ silent: true }),
        refreshOperationsSummary(),
      ])
    } catch (err) {
      if (
        activeAdminRef.current !== requestAdminId ||
        activeOrderRef.current !== targetOrderId ||
        detailSeqRef.current !== seqAtStart
      ) {
        return
      }

      setMutating(false)
      mutatingRef.current = false

      if (err instanceof OrderWorkflowServiceError) {
        const classified = err.classified
        if (classified.requiresAuthRecheck) {
          setUncertainWorkflowSub(null)
          setActionError(classified.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(classified.code))
          return
        }

        if (classified.isUncertain) {
          setUncertainWorkflowSub(submission)
          setActionError(classified.userMessage)
          return
        }

        setUncertainWorkflowSub(null)
        if (
          classified.code === 'GFH_WORKFLOW_CHANGED' ||
          classified.code === 'GFH_QUOTE_CHANGED' ||
          classified.code === 'GFH_WORKFLOW_REQUEST_CONFLICT'
        ) {
          setActiveDialog(null)
        }
        setActionError(classified.userMessage)
        if (classified.shouldRefreshWorkflow) {
          void loadAllOrderState({ silent: true })
        }
        return
      }

      setUncertainWorkflowSub(submission)
      setActionError(
        'We could not confirm whether your request completed. You can refresh order status or retry the exact same request.'
      )
    }
  }

  async function executeFulfillmentSubmission(
    submission: FrozenFulfillmentSubmission
  ) {
    if (mutatingRef.current) return
    const requestAdminId = admin.id
    const targetOrderId = orderId
    const seqAtStart = detailSeqRef.current
    const successText = getFulfillmentSuccessText(submission.action)

    setMutating(true)
    mutatingRef.current = true
    setActionError('')
    setActionSuccess('')

    try {
      const response = await advanceOrderFulfillment(submission.payload)

      if (
        activeAdminRef.current !== requestAdminId ||
        activeOrderRef.current !== targetOrderId
      ) {
        return
      }

      setMutating(false)
      mutatingRef.current = false
      setUncertainWorkflowSub(null)
      setUncertainFulfillmentSub(null)
      setActiveDialog(null)
      setFulfillment(response.fulfillment)
      setActionSuccess(
        response.replayed
          ? `${successText} (Confirmed from existing request receipt.)`
          : successText
      )

      await Promise.all([
        loadAllOrderState({ silent: true }),
        refreshOperationsSummary(),
      ])
    } catch (err) {
      if (
        activeAdminRef.current !== requestAdminId ||
        activeOrderRef.current !== targetOrderId ||
        detailSeqRef.current !== seqAtStart
      ) {
        return
      }

      setMutating(false)
      mutatingRef.current = false

      if (err instanceof OrderFulfillmentServiceError) {
        const classified = err.classified
        if (classified.requiresAuthRecheck) {
          setUncertainFulfillmentSub(null)
          setActionError(classified.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(classified.code))
          return
        }

        if (classified.isUncertain) {
          setUncertainFulfillmentSub(submission)
          setActionError(classified.userMessage)
          return
        }

        setUncertainFulfillmentSub(null)
        if (
          classified.code === 'GFH_WORKFLOW_CHANGED' ||
          classified.code === 'GFH_WORKFLOW_REQUEST_CONFLICT'
        ) {
          setActiveDialog(null)
        }
        setActionError(classified.userMessage)
        if (classified.shouldRefresh) {
          void loadAllOrderState({ silent: true })
        }
        return
      }

      setUncertainFulfillmentSub(submission)
      setActionError(
        'We could not confirm whether your fulfillment action completed. Please refresh order status or retry the exact same request.'
      )
    }
  }

  function handleSendDeliveryQuote(fee: number) {
    if (!workflow || !detail) return
    const isRevision = Boolean(workflow.quote)
    const frozen = createFrozenWorkflowSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: workflow.version,
      action: 'quote_delivery',
      deliveryFee: fee,
    })
    void executeWorkflowSubmission(
      frozen,
      isRevision
        ? 'Revised delivery quotation sent to customer.'
        : 'Delivery quotation sent to customer.'
    )
  }

  function handleConfirmPrimaryAction() {
    if (!workflow || !detail || activeDialog?.kind !== 'confirm') return
    const copy = getConfirmCopy(activeDialog.action)
    const frozen = createFrozenWorkflowSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: workflow.version,
      action: activeDialog.action.action,
    })
    void executeWorkflowSubmission(frozen, copy.successMessage)
  }

  function handleCancelOrderSubmit(reason: string) {
    if (!workflow || !detail) return
    const frozen = createFrozenWorkflowSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: workflow.version,
      action: 'cancel',
      reason,
    })
    void executeWorkflowSubmission(
      frozen,
      'Order cancelled and reserved stock released.'
    )
  }

  function handleConfirmCashPayment(exactCashReceived: number) {
    if (
      !fulfillment ||
      !detail ||
      activeDialog?.kind !== 'cash_payment'
    ) {
      return
    }
    const frozen = createFrozenFulfillmentSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: fulfillment.version,
      action: activeDialog.mode,
      cashReceived: exactCashReceived,
    })
    void executeFulfillmentSubmission(frozen)
  }

  function handleConfirmDispatch() {
    if (!fulfillment || !detail) return
    const frozen = createFrozenFulfillmentSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: fulfillment.version,
      action: 'dispatch_delivery',
    })
    void executeFulfillmentSubmission(frozen)
  }

  function handleRecordFailureSubmit(reason: string) {
    if (!fulfillment || !detail) return
    const frozen = createFrozenFulfillmentSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: fulfillment.version,
      action: 'record_delivery_failure',
      reason,
    })
    void executeFulfillmentSubmission(frozen)
  }

  function handleRetryDeliveryConfirm() {
    if (!fulfillment || !detail) return
    const frozen = createFrozenFulfillmentSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: fulfillment.version,
      action: 'retry_delivery',
    })
    void executeFulfillmentSubmission(frozen)
  }

  function handleReturnDeliverySubmit(reason: string) {
    if (!fulfillment || !detail) return
    const frozen = createFrozenFulfillmentSubmission({
      orderId: detail.order.id,
      ownerId: admin.id,
      expectedVersion: fulfillment.version,
      action: 'return_delivery',
      reason,
      returnVerified: true,
    })
    void executeFulfillmentSubmission(frozen)
  }

  function handleRetryUncertain() {
    if (uncertainFulfillmentSub) {
      void executeFulfillmentSubmission(uncertainFulfillmentSub)
      return
    }
    if (uncertainWorkflowSub) {
      const successText =
        uncertainWorkflowSub.action === 'quote_delivery'
          ? 'Delivery quotation confirmed.'
          : uncertainWorkflowSub.action === 'cancel'
            ? 'Order cancelled and reserved stock released.'
            : 'Order status updated.'
      void executeWorkflowSubmission(uncertainWorkflowSub, successText)
    }
  }

  function closeDialogs() {
    if (mutating) return
    setActiveDialog(null)
    setUncertainWorkflowSub(null)
    setUncertainFulfillmentSub(null)
    setActionError('')
  }

  async function handleCopy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedRef(true)
      window.setTimeout(() => setCopiedRef(false), 1600)
    } catch {
      // Ignore clipboard unavailability.
    }
  }

  const combinedPlan = detail
    ? getAdminCombinedActionPlan(detail.order.id, workflow, fulfillment)
    : null

  const effectiveStatus =
    fulfillment?.status ?? workflow?.status ?? detail?.order.status ?? ''
  const effectiveSubtotal =
    fulfillment?.subtotal ?? workflow?.subtotal ?? detail?.order.subtotal ?? 0
  const effectiveDeliveryFee = fulfillment
    ? fulfillment.delivery_fee
    : workflow
      ? workflow.delivery_fee
      : detail?.order.delivery_fee ?? null
  const effectiveTotal = fulfillment
    ? fulfillment.total
    : workflow
      ? workflow.total
      : detail?.order.total ?? null
  const deliveryAddressText = detail
    ? formatDeliveryAddressSnapshot(
        detail.order.delivery_address_snapshot,
        detail.order.delivery_address
      )
    : ''

  const statusDisplay = deriveOrderDisplayStatus(effectiveStatus, fulfillment)
  const paymentDisplay = derivePaymentSummaryDisplay(
    fulfillment,
    effectiveStatus
  )

  const displayPayments =
    fulfillment && fulfillment.payments.length > 0
      ? fulfillment.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          method: p.payment_method,
          status: p.payment_status,
          reference: p.reference_number,
          date: p.confirmed_at ?? p.created_at,
        }))
      : (detail?.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          method: p.payment_method,
          status: p.status,
          reference: p.reference_number,
          date: p.paid_at ?? p.created_at,
        })) ?? [])

  const displaySale = fulfillment?.sale
    ? {
        reference: fulfillment.sale.sale_number,
        channel: fulfillment.sale.sales_channel,
        total: fulfillment.sale.total,
        createdAt: fulfillment.sale.created_at,
      }
    : detail?.sale
      ? {
          reference: detail.sale.sale_number || detail.sale.id,
          channel: detail.sale.channel || 'online',
          total: detail.sale.total_amount,
          createdAt: detail.sale.created_at,
        }
      : null

  return (
    <div className="admin-container">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <Link to="/admin/orders" className="admin-btn">
          ← Back to Order Management
        </Link>
        <button
          type="button"
          className="admin-btn admin-btn-primary"
          disabled={loading || mutating}
          onClick={() => void loadAllOrderState()}
        >
          <RefreshIcon />
          <span>{loading ? 'Refreshing...' : 'Refresh details'}</span>
        </button>
      </div>

      {loading ? (
        <div className="admin-card">
          <div className="admin-state-box" role="status">
            <strong>Loading order details...</strong>
            <span>
              Retrieving order snapshots, workflow state, fulfillment state,
              wholesale items, payments, and batch allocations.
            </span>
          </div>
        </div>
      ) : error ? (
        <div className="admin-error-box" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="admin-btn"
            onClick={() => void loadAllOrderState()}
          >
            Retry
          </button>
        </div>
      ) : detail ? (
        <>
          {/* Order Header & Phase 6.2 + Phase 6.3 Workflow Controls */}
          <section className="admin-card">
            <div className="admin-card-header">
              <div>
                <div className="admin-ref-cell" style={{ marginBottom: 6 }}>
                  <h1
                    className="admin-card-title admin-mono"
                    style={{ fontSize: 22 }}
                  >
                    {detail.order.order_number}
                  </h1>
                  <button
                    type="button"
                    className="admin-copy-btn"
                    title="Copy complete order reference"
                    aria-label="Copy complete order reference"
                    onClick={() => void handleCopy(detail.order.order_number)}
                  >
                    <CopyIcon />
                  </button>
                  {copiedRef && (
                    <span
                      style={{
                        fontSize: 12,
                        color: 'var(--admin-success)',
                        fontWeight: 600,
                      }}
                    >
                      Copied
                    </span>
                  )}
                </div>
                <p className="admin-card-subtitle">
                  Created {formatManilaDateTime(detail.order.created_at)} (PHT) ·
                  Last updated{' '}
                  {formatManilaDateTime(
                    fulfillment?.updated_at ??
                      workflow?.updated_at ??
                      detail.order.updated_at
                  )}{' '}
                  (PHT)
                  {fulfillment !== null && ` · Version v${fulfillment.version}`}
                </p>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                {fulfillment?.delivery_state === 'attempt_failed' ? (
                  <span className="admin-badge danger">
                    {statusDisplay.label}
                  </span>
                ) : (
                  <OrderStatusBadge status={effectiveStatus} />
                )}
                <span
                  className={`admin-badge ${
                    paymentDisplay.tone === 'success'
                      ? 'success'
                      : paymentDisplay.tone === 'warning'
                        ? 'warning'
                        : 'neutral'
                  }`}
                >
                  {paymentDisplay.label}
                </span>
                <span className="admin-badge neutral">
                  {formatFulfillmentLabel(detail.order.fulfillment_method)}
                </span>
              </div>
            </div>

            {actionSuccess && (
              <div
                className="wf-banner success"
                role="status"
                style={{ marginBottom: 14 }}
              >
                <strong>{actionSuccess}</strong>
              </div>
            )}

            {actionError && !activeDialog && (
              <div
                className="admin-error-box"
                role="alert"
                style={{ marginBottom: 14 }}
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => void loadAllOrderState()}
                >
                  Refresh order state
                </button>
              </div>
            )}

            {workflowWarning && (
              <div
                className="admin-error-box"
                role="alert"
                style={{ marginBottom: 14 }}
              >
                <span>{workflowWarning}</span>
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => void loadAllOrderState()}
                >
                  Retry state check
                </button>
              </div>
            )}

            {combinedPlan?.versionMismatch && (
              <div
                className="admin-error-box"
                role="alert"
                style={{ marginBottom: 14 }}
              >
                <span>
                  Concurrent order update detected (workflow v{workflow?.version}{' '}
                  vs. fulfillment v{fulfillment?.version}). Refresh to
                  reconcile state before performing any action.
                </span>
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => void loadAllOrderState()}
                >
                  Reconcile &amp; Refresh
                </button>
              </div>
            )}

            {workflow && (
              <div style={{ marginBottom: 12 }}>
                <WorkflowStatusBanner
                  workflow={workflow}
                  orderNumber={detail.order.order_number}
                  audience="admin"
                />
              </div>
            )}

            {fulfillment && (
              <div style={{ marginBottom: 14 }}>
                <FulfillmentStatusBanner
                  fulfillment={fulfillment}
                  audience="admin"
                />
              </div>
            )}

            {fulfillment && (
              <div style={{ marginBottom: 16 }}>
                <TransactionSummaryCard
                  orderNumber={detail.order.order_number}
                  fulfillment={fulfillment}
                  audience="admin"
                />
              </div>
            )}

            {/* Contextual Phase 6.2 + Phase 6.3 Action Bar */}
            {combinedPlan &&
              (combinedPlan.phase62Primary.length > 0 ||
                combinedPlan.phase63Actions.length > 0 ||
                combinedPlan.canCancel) && (
                <div
                  className="admin-workflow-grid"
                  aria-label="Administrator order actions"
                >
                  {combinedPlan.phase63Actions.map((act) => (
                    <button
                      key={act.action}
                      type="button"
                      className={`admin-btn ${
                        act.tone === 'primary' ? 'admin-btn-primary' : ''
                      }`}
                      style={
                        act.tone === 'danger'
                          ? {
                              borderColor: 'var(--admin-danger-border)',
                              color: 'var(--admin-danger)',
                            }
                          : undefined
                      }
                      disabled={mutating}
                      onClick={() => {
                        setActionError('')
                        setActionSuccess('')
                        setUncertainWorkflowSub(null)
                        setUncertainFulfillmentSub(null)
                        if (
                          act.action === 'complete_pickup' ||
                          act.action === 'complete_delivery'
                        ) {
                          setActiveDialog({
                            kind: 'cash_payment',
                            mode: act.action,
                          })
                        } else if (act.action === 'dispatch_delivery') {
                          setActiveDialog({ kind: 'dispatch' })
                        } else if (act.action === 'record_delivery_failure') {
                          setActiveDialog({ kind: 'delivery_failure' })
                        } else if (act.action === 'retry_delivery') {
                          setActiveDialog({ kind: 'retry_delivery' })
                        } else if (act.action === 'return_delivery') {
                          setActiveDialog({ kind: 'return_delivery' })
                        }
                      }}
                    >
                      {act.label}
                    </button>
                  ))}

                  {combinedPlan.phase62Primary.map((act) => (
                    <button
                      key={act.action}
                      type="button"
                      className="admin-btn admin-btn-primary"
                      disabled={mutating}
                      onClick={() => {
                        setActionError('')
                        setActionSuccess('')
                        setUncertainWorkflowSub(null)
                        setUncertainFulfillmentSub(null)
                        if (act.kind === 'quote') {
                          setActiveDialog({ kind: 'quote' })
                        } else {
                          setActiveDialog({ kind: 'confirm', action: act })
                        }
                      }}
                    >
                      {act.label}
                    </button>
                  ))}

                  {combinedPlan.canCancel && (
                    <button
                      type="button"
                      className="admin-btn"
                      style={{
                        borderColor: 'var(--admin-danger-border)',
                        color: 'var(--admin-danger)',
                      }}
                      disabled={mutating}
                      onClick={() => {
                        setActionError('')
                        setActionSuccess('')
                        setUncertainWorkflowSub(null)
                        setUncertainFulfillmentSub(null)
                        setActiveDialog({ kind: 'cancel' })
                      }}
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              )}
          </section>

          {/* Customer & Fulfillment Snapshots */}
          <div className="admin-detail-grid">
            <section className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Customer Information</h2>
                  <p className="admin-card-subtitle">
                    Historical customer snapshot captured with this order.
                  </p>
                </div>
              </div>

              <dl className="admin-kv-list">
                <dt>Customer name</dt>
                <dd>{detail.order.customer_name}</dd>
                <dt>Email</dt>
                <dd>{detail.order.email || '—'}</dd>
                <dt>Phone</dt>
                <dd>{detail.order.phone || '—'}</dd>
                <dt>Customer ID</dt>
                <dd className="admin-mono">
                  {detail.order.customer_id ?? '—'}
                </dd>
              </dl>
            </section>

            <section className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">
                    {detail.order.fulfillment_method === 'pickup'
                      ? 'Pickup & Payment Summary'
                      : 'Delivery Snapshot & Payment'}
                  </h2>
                  <p className="admin-card-subtitle">
                    Preserved fulfillment instructions at the time of checkout.
                  </p>
                </div>
              </div>

              <dl className="admin-kv-list">
                <dt>Fulfillment</dt>
                <dd>
                  {formatFulfillmentLabel(detail.order.fulfillment_method)}
                </dd>
                <dt>Payment method</dt>
                <dd>
                  {formatAdminPaymentMethod(detail.order.payment_method)}
                </dd>
                {detail.order.fulfillment_method === 'delivery' && (
                  <>
                    <dt>Recipient</dt>
                    <dd>
                      {detail.order.delivery_address_snapshot
                        ? `${detail.order.delivery_address_snapshot.recipient_name} · ${detail.order.delivery_address_snapshot.phone}`
                        : detail.order.customer_name}
                    </dd>
                    <dt>Delivery address</dt>
                    <dd>{deliveryAddressText}</dd>
                  </>
                )}
                <dt>Order notes</dt>
                <dd>{detail.order.notes || 'None'}</dd>
              </dl>
            </section>
          </div>

          {/* Purchased Wholesale Items & Totals */}
          <section className="admin-card">
            <div className="admin-card-header">
              <div>
                <h2 className="admin-card-title">
                  Purchased Wholesale Products
                </h2>
                <p className="admin-card-subtitle">
                  Pack, Box, and Case wholesale quantities and historical unit
                  pricing.
                </p>
              </div>
            </div>

            {detail.items.length === 0 ? (
              <div className="admin-state-box">
                <span>No line items returned for this order.</span>
              </div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Product &amp; Brand</th>
                      <th>Variant &amp; Size</th>
                      <th>Wholesale Unit</th>
                      <th>Qty</th>
                      <th>Total Pieces</th>
                      <th>Unit Price</th>
                      <th>Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.product_name}</strong>
                          {item.brand_name && (
                            <div
                              style={{
                                fontSize: 12,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              {item.brand_name}
                            </div>
                          )}
                        </td>
                        <td>
                          {[item.variant_name, item.size_label]
                            .filter(Boolean)
                            .join(' · ') || 'Standard'}
                        </td>
                        <td>
                          {item.unit_name} ({item.pieces_per_unit} pcs/unit)
                        </td>
                        <td>{item.quantity}</td>
                        <td>{item.total_pieces.toLocaleString('en-PH')} pcs</td>
                        <td>{formatPhpCurrency(item.unit_price)}</td>
                        <td>
                          <strong>{formatPhpCurrency(item.line_total)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div
              style={{
                marginTop: 18,
                marginLeft: 'auto',
                maxWidth: 360,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: 13.5,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--admin-text-secondary)' }}>
                  Subtotal
                </span>
                <strong>{formatPhpCurrency(effectiveSubtotal)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--admin-text-secondary)' }}>
                  Delivery fee
                </span>
                <strong>
                  {formatOrderTotalForStatus(
                    effectiveDeliveryFee,
                    effectiveStatus
                  )}
                </strong>
              </div>
              {workflow?.quote && workflow.quote.state !== 'accepted' && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    color: 'var(--admin-text-secondary)',
                    fontSize: 12.5,
                  }}
                >
                  <span>Proposed quoted total (pending acceptance)</span>
                  <strong>
                    {formatPhpCurrency(workflow.quote.quoted_total)}
                  </strong>
                </div>
              )}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  paddingTop: 10,
                  borderTop: '1px solid var(--admin-border)',
                  fontSize: 16,
                }}
              >
                <strong>
                  {effectiveStatus.trim().toLowerCase() === 'cancelled' &&
                  effectiveTotal !== null
                    ? 'Cancelled accepted total'
                    : 'Final total'}
                </strong>
                <strong style={{ color: 'var(--admin-primary)' }}>
                  {formatOrderTotalForStatus(effectiveTotal, effectiveStatus)}
                </strong>
              </div>
            </div>
          </section>

          {/* Batch Allocations & Status History */}
          <div className="admin-detail-grid">
            <section className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Stock Batch Allocations</h2>
                  <p className="admin-card-subtitle">
                    Actual inventory batch reservations, in-transit dispatches,
                    returns, and fulfillments.
                  </p>
                </div>
              </div>

              {detail.allocations.length === 0 ? (
                <div className="admin-state-box">
                  <strong>No stock batch allocations recorded</strong>
                  <span>
                    Batch allocations appear once warehouse stock is reserved
                    for this order.
                  </span>
                </div>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Batch Number</th>
                        <th>Item</th>
                        <th>Expiration</th>
                        <th>Pieces</th>
                        <th>Allocation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.allocations.map((alloc, idx) => {
                        const matchedItem = detail.items.find(
                          (item) => item.id === alloc.order_item_id
                        )
                        return (
                          <tr
                            key={`${alloc.order_item_id}-${alloc.batch_number}-${idx}`}
                          >
                            <td className="admin-mono">{alloc.batch_number}</td>
                            <td>
                              {matchedItem
                                ? `${matchedItem.product_name} (${matchedItem.unit_name})`
                                : alloc.order_item_id}
                            </td>
                            <td>
                              {alloc.expiration_date
                                ? formatManilaDateLabel(alloc.expiration_date)
                                : '—'}
                            </td>
                            <td>
                              {alloc.quantity_pieces.toLocaleString('en-PH')}{' '}
                              pcs
                            </td>
                            <td>
                              <AllocationStatusBadge
                                status={alloc.allocation_status}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Status Timeline</h2>
                  <p className="admin-card-subtitle">
                    Chronological status transitions recorded in the database.
                  </p>
                </div>
              </div>

              {detail.status_history.length === 0 ? (
                <div className="admin-state-box">
                  <span>No status history entries recorded yet.</span>
                </div>
              ) : (
                <ul className="admin-timeline">
                  {detail.status_history.map((entry) => (
                    <li key={entry.id}>
                      <span className="admin-timeline-dot" aria-hidden="true" />
                      <div>
                        <strong>{formatAdminOrderStatus(entry.status)}</strong>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--admin-text-secondary)',
                          }}
                        >
                          {formatManilaDateTime(entry.created_at)} (PHT)
                        </div>
                        {entry.notes && (
                          <div style={{ fontSize: 12.5, marginTop: 3 }}>
                            {entry.notes}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Payments & Linked Sale */}
          <div className="admin-detail-grid">
            <section className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Recorded Payments</h2>
                  <p className="admin-card-subtitle">
                    Actual payment entries returned by the backend (atomic with
                    pickup or delivery completion).
                  </p>
                </div>
              </div>

              {displayPayments.length === 0 ? (
                <div className="admin-state-box">
                  <strong>No recorded payment entries</strong>
                  <span>
                    Confirmed cash payment records are created automatically
                    when pickup or delivery completes.
                  </span>
                </div>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Amount</th>
                        <th>Method</th>
                        <th>Status</th>
                        <th>Reference</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayPayments.map((payment) => (
                        <tr key={payment.id}>
                          <td>
                            <strong>{formatPhpCurrency(payment.amount)}</strong>
                          </td>
                          <td>{formatAdminPaymentMethod(payment.method)}</td>
                          <td>
                            <PaymentStateBadge state={payment.status} />
                          </td>
                          <td className="admin-mono">
                            {payment.reference || '—'}
                          </td>
                          <td>{formatManilaDateTime(payment.date)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="admin-card">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Linked Sale Record</h2>
                  <p className="admin-card-subtitle">
                    Online sale record created automatically upon completed
                    pickup or delivery.
                  </p>
                </div>
              </div>

              {displaySale ? (
                <dl className="admin-kv-list">
                  <dt>Sale reference</dt>
                  <dd className="admin-mono">{displaySale.reference}</dd>
                  <dt>Sales channel</dt>
                  <dd>
                    {displaySale.channel === 'online'
                      ? 'Online'
                      : displaySale.channel}
                  </dd>
                  <dt>Sale total</dt>
                  <dd>
                    {formatNullablePhpCurrency(
                      displaySale.total,
                      'To be confirmed'
                    )}
                  </dd>
                  <dt>Recorded at</dt>
                  <dd>{formatManilaDateTime(displaySale.createdAt)} (PHT)</dd>
                </dl>
              ) : (
                <div className="admin-state-box">
                  <strong>No sale record linked yet</strong>
                  <span>
                    An online sale record is generated automatically once the
                    order completes.
                  </span>
                </div>
              )}
            </section>
          </div>

          {/* Phase 6.2 & Phase 6.3 Dialogs */}
          <DeliveryQuoteModal
            key={`${detail.order.id}:${workflow?.version ?? 0}:${workflow?.quote?.id ?? 'new'}:${activeDialog?.kind === 'quote' ? 'open' : 'closed'}`}
            open={activeDialog?.kind === 'quote'}
            isRevision={Boolean(workflow?.quote)}
            orderNumber={detail.order.order_number}
            customerName={detail.order.customer_name}
            deliveryAddressText={deliveryAddressText}
            subtotal={effectiveSubtotal}
            initialFee={workflow?.quote?.fee ?? null}
            submitting={mutating}
            uncertainRetryAvailable={
              uncertainWorkflowSub?.action === 'quote_delivery'
            }
            errorMessage={actionError}
            onClearError={() => setActionError('')}
            onSubmitFee={handleSendDeliveryQuote}
            onRetrySameRequest={handleRetryUncertain}
            onRefreshStatus={() => void loadAllOrderState()}
            onClose={closeDialogs}
          />

          {activeDialog?.kind === 'confirm' && (
            <ConfirmWorkflowDialog
              open
              title={getConfirmCopy(activeDialog.action).title}
              subtitle={getConfirmCopy(activeDialog.action).subtitle}
              details={
                [
                  { label: 'Order reference', value: detail.order.order_number },
                  { label: 'Customer', value: detail.order.customer_name },
                  {
                    label: 'Fulfillment',
                    value: formatFulfillmentLabel(
                      detail.order.fulfillment_method
                    ),
                  },
                  {
                    label: 'Subtotal',
                    value: formatPhpCurrency(effectiveSubtotal),
                  },
                  {
                    label: 'Total',
                    value: formatNullablePhpCurrency(
                      effectiveTotal,
                      'To be confirmed'
                    ),
                    highlight: true,
                  },
                ] satisfies ConfirmDialogDetailRow[]
              }
              warningText={getConfirmCopy(activeDialog.action).warning}
              confirmLabel={getConfirmCopy(activeDialog.action).confirmLabel}
              submitting={mutating}
              uncertainRetryAvailable={uncertainWorkflowSub !== null}
              errorMessage={actionError}
              onConfirm={handleConfirmPrimaryAction}
              onRetrySameRequest={handleRetryUncertain}
              onRefreshStatus={() => void loadAllOrderState()}
              onClose={closeDialogs}
            />
          )}

          <CancelOrderDialog
            key={`${detail.order.id}:cancel:${activeDialog?.kind === 'cancel' ? 'open' : 'closed'}`}
            open={activeDialog?.kind === 'cancel'}
            orderNumber={detail.order.order_number}
            audience="admin"
            submitting={mutating}
            uncertainRetryAvailable={uncertainWorkflowSub?.action === 'cancel'}
            errorMessage={actionError}
            onClearError={() => setActionError('')}
            onSubmitReason={handleCancelOrderSubmit}
            onRetrySameRequest={handleRetryUncertain}
            onRefreshStatus={() => void loadAllOrderState()}
            onClose={closeDialogs}
          />

          {activeDialog?.kind === 'cash_payment' && (
            <CashPaymentDialog
              key={`${detail.order.id}:cash:${fulfillment?.version ?? 0}:${activeDialog.mode}`}
              open
              mode={activeDialog.mode}
              orderNumber={detail.order.order_number}
              customerName={detail.order.customer_name}
              fulfillmentMethod={detail.order.fulfillment_method}
              paymentMethod={detail.order.payment_method}
              subtotal={effectiveSubtotal}
              deliveryFee={effectiveDeliveryFee ?? 0}
              totalPayable={effectiveTotal}
              submitting={mutating}
              uncertainRetryAvailable={
                uncertainFulfillmentSub?.action === activeDialog.mode
              }
              errorMessage={actionError}
              onClearError={() => setActionError('')}
              onConfirmPayment={handleConfirmCashPayment}
              onRetrySameRequest={handleRetryUncertain}
              onRefreshStatus={() => void loadAllOrderState()}
              onClose={closeDialogs}
            />
          )}

          <DispatchDeliveryDialog
            key={`${detail.order.id}:dispatch:${fulfillment?.version ?? 0}:${activeDialog?.kind === 'dispatch' ? 'open' : 'closed'}`}
            open={activeDialog?.kind === 'dispatch'}
            orderNumber={detail.order.order_number}
            customerName={detail.order.customer_name}
            deliveryAddressText={deliveryAddressText}
            codTotal={effectiveTotal}
            items={detail.items}
            allocations={detail.allocations}
            submitting={mutating}
            uncertainRetryAvailable={
              uncertainFulfillmentSub?.action === 'dispatch_delivery'
            }
            errorMessage={actionError}
            onConfirmDispatch={handleConfirmDispatch}
            onRetrySameRequest={handleRetryUncertain}
            onRefreshStatus={() => void loadAllOrderState()}
            onClose={closeDialogs}
          />

          <RecordDeliveryFailureDialog
            key={`${detail.order.id}:fail:${fulfillment?.version ?? 0}:${activeDialog?.kind === 'delivery_failure' ? 'open' : 'closed'}`}
            open={activeDialog?.kind === 'delivery_failure'}
            orderNumber={detail.order.order_number}
            submitting={mutating}
            uncertainRetryAvailable={
              uncertainFulfillmentSub?.action === 'record_delivery_failure'
            }
            errorMessage={actionError}
            onClearError={() => setActionError('')}
            onSubmitReason={handleRecordFailureSubmit}
            onRetrySameRequest={handleRetryUncertain}
            onRefreshStatus={() => void loadAllOrderState()}
            onClose={closeDialogs}
          />

          {activeDialog?.kind === 'retry_delivery' && (
            <ConfirmWorkflowDialog
              open
              title="Retry Delivery Attempt"
              subtitle={`Schedule another delivery attempt for order ${detail.order.order_number}.`}
              details={[
                { label: 'Order reference', value: detail.order.order_number },
                { label: 'Customer', value: detail.order.customer_name },
                { label: 'Delivery address', value: deliveryAddressText },
                {
                  label: 'In-transit pieces',
                  value: `${fulfillment?.in_transit_pieces ?? 0} pcs`,
                },
                {
                  label: 'Cash on Delivery total',
                  value: formatNullablePhpCurrency(effectiveTotal, 'Unavailable'),
                  highlight: true,
                },
              ]}
              warningText="Retrying delivery resumes active out-for-delivery status using goods already in transit. No second stock deduction or payment is recorded."
              confirmLabel="Confirm Retry Delivery"
              submitting={mutating}
              uncertainRetryAvailable={
                uncertainFulfillmentSub?.action === 'retry_delivery'
              }
              errorMessage={actionError}
              onConfirm={handleRetryDeliveryConfirm}
              onRetrySameRequest={handleRetryUncertain}
              onRefreshStatus={() => void loadAllOrderState()}
              onClose={closeDialogs}
            />
          )}

          <ReturnDeliveryDialog
            key={`${detail.order.id}:return:${fulfillment?.version ?? 0}:${activeDialog?.kind === 'return_delivery' ? 'open' : 'closed'}`}
            open={activeDialog?.kind === 'return_delivery'}
            orderNumber={detail.order.order_number}
            items={detail.items}
            allocations={detail.allocations}
            hasExpiredTransitStock={Boolean(fulfillment?.transit_expired)}
            submitting={mutating}
            uncertainRetryAvailable={
              uncertainFulfillmentSub?.action === 'return_delivery'
            }
            errorMessage={actionError}
            onClearError={() => setActionError('')}
            onConfirmReturn={handleReturnDeliverySubmit}
            onRetrySameRequest={handleRetryUncertain}
            onRefreshStatus={() => void loadAllOrderState()}
            onClose={closeDialogs}
          />
        </>
      ) : null}
    </div>
  )
}

export default AdminOrderDetails
