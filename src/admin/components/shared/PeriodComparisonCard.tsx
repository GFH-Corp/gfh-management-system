import { formatManilaDateLabel } from '../../../utils/businessDates.ts'
import type { ComparisonMetricRow } from '../../../utils/periodComparison.ts'

export function PeriodComparisonCard({
  title = 'Historical Period Comparison',
  activeStart,
  activeEnd,
  comparisonLabel,
  comparisonStart,
  comparisonEnd,
  loading = false,
  unavailableMessage,
  rows,
}: {
  title?: string
  activeStart: string
  activeEnd: string
  comparisonLabel: string
  comparisonStart: string
  comparisonEnd: string
  loading?: boolean
  unavailableMessage?: string
  rows: ComparisonMetricRow[]
}) {
  return (
    <div className="admin-card adm67-comparison-card">
      <div className="admin-card-header">
        <div>
          <h2 className="admin-card-title">{title}</h2>
          <p className="admin-card-subtitle">
            {formatManilaDateLabel(activeStart)} –{' '}
            {formatManilaDateLabel(activeEnd)} vs. {comparisonLabel} (
            {formatManilaDateLabel(comparisonStart)} –{' '}
            {formatManilaDateLabel(comparisonEnd)})
          </p>
        </div>
      </div>

      {loading ? (
        <div className="admin-state-box" role="status">
          <strong>Loading previous-period comparison...</strong>
          <span>
            Retrieving equivalent prior period ({formatManilaDateLabel(comparisonStart)}{' '}
            – {formatManilaDateLabel(comparisonEnd)}).
          </span>
        </div>
      ) : unavailableMessage || rows.length === 0 ? (
        <div className="admin-state-box" role="status">
          <span>
            {unavailableMessage ||
              'Previous-period comparison data is unavailable right now.'}
          </span>
        </div>
      ) : (
        <div className="adm64-table-scroll">
          <table className="adm64-table">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Selected Period</th>
                <th>Previous Period</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>
                    <strong>{row.label}</strong>
                  </td>
                  <td>{row.selectedDisplay}</td>
                  <td>{row.previousDisplay}</td>
                  <td>
                    <strong>{row.deltaDisplay}</strong>
                    <span className="adm67-subtext">{row.noteDisplay}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default PeriodComparisonCard
