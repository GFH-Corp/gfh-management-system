import { useEffect, useState } from 'react'
import { AdminServiceError, fetchAdminCategoryRevenue } from '../../services/adminService.ts'
import { getAdminAuthErrorReason } from '../../utils/adminAuth.ts'
import { formatPhpCurrency, type AdminSalesAnalytics, type AdminDashboardData } from '../../utils/adminModel.ts'
import type { RevenueDistribution } from '../../utils/dashboardCategories.ts'
import { useAdminOutletContext } from '../adminOutletContext.ts'
import DistributionChart from './DistributionChart.tsx'

const categoriesEnabled = import.meta.env.VITE_DASHBOARD_CATEGORY_REVENUE === 'true'

export function RevenueMix({ analytics }: { analytics: AdminSalesAnalytics }) {
  const { onAuthErrorRecheck } = useAdminOutletContext()
  const [categories, setCategories] = useState<RevenueDistribution | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!categoriesEnabled) return
    let active = true
    fetchAdminCategoryRevenue(analytics.start, analytics.end, analytics.channel).then(data => {
      if (!active) return
      if (Math.round(data.total * 100) !== Math.round(analytics.merchandise_sales * 100)) {
        throw new Error('The sales totals have changed. Refresh to update the category breakdown.')
      }
      setCategories(data)
    }).catch((err: unknown) => {
      if (!active) return
      if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(err instanceof Error ? err.message : 'Category breakdown unavailable.')
    })
    return () => { active = false }
  }, [analytics, onAuthErrorRecheck])
  const byCategory = categoriesEnabled && !error
  const rows = byCategory ? categories?.rows : [
    { channel: 'online', label: 'Online sales', value: analytics.online_sales, color: 'var(--dash-online)' },
    { channel: 'walk_in', label: 'Walk-in POS', value: analytics.walk_in_sales, color: 'var(--dash-pos)' },
  ].filter(row => !analytics.channel || analytics.channel === row.channel)
  return <article className="admin-card">
    <h3 className="admin-card-title">{byCategory ? 'Best-selling product categories' : 'Revenue by sales channel'}</h3>
    <p className="admin-card-subtitle">{byCategory ? 'Merchandise revenue by catalog category, including archived variants.' : 'Share of merchandise revenue in the selected period.'}</p>
    {error && <p className="admin-error-box" role="alert">{error}</p>}
    {rows ? <DistributionChart rows={rows} totalLabel="Merchandise revenue" format={formatPhpCurrency}
      empty="No merchandise revenue in this period." /> : <p className="admin-state-box" role="status">Loading category revenue…</p>}
  </article>
}

export function ProductRanking({ analytics }: { analytics: AdminSalesAnalytics }) {
  const [mode, setMode] = useState<'revenue' | 'pieces'>('revenue')
  const rows = (mode === 'revenue' ? analytics.top_by_revenue : analytics.top_by_pieces).slice(0, 5)
  const maximum = Math.max(1, ...rows.map(row => row[mode]))
  return <article className="admin-card">
    <div className="admin-card-header"><div>
      <h3 className="admin-card-title">Top five product variants</h3>
      <p className="admin-card-subtitle">Quantity counts the pieces packed in wholesale cases.</p>
    </div>
      <div className="admin-segmented" role="group" aria-label="Rank products by">
        {(['revenue', 'pieces'] as const).map(key =>
          <button key={key} type="button" className={mode === key ? 'active' : ''}
            aria-pressed={mode === key} onClick={() => setMode(key)}>{key === 'revenue' ? 'Revenue' : 'Pieces'}</button>)}
      </div>
    </div>
    {rows.length ? <ol className="dash-ranking">
      {rows.map(row => <li key={row.variant_id}>
        <div><strong>{row.product_name}</strong><b>{formatPhpCurrency(row.revenue)}</b></div>
        <div><small>{[row.brand_name, row.variant_name, row.size_label].filter(Boolean).join(' · ')}</small>
          <small>{row.pieces.toLocaleString('en-PH')} pcs</small></div>
        <div className="dash-bar-track" aria-hidden="true"><i style={{ width: `${100 * row[mode] / maximum}%` }} /></div>
      </li>)}
    </ol> : <p className="admin-state-box">No product sales in this period.</p>}
  </article>
}

export function OrderDistribution({ orders }: { orders: AdminDashboardData['orders'] }) {
  return <article className="admin-card">
    <h3 className="admin-card-title">Order status distribution</h3>
    <p className="admin-card-subtitle">All online orders · current status, across all dates.</p>
    <DistributionChart totalLabel="Orders" format={value => value.toLocaleString('en-PH')}
      empty="No online orders yet." rows={[
        { label: 'Pending confirmation', value: orders.pending },
        { label: 'Awaiting fulfillment', value: orders.awaiting_fulfillment },
        { label: 'Completed or delivered', value: orders.completed },
        { label: 'Cancelled', value: orders.cancelled },
      ]} />
    <p className="admin-card-subtitle">Awaiting fulfillment includes confirmed, preparing, ready for pickup and out for delivery.</p>
  </article>
}
