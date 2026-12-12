import type { ReactNode } from 'react'
import type { MetricComparison } from '../../utils/businessDates.ts'

export function MetricCard({
  label,
  value,
  mutedValue = false,
  icon,
  iconTone = 'default',
  supportingText,
  comparison,
  comparisonLabel,
}: {
  label: string
  value: string
  mutedValue?: boolean
  icon: ReactNode
  iconTone?: 'default' | 'warning' | 'danger'
  supportingText?: string
  comparison?: MetricComparison | null
  comparisonLabel?: string
}) {
  const toneClass = iconTone === 'default' ? '' : iconTone

  return (
    <article className="admin-metric-card">
      <div className="admin-metric-top">
        <span className="admin-metric-label">{label}</span>
        <span className={`admin-metric-icon ${toneClass}`}>{icon}</span>
      </div>

      <div className={`admin-metric-value ${mutedValue ? 'muted-value' : ''}`}>
        {value}
      </div>

      {(comparison || supportingText) && (
        <div className="admin-metric-footer">
          {comparison && (
            <span className={`admin-trend-pill ${comparison.direction}`}>
              {comparison.summaryText}
              {comparisonLabel ? ` (${comparisonLabel})` : ''}
            </span>
          )}
          {supportingText && <span>{supportingText}</span>}
        </div>
      )}
    </article>
  )
}

export default MetricCard
