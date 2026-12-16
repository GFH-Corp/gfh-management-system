import { variantDisplayLabel } from '../utils/variantPresentation.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AdminReportsServiceError,
  fetchAdminSalesDetail,
} from '../services/adminReportsService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  formatCostStatusBadge,
  formatNullablePercent,
} from '../utils/adminReportsModel.ts'
import type { AdminSalesDetailResponse } from '../utils/adminReportsModel.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import { MANAGEMENT_REPORT_DISCLAIMER } from '../utils/reportExcelExport.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './styles/adminReports.css'

function AdminSaleDetail() {
  const { saleId } = useParams<{ saleId: string }>()
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [detail, setDetail] = useState<AdminSalesDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const reqSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadDetail = useCallback(async () => {
    if (!saleId) {
      setError('Sale identifier is missing.')
      setLoading(false)
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++reqSeqRef.current
    setLoading(true)
    setError('')

    try {
      const result = await fetchAdminSalesDetail(saleId)
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setDetail(result)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      if (
        err instanceof AdminReportsServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setDetail(null)
      setError(
        err instanceof Error ? err.message : 'Unable to load sale details.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        setLoading(false)
      }
    }
  }, [admin.id, onAuthErrorRecheck, saleId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadDetail()
    })
    return () => {
      active = false
    }
  }, [loadDetail])

  if (loading) {
    return (
      <div className="admin-card">
        <div className="admin-state-box" role="status">
          <strong>Loading transaction details...</strong>
          <span>
            Retrieving authoritative sale, item costs, and payment records.
          </span>
        </div>
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="adm67-page">
        <div className="admin-error-box" role="alert">
          <span>{error || 'Sale transaction not found.'}</span>
          <div className="adm67-actions-bar">
            <Link to="/admin/sales" className="admin-btn">
              Back to Sales &amp; Transaction
            </Link>
            <button
              type="button"
              className="admin-btn primary"
              onClick={() => void loadDetail()}
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  const { sale, items, payments, cash_received, change_given } = detail
  const costBadge = formatCostStatusBadge(sale.cost_status)

  return (
    <div className="adm67-page adm67-print-landscape">
      <div className="adm67-print-meta">
        <strong>GFH Corp — Transaction Detail ({sale.sale_number})</strong>
        <div>Recorded (Asia/Manila): {formatManilaDateTime(sale.created_at)}</div>
        <div>{MANAGEMENT_REPORT_DISCLAIMER}</div>
      </div>

      <section className="admin-welcome-banner adm67-no-print">
        <div className="admin-welcome-copy">
          <h1>
            Transaction <span className="adm67-mono">{sale.sale_number}</span>
          </h1>
          <p>
            {sale.sales_channel.startsWith('online')
              ? 'Online wholesale transaction'
              : 'Walk-in POS wholesale transaction'}{' '}
            recorded on {formatManilaDateTime(sale.created_at)}.
          </p>
        </div>
        <div className="adm67-actions-bar adm67-no-print">
          <Link to="/admin/sales" className="admin-btn">
            Back to Sales &amp; Transaction
          </Link>
          {sale.sales_channel.startsWith('online') && sale.order_id ? (
            <Link to={`/admin/orders/${sale.order_id}`} className="admin-btn">
              View Online Order
            </Link>
          ) : (
            <Link to={`/admin/pos/receipts/${sale.id}`} className="admin-btn">
              View POS Receipt
            </Link>
          )}
          <button
            type="button"
            className="admin-btn primary"
            onClick={() => window.print()}
          >
            Print / PDF
          </button>
        </div>
      </section>

      {sale.review_required && (
        <div className="adm67-banner danger" role="alert">
          <strong>Reconciliation Review Required:</strong>{' '}
          {sale.financial_review_required &&
            'Confirmed payments do not match the expected sale total. '}
          {sale.allocation_review_required &&
            'Stock-batch allocation integrity requires administrator verification. '}
          Gross profit is withheld until cost and allocation records are
          reconciled.
        </div>
      )}

      <div className="adm67-kpi-grid">
        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Merchandise Subtotal</span>
          <span className="adm67-kpi-value">
            {formatPhpCurrency(sale.subtotal)}
          </span>
          <span className="adm67-kpi-sub">
            {sale.pieces.toLocaleString('en-PH')} pieces across {sale.line_count}{' '}
            line(s)
          </span>
        </div>

        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Delivery Fee</span>
          <span className="adm67-kpi-value">
            {formatPhpCurrency(sale.delivery_fee)}
          </span>
          <span className="adm67-kpi-sub">
            Sale total: {formatPhpCurrency(sale.total)}
          </span>
        </div>

        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Confirmed Payments</span>
          <span className="adm67-kpi-value">
            {formatPhpCurrency(sale.confirmed_payment_amount)}
          </span>
          <span className="adm67-kpi-sub">
            {cash_received !== null
              ? `Cash received: ${formatPhpCurrency(cash_received)} · Change: ${formatPhpCurrency(change_given ?? 0)}`
              : `${payments.length} payment record(s)`}
          </span>
        </div>

        <div className="adm67-kpi-card">
          <span className="adm67-kpi-label">Sale Gross Profit</span>
          <span
            className={`adm67-kpi-value ${sale.gross_profit === null ? 'muted' : ''}`}
          >
            {sale.gross_profit !== null
              ? formatPhpCurrency(sale.gross_profit)
              : 'Unavailable'}
          </span>
          <span className="adm67-kpi-sub">
            {sale.cost_of_goods_sold !== null
              ? `Authoritative COGS: ${formatPhpCurrency(sale.cost_of_goods_sold)} · Margin: ${formatNullablePercent(sale.gross_margin_pct)}`
              : `Cost status: ${costBadge.label} (${sale.known_cost_pieces} known / ${sale.unknown_cost_pieces} unknown pcs)`}
          </span>
        </div>
      </div>

      <div className="adm67-detail-grid">
        <div className="admin-card">
          <div className="admin-card-header">
            <h2 className="admin-card-title">Transaction Metadata</h2>
            <AdminStatusPill label={costBadge.label} tone={costBadge.tone} />
          </div>
          <dl className="adm67-kv-list">
            <dt>Sale Reference</dt>
            <dd className="adm67-mono">{sale.sale_number}</dd>
            <dt>Sales Channel</dt>
            <dd>
              {sale.sales_channel.startsWith('online')
                ? 'Online'
                : 'Walk-in POS'}
            </dd>
            <dt>Customer</dt>
            <dd>
              {sale.customer_id ? (
                <Link
                  to={`/admin/customers/${sale.customer_id}`}
                  className="adm67-link"
                >
                  {sale.customer_name ?? 'Registered Customer'}
                </Link>
              ) : (
                sale.customer_name ?? 'Walk-in Customer'
              )}
            </dd>
            {sale.order_number && (
              <>
                <dt>Online Order</dt>
                <dd>
                  {sale.order_id ? (
                    <Link
                      to={`/admin/orders/${sale.order_id}`}
                      className="adm67-link adm67-mono"
                    >
                      {sale.order_number}
                    </Link>
                  ) : (
                    sale.order_number
                  )}
                </dd>
              </>
            )}
            <dt>Operator / Cashier</dt>
            <dd>
              {sale.operator_name
                ? `${sale.operator_name}${sale.operator_name_historical ? ' (historical name)' : ''}`
                : 'Online self-checkout'}
            </dd>
            <dt>Recorded At</dt>
            <dd>{formatManilaDateTime(sale.created_at)}</dd>
          </dl>
        </div>

        <div className="admin-card">
          <div className="admin-card-header">
            <h2 className="admin-card-title">Payment Records</h2>
          </div>
          {payments.length === 0 ? (
            <p className="adm67-subtext">
              No payment records linked to this sale.
            </p>
          ) : (
            <div className="adm64-table-scroll">
              <table className="adm64-table">
                <thead>
                  <tr>
                    <th>Method</th>
                    <th>Status</th>
                    <th>Reference</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td>{p.payment_method.replace(/_/g, ' ')}</td>
                      <td>
                        <AdminStatusPill
                          label={p.payment_status}
                          tone={
                            p.payment_status === 'confirmed'
                              ? 'success'
                              : p.payment_status === 'pending'
                                ? 'warning'
                                : 'danger'
                          }
                        />
                      </td>
                      <td className="adm67-mono">{p.reference_number ?? '—'}</td>
                      <td>
                        <strong>{formatPhpCurrency(p.amount)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-card-header">
          <div>
            <h2 className="admin-card-title">Line Items &amp; Cost Breakdown</h2>
            <p className="admin-card-subtitle">
              Item-level cost values are display-rounded; sale-level totals
              above are authoritative.
            </p>
          </div>
        </div>
        <div className="adm64-table-scroll">
          <table className="adm64-table">
            <thead>
              <tr>
                <th>Product / Variant</th>
                <th>Unit Qty</th>
                <th>Pieces</th>
                <th>Unit Price</th>
                <th>Line Revenue</th>
                <th>Allocation &amp; Cost</th>
                <th>Allocated Cost</th>
                <th>Est. Line GP</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const itemGp =
                  item.cost_of_goods_sold !== null
                    ? item.line_total - item.cost_of_goods_sold
                    : null
                const statusLabel = !item.allocation_valid
                  ? 'Review Required'
                  : item.unknown_cost_pieces === 0
                    ? 'Fully Costed'
                    : item.known_cost_pieces > 0
                      ? 'Partially Costed'
                      : 'Unknown Cost'
                const statusTone = !item.allocation_valid
                  ? 'danger'
                  : item.unknown_cost_pieces === 0
                    ? 'success'
                    : item.known_cost_pieces > 0
                      ? 'warning'
                      : 'neutral'
                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.product_name}</strong>
                      <span className="adm67-subtext">
                        {[variantDisplayLabel(item.variant_name, item.size_label), item.brand_name].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td>
                      {item.quantity} × {item.unit_name} ({item.pieces_per_unit}{' '}
                      pcs)
                    </td>
                    <td>{item.total_pieces.toLocaleString('en-PH')}</td>
                    <td>{formatPhpCurrency(item.unit_price)}</td>
                    <td>
                      <strong>{formatPhpCurrency(item.line_total)}</strong>
                    </td>
                    <td>
                      <AdminStatusPill label={statusLabel} tone={statusTone} />
                    </td>
                    <td>
                      {item.cost_of_goods_sold !== null
                        ? formatPhpCurrency(item.cost_of_goods_sold)
                        : 'Unavailable'}
                    </td>
                    <td>
                      {itemGp !== null
                        ? formatPhpCurrency(itemGp)
                        : 'Unavailable'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="adm67-disclaimer">{MANAGEMENT_REPORT_DISCLAIMER}</p>
    </div>
  )
}

export default AdminSaleDetail
