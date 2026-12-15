import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AdminServiceError,
  fetchAdminCategoryRevenue,
} from '../../services/adminService.ts'
import { getAdminAuthErrorReason } from '../../utils/adminAuth.ts'
import {
  formatPhpCurrency,
  type AdminSalesChannel,
} from '../../utils/adminModel.ts'
import type { RevenueDistribution } from '../../utils/dashboardCategories.ts'
import { useAdminOutletContext } from '../adminOutletContext.ts'
import DistributionChart from './DistributionChart.tsx'

export type CategoryPieChartProps = {
  start: string
  end: string
  channel: AdminSalesChannel
  expectedTotal?: number | null
  refreshKey?: string | number
  title?: string
  subtitle?: string
  headingTag?: 'h2' | 'h3'
  className?: string
}

export function CategoryPieChart({
  start,
  end,
  channel,
  expectedTotal = null,
  refreshKey,
  title = 'Best-Selling Categories',
  subtitle = 'Merchandise sales ranked by category, excluding delivery fees.',
  headingTag = 'h3',
  className = '',
}: CategoryPieChartProps) {
  const { onAuthErrorRecheck } = useAdminOutletContext()
  const [data, setData] = useState<RevenueDistribution | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const reqSeqRef = useRef(0)

  const loadCategories = useCallback(async () => {
    const seq = ++reqSeqRef.current
    setLoading(true)
    setError('')

    try {
      const result = await fetchAdminCategoryRevenue(start, end, channel)
      if (reqSeqRef.current !== seq) return

      if (
        expectedTotal !== null &&
        Math.round(result.total * 100) !== Math.round(expectedTotal * 100)
      ) {
        setData(null)
        setError(
          'Category totals do not reconcile with merchandise sales for this period. Refresh to reload synchronized totals.'
        )
        setLoading(false)
        return
      }

      setData(result)
      setLoading(false)
    } catch (err: unknown) {
      if (reqSeqRef.current !== seq) return
      if (err instanceof AdminServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setData(null)
      setError(
        err instanceof Error
          ? err.message
          : 'Category revenue breakdown is currently unavailable.'
      )
      setLoading(false)
    }
  }, [channel, end, expectedTotal, onAuthErrorRecheck, start])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void loadCategories()
      }
    })
    return () => {
      active = false
    }
  }, [loadCategories, refreshKey])

  const Heading = headingTag
  const cardClasses = ['admin-card', 'category-pie-panel', className]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={cardClasses}>
      <div className="admin-card-header">
        <div>
          <Heading className="admin-card-title">{title}</Heading>
          <p className="admin-card-subtitle">{subtitle}</p>
        </div>
      </div>

      {loading ? (
        <div className="admin-state-box" role="status">
          <strong>Loading category breakdown...</strong>
          <span>Aggregating merchandise sales by catalog category.</span>
        </div>
      ) : error ? (
        <div className="admin-error-box" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="admin-btn"
            onClick={() => void loadCategories()}
          >
            Retry
          </button>
        </div>
      ) : data ? (
        <div className="category-pie-body">
          <DistributionChart
            pie
            compactLegend
            sliceLabels
            rows={data.rankedRows}
            totalLabel="Merchandise sales by category"
            format={formatPhpCurrency}
            empty="No merchandise sales recorded in this period."
          />
        </div>
      ) : null}
    </div>
  )
}

export default CategoryPieChart
