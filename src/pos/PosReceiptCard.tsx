import { variantDisplayLabel } from '../utils/variantPresentation.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import type { PosReceipt } from '../utils/posStaffModel.ts'

export function PosReceiptCard({
  receipt,
  replayed = false,
}: {
  receipt: PosReceipt
  replayed?: boolean
}) {
  const customerDisplay = receipt.sale.customer_name?.trim() || 'Walk-in Customer'

  return (
    <article className="pos66-receipt-sheet" aria-label="Walk-in POS Receipt">
      <div className="pos66-receipt-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>GFH Corp</h2>
          <p
            style={{
              margin: '2px 0 0',
              fontSize: 12.5,
              color: 'var(--admin-text-secondary)',
            }}
          >
            Food &amp; Beverages Wholesale — Internal Walk-In Transaction Receipt
          </p>
        </div>

        <div style={{ textAlign: 'right' }}>
          <strong style={{ fontSize: 15 }}>{receipt.sale.sale_number}</strong>
          <div style={{ fontSize: 12, color: 'var(--admin-text-secondary)' }}>
            {formatManilaDateTime(receipt.sale.created_at)} ({receipt.timezone})
          </div>
        </div>
      </div>

      {replayed && (
        <div className="admin-alert admin-alert-info pos66-no-print" role="status">
          Confirmed from existing transaction request receipt — no duplicate
          sale or stock deduction occurred.
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 10,
          fontSize: 13,
        }}
      >
        <div>
          <span style={{ color: 'var(--admin-text-secondary)' }}>Customer:</span>{' '}
          <strong>{customerDisplay}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--admin-text-secondary)' }}>Cashier:</span>{' '}
          <strong>{receipt.operator_name}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--admin-text-secondary)' }}>
            Payment Method:
          </span>{' '}
          <strong>Cash ({receipt.payment.payment_status})</strong>
        </div>
        <div>
          <span style={{ color: 'var(--admin-text-secondary)' }}>
            Payment Ref:
          </span>{' '}
          <strong>{receipt.payment.reference_number || receipt.payment.id}</strong>
        </div>
      </div>

      <table className="pos66-receipt-table">
        <thead>
          <tr>
            <th>Wholesale Item</th>
            <th>Pkg &amp; Qty</th>
            <th>Unit Price</th>
            <th>Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {receipt.items.map((item) => (
            <tr key={item.id}>
              <td>
                <strong>{item.product_name}</strong>
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--admin-text-secondary)',
                  }}
                >
                  {[item.brand_name, variantDisplayLabel(item.variant_name, item.size_label)].filter(Boolean).join(' · ')}
                </div>
              </td>
              <td>
                {item.quantity} × {item.unit_name} ({item.pieces_per_unit}{' '}
                pcs/unit = {item.total_pieces} pcs)
              </td>
              <td>{formatPhpCurrency(item.unit_price)}</td>
              <td>
                <strong>{formatPhpCurrency(item.line_total)}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          alignItems: 'flex-end',
          fontSize: 13.5,
          paddingTop: 6,
        }}
      >
        <div style={{ display: 'flex', gap: 24 }}>
          <span>Subtotal</span>
          <strong>{formatPhpCurrency(receipt.sale.subtotal)}</strong>
        </div>
        <div style={{ display: 'flex', gap: 24 }}>
          <span>Delivery Fee</span>
          <strong>{formatPhpCurrency(receipt.sale.delivery_fee)}</strong>
        </div>
        <div style={{ display: 'flex', gap: 24, fontSize: 17 }}>
          <span>Total Due</span>
          <strong>{formatPhpCurrency(receipt.sale.total)}</strong>
        </div>
        <div style={{ display: 'flex', gap: 24 }}>
          <span>Cash Received</span>
          <strong>{formatPhpCurrency(receipt.cash_received)}</strong>
        </div>
        <div style={{ display: 'flex', gap: 24 }}>
          <span>Change Given</span>
          <strong>{formatPhpCurrency(receipt.change_given)}</strong>
        </div>
      </div>

      <p className="pos66-receipt-disclaimer">
        GFH Corp internal walk-in transaction receipt. Not a government-authorized
        BIR official sales invoice or VAT receipt.
      </p>
    </article>
  )
}
