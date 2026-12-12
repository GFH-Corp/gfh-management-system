import type { AdminSalesChannel } from '../../utils/adminModel.ts'
import { formatManilaDateLabel } from '../../utils/businessDates.ts'
import type { ReportingPreset } from '../../utils/businessDates.ts'

const PRESETS: { id: ReportingPreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_week', label: 'Last Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_year', label: 'This Year' },
  { id: 'last_year', label: 'Last Year' },
  { id: 'custom', label: 'Custom Date Range' },
]

const CHANNELS: { value: AdminSalesChannel; label: string }[] = [
  { value: null, label: 'All channels' },
  { value: 'online', label: 'Online' },
  { value: 'walk_in', label: 'Walk-in' },
]

export function DateRangeFilter({
  preset,
  customStart,
  customEnd,
  todayManila,
  activeStart,
  activeEnd,
  showCompare = true,
  compareEnabled,
  comparisonLabel,
  comparisonStart,
  comparisonEnd,
  channel,
  rangeError,
  onSelectPreset,
  onChangeCustomStart,
  onChangeCustomEnd,
  onChangeChannel,
  onToggleCompare,
}: {
  preset: ReportingPreset
  customStart: string
  customEnd: string
  todayManila: string
  activeStart: string
  activeEnd: string
  showCompare?: boolean
  compareEnabled: boolean
  comparisonLabel: string
  comparisonStart: string
  comparisonEnd: string
  channel: AdminSalesChannel
  rangeError: string
  onSelectPreset: (next: ReportingPreset) => void
  onChangeCustomStart: (value: string) => void
  onChangeCustomEnd: (value: string) => void
  onChangeChannel: (next: AdminSalesChannel) => void
  onToggleCompare: (enabled: boolean) => void
}) {
  return (
    <div className="admin-toolbar-card" aria-label="Business performance reporting toolbar">
      <div className="admin-preset-row" role="group" aria-label="Reporting period presets">
        {PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`admin-preset-btn ${preset === item.id ? 'active' : ''}`}
            aria-pressed={preset === item.id}
            onClick={() => onSelectPreset(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="admin-toolbar-controls">
        <div className="admin-control-group">
          <div className="admin-field">
            <span>Sales channel</span>
            <div className="admin-segmented" role="group" aria-label="Sales channel">
              {CHANNELS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className={channel === opt.value ? 'active' : ''}
                  aria-pressed={channel === opt.value}
                  onClick={() => onChangeChannel(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {preset === 'custom' && (
            <>
              <label className="admin-field">
                <span>Start date (Manila)</span>
                <input
                  type="date"
                  className="admin-input"
                  value={customStart}
                  max={todayManila}
                  onChange={(e) => onChangeCustomStart(e.target.value)}
                />
              </label>

              <label className="admin-field">
                <span>End date (Manila)</span>
                <input
                  type="date"
                  className="admin-input"
                  value={customEnd}
                  max={todayManila}
                  onChange={(e) => onChangeCustomEnd(e.target.value)}
                />
              </label>
            </>
          )}
        </div>

        {showCompare && (
          <label className="admin-toggle-label">
            <input
              type="checkbox"
              checked={compareEnabled}
              onChange={(e) => onToggleCompare(e.target.checked)}
            />
            <span>Compare with previous period</span>
          </label>
        )}
      </div>

      {rangeError && (
        <div className="admin-error-box" role="alert">
          <span>{rangeError}</span>
        </div>
      )}

      <div className="admin-period-summary">
        <span>
          <strong>Selected period (Asia/Manila, weeks begin Monday):</strong>{' '}
          {formatManilaDateLabel(activeStart)} – {formatManilaDateLabel(activeEnd)}
        </span>
        {showCompare && compareEnabled && (
          <span>
            <strong>Comparing against ({comparisonLabel}):</strong>{' '}
            {formatManilaDateLabel(comparisonStart)} –{' '}
            {formatManilaDateLabel(comparisonEnd)}
          </span>
        )}
      </div>
    </div>
  )
}

export default DateRangeFilter
