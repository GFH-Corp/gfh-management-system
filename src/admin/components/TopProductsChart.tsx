import { useEffect, useState } from 'react'
import { AdminServiceError, fetchAdminTopProducts } from '../../services/adminService.ts'
import { getAdminAuthErrorReason } from '../../utils/adminAuth.ts'
import { formatPhpCurrency, type AdminSalesChannel } from '../../utils/adminModel.ts'
import { formatManilaDateLabel } from '../../utils/businessDates.ts'
import { productAxis, type ProductMetric, type ProductRankings } from '../../utils/dashboardProducts.ts'
import { useAdminOutletContext } from '../adminOutletContext.ts'
import '../styles/topProducts.css'

type Props = {
  start: string
  end: string
  channel: AdminSalesChannel
  metric: ProductMetric
  onMetricChange: (metric: ProductMetric) => void
}

export default function TopProductsChart({ start, end, channel, metric, onMetricChange }: Props) {
  const { onAuthErrorRecheck } = useAdminOutletContext()
  const [data, setData] = useState<ProductRankings | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void fetchAdminTopProducts(start, end, channel, signal)
      .then(result => {
        if (!signal.aborted) setData(result)
      })
      .catch((err: unknown) => {
        if (signal.aborted) return
        if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) {
          void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
        }
        setError('Unable to load the top selling products.')
      })
    return () => controller.abort()
  }, [start, end, channel, attempt, onAuthErrorRecheck])

  const rows = data?.[metric] ?? []
  const axis = productAxis(rows[0]?.value ?? 0, metric)
  const sales = metric === 'revenue'
  const dates = formatManilaDateLabel(start) + (start === end ? '' : ' – ' + formatManilaDateLabel(end))
  const scope = channel === 'online' ? 'Online' : channel === 'walk_in' ? 'Walk-in' : 'All channels'

  return (
    <section className="admin-card top-products" aria-labelledby="top-products-title">
      <div className="admin-card-header">
        <div>
          <h3 className="admin-card-title" id="top-products-title">Top 5 Selling Products</h3>
          <p className="admin-card-subtitle">{dates} · {scope}</p>
        </div>
        <div className="admin-segmented" role="group" aria-label="Rank products by">
          {(['revenue', 'cases'] as const).map(key => (
            <button type="button" key={key} aria-pressed={metric === key}
              onClick={() => { setActive(null); onMetricChange(key) }}>
              {key === 'revenue' ? 'Sales (₱)' : 'Cases sold'}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="admin-error-box" role="alert">
          <span>{error}</span>
          <button type="button" className="admin-btn"
            onClick={() => { setError(''); setAttempt(n => n + 1) }}>Retry</button>
        </div>
      ) : !data ? (
        <div className="admin-state-box" role="status">Loading product rankings…</div>
      ) : !rows.length ? (
        <div className="admin-state-box" role="status">
          {sales ? 'No product sales for this period.' : 'No cases sold for this period.'}
        </div>
      ) : (
        <div className="top-products-plot">
          <ol aria-live="polite" aria-atomic="true" aria-label={sales ? 'Sales in pesos' : 'Cases sold'}>
            {rows.map((row, index) => {
              const value = sales ? formatPhpCurrency(row.value)
                : row.value.toLocaleString('en-PH') + (row.value === 1 ? ' case' : ' cases')
              return (
                <li key={row.id}>
                  <button type="button" aria-label={`${index + 1}. ${row.name} · ${row.brand} · ${value}`}
                    onPointerEnter={event => { if (event.pointerType === 'mouse') setActive(row.id) }}
                    onPointerLeave={event => {
                      if (event.pointerType === 'mouse' && !event.currentTarget.matches(':focus')) setActive(null)
                    }}
                    onFocus={() => setActive(row.id)} onBlur={() => setActive(null)}
                    onClick={event => { event.currentTarget.focus(); setActive(row.id) }}
                    onKeyDown={event => { if (event.key === 'Escape') setActive(null) }}>
                    <span className="top-products-name">{row.name}</span>
                    <span className="top-products-bar" style={{ width: `${100 * row.value / axis.ceiling}%` }} />
                    {active === row.id && <span className="top-products-tip">{value}</span>}
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="top-products-axis" aria-hidden="true">
            {axis.labels.map(label => <span key={label}>{label}</span>)}
          </div>
        </div>
      )}
    </section>
  )
}
