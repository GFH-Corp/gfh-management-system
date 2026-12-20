import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import {
  advanceAdminPurchase,
  fetchAdminPurchaseDetail,
} from '../services/adminPurchasingService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  createFrozenAdvancePurchaseSubmission,
  formatPurchaseActor,
  formatPurchaseStatus,
  hasAllowedPurchaseAction,
  validatePurchaseAdvanceAction,
  type AdminPurchaseDetailResponse,
  type FrozenAdvancePurchaseSubmission,
  type PurchaseAdvanceAction,
} from '../utils/adminPurchasingModel.ts'
import { formatManilaDateLabel, formatManilaDateTime } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { ReceivePurchaseDialog } from './components/purchasing/ReceivePurchaseDialog.tsx'
import { AdminConfirmDialog } from './components/shared/AdminConfirmDialog.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'

function AdminPurchaseDetails() {
  const { purchaseOrderId } = useParams()
  const { admin, refreshOperationsSummary, onAuthErrorRecheck } =
    useAdminOutletContext()

  const [detail, setDetail] = useState<AdminPurchaseDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [bannerSuccess, setBannerSuccess] = useState('')

  const [searchParams, setSearchParams] = useSearchParams()
  const receiveOpen = searchParams.get('receive') === '1'
  function setReceiveOpen(open: boolean) {
    const next = new URLSearchParams(searchParams)
    if (open) next.set('receive', '1')
    else next.delete('receive')
    setSearchParams(next, { replace: true })
  }
  const [advanceModalAction, setAdvanceModalAction] =
    useState<PurchaseAdvanceAction | null>(null)
  const [advanceReason, setAdvanceReason] = useState('')
  const [orderedConfirmed, setOrderedConfirmed] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [modalError, setModalError] = useState('')
  const [uncertainAdvance, setUncertainAdvance] =
    useState<FrozenAdvancePurchaseSubmission | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const seqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadDetail = useCallback(async () => {
    if (!purchaseOrderId) return
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const res = await fetchAdminPurchaseDetail(purchaseOrderId)
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setDetail(res)
      setLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setLoading(false)
      if (
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load purchase order details.'
      )
    }
  }, [admin.id, onAuthErrorRecheck, purchaseOrderId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadDetail()
    })
    return () => {
      active = false
    }
  }, [loadDetail])

  function openAdvanceDialog(action: PurchaseAdvanceAction) {
    setAdvanceModalAction(action)
    setAdvanceReason('')
    setOrderedConfirmed(false)
    setModalError('')
    setUncertainAdvance(null)
  }

  async function executeAdvance(
    submission: FrozenAdvancePurchaseSubmission,
    successMsg: string
  ) {
    if (mutating) return
    const reqAdmin = admin.id
    setMutating(true)
    setModalError('')
    setBannerSuccess('')

    try {
      const res = await advanceAdminPurchase(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setMutating(false)
      setUncertainAdvance(null)
      setAdvanceModalAction(null)
      setDetail(res.purchase)
      setBannerSuccess(
        res.replayed
          ? `${successMsg} (Confirmed from existing request receipt.)`
          : successMsg
      )
      await Promise.all([loadDetail(), refreshOperationsSummary()])
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setMutating(false)

      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainAdvance(null)
          setModalError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainAdvance(submission)
          setModalError(c.userMessage)
          return
        }
        setUncertainAdvance(null)
        setModalError(c.userMessage)
        if (c.shouldRefresh) {
          await loadDetail()
        }
        return
      }

      setUncertainAdvance(submission)
      setModalError(
        'Could not confirm purchase status change. Refresh order details before retrying.'
      )
    }
  }

  function handleConfirmAdvance() {
    if (!detail || !advanceModalAction) return
    if (advanceModalAction === 'mark_ordered' && !orderedConfirmed) {
      setModalError(
        'Confirm that you communicated this purchase order to the supplier before marking it ordered.'
      )
      return
    }

    const validatedReason = validatePurchaseAdvanceAction(
      advanceModalAction,
      advanceReason
    )
    if (!validatedReason.ok) {
      setModalError(validatedReason.message)
      return
    }

    const frozen = createFrozenAdvancePurchaseSubmission({
      ownerId: admin.id,
      purchaseId: detail.order.id,
      expectedVersion: detail.order.row_version,
      action: advanceModalAction,
      reason: validatedReason.data,
    })

    const successText =
      advanceModalAction === 'mark_ordered'
        ? 'Purchase order marked as Ordered.'
        : advanceModalAction === 'cancel'
          ? 'Purchase order cancelled.'
          : 'Remaining unreceived balance closed; received goods & costs preserved.'

    void executeAdvance(frozen, successText)
  }

  if (loading && !detail) {
    return (
      <div className="admin-panel">
        <p style={{ margin: 0, color: 'var(--admin-text-secondary)' }}>
          Loading purchase order details...
        </p>
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="admin-panel" role="alert">
        <h2>Unable to load purchase order</h2>
        <p style={{ color: 'var(--admin-text-secondary)' }}>
          {error || 'Purchase order not found.'}
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => void loadDetail()}
          >
            Retry
          </button>
          <Link to="/admin/purchasing" className="admin-btn admin-btn-secondary">
            Back to Purchasing
          </Link>
        </div>
      </div>
    )
  }

  const { order, supplier, totals } = detail
  const isOverdue =
    (order.status === 'ordered' || order.status === 'partially_received') &&
    Boolean(order.expected_delivery_date && order.expected_delivery_date < detail.today)
  const statusBadge = formatPurchaseStatus(order.status, isOverdue)
  const isTerminalClosed =
    order.status === 'cancelled' || order.status === 'closed_partial'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Action Header (hidden when printing) */}
      <div className="admin-page-header adm65-no-print">
        <div>
          <h1 className="admin-page-title">
            PO <span className="admin-mono">{order.purchase_order_number}</span>
          </h1>
          <p className="admin-page-subtitle">
            Manila Today: {detail.today} ·{' '}
            {order.supplier_reference
              ? `Supplier Ref: ${order.supplier_reference}`
              : 'No supplier ref'}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <AdminStatusPill label={statusBadge.label} tone={statusBadge.tone} />
          <Link to="/admin/purchasing" className="admin-btn admin-btn-secondary">
            ← Back to Purchasing
          </Link>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => void loadDetail()}
          >
            Refresh
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => window.print()}
          >
            Print Summary
          </button>

          {hasAllowedPurchaseAction(detail, 'save_draft') && (
            <Link
              to={`/admin/purchasing/${order.id}/edit`}
              className="admin-btn admin-btn-secondary"
            >
              Edit Draft
            </Link>
          )}
          {hasAllowedPurchaseAction(detail, 'mark_ordered') && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => openAdvanceDialog('mark_ordered')}
            >
              Mark as Ordered
            </button>
          )}
          {hasAllowedPurchaseAction(detail, 'receive') && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => setReceiveOpen(true)}
            >
              Receive Products
            </button>
          )}
          {hasAllowedPurchaseAction(detail, 'close_remaining') && (
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => openAdvanceDialog('close_remaining')}
            >
              Close Remaining Balance
            </button>
          )}
          {hasAllowedPurchaseAction(detail, 'cancel') && (
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              style={{ color: 'var(--admin-danger)' }}
              onClick={() => openAdvanceDialog('cancel')}
            >
              Cancel Purchase Order
            </button>
          )}
        </div>
      </div>

      {bannerSuccess && (
        <div className="adm64-banner-info adm65-no-print" role="status">
          {bannerSuccess}
        </div>
      )}

      {!detail.supplier_current_active && (
        <div className="adm64-banner-warning" role="status">
          <strong>Archived Supplier Notice:</strong> "{supplier.name}" is currently archived. Historical snapshot details remain preserved, and any previously ordered open deliveries can still be received.
        </div>
      )}

      {order.closure_reason && (
        <div className="adm64-banner-warning" role="status">
          <strong>
            {order.status === 'cancelled'
              ? 'Cancellation Reason'
              : 'Partial Closure Reason'}
            :
          </strong>{' '}
          {order.closure_reason}
          {order.closed_at ? ` (${formatManilaDateTime(order.closed_at)})` : ''}
        </div>
      )}

      {/* Printable Summary Banner */}
      <div className="adm64-banner-info">
        <strong>Purchase Order &amp; Goods Received Summary:</strong>{' '}
        <span className="admin-mono">{order.purchase_order_number}</span> · Status:{' '}
        <strong>{statusBadge.label}</strong> ·{' '}
        <em>For internal procurement &amp; receiving reference only — not an official tax invoice or proof of supplier payment.</em>
      </div>

      {/* Supplier Snapshot + Financial & Piece Summary */}
      <div className="adm64-stat-grid">
        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Supplier at Purchase</span>
          <strong style={{ fontSize: 16 }}>{supplier.name}</strong>
          <span className="adm64-stat-note">
            {[supplier.contact_person, supplier.email, supplier.phone]
              .filter(Boolean)
              .join(' · ') || 'No contact snapshot'}
          </span>
          {supplier.address && (
            <span className="adm64-stat-note">{supplier.address}</span>
          )}
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Total Purchase Amount</span>
          <span className="adm64-stat-value">
            {formatPhpCurrency(totals.ordered_cost)}
          </span>
          <span className="adm64-stat-note">
            {totals.ordered_pieces.toLocaleString('en-US')} total pcs across{' '}
            {totals.line_count} line{totals.line_count === 1 ? '' : 's'}
          </span>
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">Received Goods Cost</span>
          <span className="adm64-stat-value">
            {formatPhpCurrency(totals.received_cost)}
          </span>
          <span className="adm64-stat-note">
            {totals.received_pieces.toLocaleString('en-US')} pcs received (
            {detail.receipts.length} receipt
            {detail.receipts.length === 1 ? '' : 's'})
          </span>
        </div>

        <div className="adm64-stat-card">
          <span className="adm64-stat-label">
            {isTerminalClosed
              ? 'Closed / Cancelled Balance'
              : 'Awaiting Delivery'}
          </span>
          <span className="adm64-stat-value">
            {isTerminalClosed
              ? formatPhpCurrency(0)
              : formatPhpCurrency(totals.unreceived_cost)}
          </span>
          <span className="adm64-stat-note">
            {isTerminalClosed
              ? `Unreceived closed value: ${formatPhpCurrency(totals.unreceived_cost)} (${totals.unreceived_pieces.toLocaleString('en-US')} pcs not received — ₱0.00 open commitment)`
              : `${totals.unreceived_pieces.toLocaleString('en-US')} remaining pcs awaiting delivery`}
          </span>
        </div>
      </div>

      {/* PO Line Items Table */}
      <section className="admin-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="admin-panel-title">Ordered Wholesale Lines</h2>
        <div className="adm64-table-scroll">
          <table className="adm64-table">
            <thead>
              <tr>
                <th>Product, Variant &amp; SKU</th>
                <th>Unit Cost</th>
                <th>Ordered</th>
                <th>Received</th>
                <th>{isTerminalClosed ? 'Unreceived (Closed)' : 'Remaining'}</th>
                <th>Catalog Status</th>
              </tr>
            </thead>
            <tbody>
              {detail.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div className="adm64-stock-stack">
                      <strong>
                        {item.product_name} — {item.variant_name}
                        {item.size_label ? ` (${item.size_label})` : ''}
                      </strong>
                      <small style={{ color: 'var(--admin-text-secondary)' }}>
                        SKU: <code>{item.sku}</code> · {item.brand_name} ·{' '}
                        <span style={{ textTransform: 'capitalize' }}>
                          {item.unit_name}
                        </span>{' '}
                        ({item.pieces_per_unit} pcs/unit)
                      </small>
                    </div>
                  </td>
                  <td>
                    <strong>{formatPhpCurrency(item.unit_cost)}</strong>
                    {item.supplier_price_source === 'demo' && <small> · Demo price</small>}
                    <div style={{ fontSize: 11.5, color: 'var(--admin-text-muted)' }}>
                      /{item.unit_name}
                    </div>
                  </td>
                  <td>
                    <div className="adm64-stock-stack">
                      <strong>
                        {item.quantity} {item.unit_name} ({item.total_pieces.toLocaleString('en-US')} pcs)
                      </strong>
                      <small>{formatPhpCurrency(item.line_total)}</small>
                    </div>
                  </td>
                  <td>
                    <div className="adm64-stock-stack">
                      <strong>
                        {item.received_quantity} {item.unit_name} ({item.received_pieces.toLocaleString('en-US')} pcs)
                      </strong>
                      <small>{formatPhpCurrency(item.received_cost)}</small>
                    </div>
                  </td>
                  <td>
                    <div className="adm64-stock-stack">
                      <strong>
                        {item.remaining_quantity} {item.unit_name} ({item.remaining_pieces.toLocaleString('en-US')} pcs)
                      </strong>
                      <small>{formatPhpCurrency(item.remaining_cost)}</small>
                    </div>
                  </td>
                  <td>
                    <AdminStatusPill
                      label={item.current_active ? 'Active' : 'Archived'}
                      tone={item.current_active ? 'success' : 'neutral'}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Goods Receipts History */}
      <section className="admin-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="admin-panel-title">
          Goods Receipts History ({detail.receipts.length})
        </h2>
        {detail.receipts.length === 0 ? (
          <p className="admin-panel-subtitle">
            No deliveries recorded. Stock updates when you confirm receipt.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {detail.receipts.map((receipt) => (
              <div
                key={receipt.id}
                style={{
                  border: '1px solid var(--admin-border)',
                  borderRadius: 12,
                  padding: 14,
                  background: 'var(--admin-card-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div>
                    <strong className="admin-mono">{receipt.receipt_number}</strong>
                    <div style={{ fontSize: 12.5, color: 'var(--admin-text-secondary)' }}>
                      Received: {formatManilaDateTime(receipt.received_at)} · Receiver:{' '}
                      {formatPurchaseActor(receipt.received_by_name, receipt.received_by)}
                      {receipt.supplier_delivery_reference
                        ? ` · DR Ref: ${receipt.supplier_delivery_reference}`
                        : ''}
                    </div>
                    {receipt.notes && (
                      <div style={{ fontSize: 12, color: 'var(--admin-text-muted)' }}>
                        Notes: {receipt.notes}
                      </div>
                    )}
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <strong>{formatPhpCurrency(receipt.total_cost)}</strong>
                    <div style={{ fontSize: 12, color: 'var(--admin-text-secondary)' }}>
                      {receipt.total_pieces.toLocaleString('en-US')} pcs stocked
                    </div>
                  </div>
                </div>

                <div className="adm64-table-scroll">
                  <table className="adm64-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Batch Lot</th>
                        <th>Expiration</th>
                        <th>Accepted</th>
                        <th>Acquisition Cost</th>
                        <th className="adm65-no-print" style={{ textAlign: 'right' }}>
                          Inventory
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {receipt.items.map((ri) => {
                        const originalItem = detail.items.find(
                          (it) => it.id === ri.purchase_order_item_id
                        )
                        const matchedVariantId = originalItem?.variant_id
                        return (
                          <tr key={ri.id}>
                            <td>
                              {ri.product_name} — {ri.variant_name} ({ri.unit_name})
                            </td>
                            <td>
                              <code>{ri.batch_number}</code>
                            </td>
                            <td>{formatManilaDateLabel(ri.expiration_date)}</td>
                            <td>
                              {ri.quantity} {ri.unit_name} ({ri.total_pieces} pcs)
                            </td>
                            <td>
                              {formatPhpCurrency(ri.line_total)} ({formatPhpCurrency(ri.unit_cost)}/{ri.unit_name})
                              {originalItem?.supplier_price_source === 'demo' && <small> · Demo price</small>}
                            </td>
                            <td className="adm65-no-print" style={{ textAlign: 'right' }}>
                              {matchedVariantId && (
                                <Link
                                  to={`/admin/inventory/${matchedVariantId}`}
                                  className="admin-btn admin-btn-secondary"
                                >
                                  Inspect Batch
                                </Link>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Activity Timeline */}
      <section className="admin-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="admin-panel-title">Purchase Activity Timeline</h2>
        {detail.history.length === 0 ? (
          <p className="admin-panel-subtitle">No recorded workflow events yet.</p>
        ) : (
          <div className="adm64-table-scroll">
            <table className="adm64-table">
              <thead>
                <tr>
                  <th>Timestamp (Manila)</th>
                  <th>Action</th>
                  <th>Description</th>
                  <th>Actor</th>
                </tr>
              </thead>
              <tbody>
                {detail.history.map((h) => (
                  <tr key={h.id}>
                    <td>{formatManilaDateTime(h.created_at)}</td>
                    <td>
                      <code>{h.action}</code>
                    </td>
                    <td>{h.description}</td>
                    <td>{formatPurchaseActor(h.actor_name, h.performed_by)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Receive Goods Modal */}
      {receiveOpen && hasAllowedPurchaseAction(detail, 'receive') && (
        <ReceivePurchaseDialog
          open
          adminId={admin.id}
          detail={detail}
          onSuccess={async (receiptNumber, updatedDetail, replayed) => {
            setDetail(updatedDetail)
            setBannerSuccess(
              replayed
                ? `Goods receipt ${receiptNumber} recorded and added to warehouse batches (confirmed from existing request receipt).`
                : `Goods receipt ${receiptNumber} recorded and added to warehouse batches.`
            )
            await Promise.all([loadDetail(), refreshOperationsSummary()])
          }}
          onRefreshParent={loadDetail}
          onAuthErrorRecheck={onAuthErrorRecheck}
          onClose={() => setReceiveOpen(false)}
        />
      )}

      {/* Workflow Advance Modal (mark_ordered / cancel / close_remaining) */}
      <AdminConfirmDialog
        open={Boolean(advanceModalAction)}
        title={
          advanceModalAction === 'mark_ordered'
            ? 'Mark Purchase Order as Ordered'
            : advanceModalAction === 'cancel'
              ? 'Cancel Purchase Order'
              : 'Close Remaining Unreceived Balance'
        }
        subtitle={`PO ${order.purchase_order_number} · Supplier: ${supplier.name}`}
        details={[
          {
            label: 'Ordered cost / pieces',
            value: `${formatPhpCurrency(totals.ordered_cost)} (${totals.ordered_pieces.toLocaleString('en-US')} pcs)`,
          },
          {
            label: 'Received cost / pieces',
            value: `${formatPhpCurrency(totals.received_cost)} (${totals.received_pieces.toLocaleString('en-US')} pcs)`,
          },
          {
            label: 'Unreceived balance',
            value: `${formatPhpCurrency(totals.unreceived_cost)} (${totals.unreceived_pieces.toLocaleString('en-US')} pcs)`,
            highlight: true,
          },
        ]}
        warningText={
          advanceModalAction === 'mark_ordered'
            ? 'Marking as Ordered locks purchase line items and acquisition costs, and does NOT automatically send emails to the supplier or add warehouse stock.'
            : advanceModalAction === 'cancel'
              ? 'Cancelling voids this unreceived purchase order cleanly without adding inventory or acquisition cost.'
              : 'Partial closure preserves all already-received goods batches and acquisition costs, closes the remaining unreceived quantities, and removes outstanding commitment (further receiving is disabled).'
        }
        confirmLabel={
          advanceModalAction === 'mark_ordered'
            ? 'Confirm Mark as Ordered'
            : advanceModalAction === 'cancel'
              ? 'Confirm Cancellation'
              : 'Confirm Close Remaining Balance'
        }
        danger={advanceModalAction === 'cancel'}
        submitting={mutating}
        uncertainRetryAvailable={Boolean(uncertainAdvance)}
        errorMessage={modalError}
        onConfirm={handleConfirmAdvance}
        onRetrySameRequest={() => {
          if (uncertainAdvance) {
            void executeAdvance(uncertainAdvance, 'Purchase order updated.')
          }
        }}
        onRefresh={() => {
          setUncertainAdvance(null)
          void loadDetail()
        }}
        onClose={() => {
          setAdvanceModalAction(null)
          setUncertainAdvance(null)
        }}
      >
        {advanceModalAction === 'mark_ordered' ? (
          <label className="wf-checkbox-row">
            <input
              type="checkbox"
              checked={orderedConfirmed}
              disabled={mutating || Boolean(uncertainAdvance)}
              onChange={(e) => {
                setOrderedConfirmed(e.target.checked)
                if (modalError) setModalError('')
              }}
            />
            <span>
              I confirm this purchase order has been reviewed and communicated to the supplier.
            </span>
          </label>
        ) : (
          <label className="wf-field">
            <span>
              {advanceModalAction === 'cancel'
                ? 'Cancellation reason * (single line, max 500 chars)'
                : 'Partial closure reason * (single line, max 500 chars)'}
            </span>
            <input
              type="text"
              className="adm64-input"
              value={advanceReason}
              maxLength={500}
              disabled={mutating || Boolean(uncertainAdvance)}
              onChange={(e) => {
                setAdvanceReason(e.target.value)
                if (modalError) setModalError('')
              }}
              placeholder={
                advanceModalAction === 'cancel'
                  ? 'e.g., Supplier out of stock before dispatch'
                  : 'e.g., Remaining backordered units cancelled by agreement'
              }
            />
          </label>
        )}
      </AdminConfirmDialog>
    </div>
  )
}

export default AdminPurchaseDetails
