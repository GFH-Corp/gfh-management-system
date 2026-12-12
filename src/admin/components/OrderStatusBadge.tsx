import {
  formatAdminOrderStatus,
  formatAdminPaymentState,
  formatAllocationStatus,
} from '../../utils/adminModel.ts'

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

function orderStatusTone(status: string): Tone {
  switch (status.trim().toLowerCase()) {
    case 'pending_confirmation':
      return 'warning'
    case 'confirmed':
    case 'preparing':
    case 'ready_for_pickup':
    case 'out_for_delivery':
      return 'info'
    case 'completed':
    case 'delivered':
      return 'success'
    case 'cancelled':
      return 'danger'
    default:
      return 'neutral'
  }
}

function paymentStateTone(state: string): Tone {
  switch (state.trim().toLowerCase()) {
    case 'paid':
      return 'success'
    case 'partial':
    case 'review_required':
      return 'warning'
    case 'refunded':
      return 'info'
    case 'unpaid':
    default:
      return 'neutral'
  }
}

export function OrderStatusBadge({ status }: { status: string }) {
  return (
    <span className={`admin-badge ${orderStatusTone(status)}`}>
      {formatAdminOrderStatus(status)}
    </span>
  )
}

export function PaymentStateBadge({ state }: { state: string }) {
  return (
    <span className={`admin-badge ${paymentStateTone(state)}`}>
      {formatAdminPaymentState(state)}
    </span>
  )
}

export function StockAlertBadge({ alert }: { alert: string }) {
  const normalized = alert.trim().toLowerCase()
  const isOut = normalized === 'out_of_stock'
  return (
    <span className={`admin-badge ${isOut ? 'danger' : 'warning'}`}>
      {isOut ? 'Out of stock' : 'Low stock'}
    </span>
  )
}

export function AllocationStatusBadge({ status }: { status: string }) {
  const normalized = status.trim().toLowerCase()
  const tone: Tone =
    normalized === 'fulfilled'
      ? 'success'
      : normalized === 'dispatched'
        ? 'info'
        : normalized === 'returned'
          ? 'warning'
          : normalized === 'released'
            ? 'neutral'
            : 'neutral'
  return (
    <span className={`admin-badge ${tone}`}>
      {formatAllocationStatus(normalized)}
    </span>
  )
}
