import { useEffect, useRef, useState } from 'react'
import { formatPhpCurrency } from '../../utils/adminModel.ts'
import type {
  AdminAnalyticsGranularity,
  AdminAnalyticsSeriesPoint,
  AdminSalesChannel,
} from '../../utils/adminModel.ts'
import { formatManilaDateLabel } from '../../utils/businessDates.ts'

function formatCompactPhp(value: number): string {
  if (value >= 1_000_000) return `₱${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `₱${(value / 1_000).toFixed(1)}k`
  return `₱${Math.round(value)}`
}

function formatAxisPeriod(
  isoDate: string,
  granularity: AdminAnalyticsGranularity
): string {
  const parts = isoDate.split('-')
  if (parts.length !== 3) return isoDate
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ]
  const monthIdx = Number(parts[1]) - 1
  const month = months[monthIdx] ?? parts[1]
  const day = Number(parts[2])
  if (granularity === 'month') {
    return `${month} ${parts[0].slice(2)}`
  }
  return `${month} ${day}`
}

export function SalesChart({
  series,
  granularity,
  channel,
  lines = false,
}: {
  series: AdminAnalyticsSeriesPoint[]
  granularity: AdminAnalyticsGranularity
  channel: AdminSalesChannel
  lines?: boolean
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const plotRef = useRef<HTMLDivElement>(null)
  const [plotSize, setPlotSize] = useState({ width: 620, height: 290 })

  const hasNonZero = series.some((pt) => pt.online > 0 || pt.walk_in > 0)
  useEffect(() => {
    if (!hasNonZero || !plotRef.current) return
    const updateSize = (rect: { width: number; height: number }) => {
      const nextWidth = Math.max(260, Math.round(rect.width))
      const nextHeight = Math.max(260, Math.min(360, Math.round(rect.height)))
      setPlotSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      )
    }
    const initialRect = plotRef.current.getBoundingClientRect()
    if (initialRect.width > 0 && initialRect.height > 0) {
      updateSize(initialRect)
    }
    const observer = new ResizeObserver(([entry]) => {
      updateSize(entry.contentRect)
    })
    observer.observe(plotRef.current)
    return () => observer.disconnect()
  }, [hasNonZero])

  if (series.length === 0 || !hasNonZero) {
    return (
      <div className="admin-state-box">
        <strong>No sales recorded for the selected period</strong>
        <span>
          Online and walk-in merchandise sales are zero across this{' '}
          {granularity === 'day'
            ? 'daily'
            : granularity === 'week'
              ? 'weekly'
              : 'monthly'}{' '}
          series.
        </span>
      </div>
    )
  }

  const width = plotSize.width
  const height = plotSize.height
  const padLeft = 58
  const padRight = 18
  const padTop = 18
  const padBottom = 34
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const showOnline = channel === null || channel === 'online'
  const showWalkIn = channel === null || channel === 'walk_in'

  const maxSeriesVal = Math.max(
    1,
    ...series.map((pt) =>
      Math.max(showOnline ? pt.online : 0, showWalkIn ? pt.walk_in : 0)
    )
  )

  const yTicks = [0, 0.25, 0.5, 0.75, 1]
  const stepX = plotW / series.length
  const lineX = (idx: number) => padLeft + (idx + 0.5) * stepX
  const lineY = (value: number) => padTop + plotH * (1 - value / maxSeriesVal)
  const onlineColor = lines ? 'var(--dash-online)' : '#2863BA'
  const walkInColor = lines ? 'var(--dash-pos)' : '#4F91F7'
  const labelStride = Math.max(1, Math.ceil(series.length / (lines ? Math.max(2, Math.floor(plotW / 68)) : 8)))

  const activePoint =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : series[series.length - 1]

  return (
    <div className="admin-chart-shell">
      <div className="admin-chart-legend">
        {showOnline && (
          <span className="admin-legend-item">
            <span
              className="admin-legend-swatch"
              style={{ background: onlineColor }}
            />
            Online sales
          </span>
        )}
        {showWalkIn && (
          <span className="admin-legend-item">
            <span
              className="admin-legend-swatch"
              style={{ background: walkInColor }}
            />
            Walk-in sales
          </span>
        )}
        {!lines && <span style={{ marginLeft: 'auto', fontSize: 12 }}>
          Granularity: <strong>{granularity}</strong>
        </span>}
      </div>

      <div className="admin-chart-plot" ref={plotRef}>
        <svg
          className="admin-chart-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Sales performance chart comparing online and walk-in merchandise sales"
        >
        {yTicks.map((ratio) => {
          const y = padTop + plotH - ratio * plotH
          const tickVal = maxSeriesVal * ratio
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--admin-border)"
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--admin-text-secondary)"
              >
                {formatCompactPhp(tickVal)}
              </text>
            </g>
          )
        })}

        {lines && (['online', 'walk_in'] as const).filter(key => channel === null || key === channel).map(key => (
          <polyline key={key} fill="none" stroke={key === 'online' ? onlineColor : walkInColor}
            strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"
            strokeDasharray={key === 'walk_in' ? '6 3' : undefined}
            points={series.map((point, idx) => `${lineX(idx)},${lineY(point[key])}`).join(' ')} />
        ))}
        {series.map((pt, idx) => {
          const groupX = padLeft + idx * stepX
          const barGap = 4
          const activeBars = (showOnline ? 1 : 0) + (showWalkIn ? 1 : 0)
          const singleBarW = Math.min(
            26,
            Math.max(6, (stepX * 0.68 - (activeBars - 1) * barGap) / activeBars)
          )
          const groupWidth =
            activeBars * singleBarW + (activeBars - 1) * barGap
          const startBarX = groupX + (stepX - groupWidth) / 2

          const onlineH = (pt.online / maxSeriesVal) * plotH
          const walkInH = (pt.walk_in / maxSeriesVal) * plotH

          const showLabel =
            idx % labelStride === 0 || (!lines && idx === series.length - 1)
          const isActive = activePoint.period_start === pt.period_start

          return (
            <g
              key={pt.period_start}
              tabIndex={0}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onClick={() => setHoveredIdx(idx)}
              aria-label={`${pt.period_start}: ${showOnline ? 'Online ' + formatPhpCurrency(pt.online) : ''} ${showWalkIn ? 'Walk-in ' + formatPhpCurrency(pt.walk_in) : ''}`}
              style={{ cursor: 'pointer', outline: 'none' }}
            >
              <rect
                x={groupX}
                y={padTop}
                width={stepX}
                height={plotH}
                fill={
                  isActive ? 'var(--admin-accent-soft)' : 'transparent'
                }
                rx="4"
              />

              {lines && (series.length <= 7 || isActive) && <>
                {showOnline && <circle cx={lineX(idx)} cy={lineY(pt.online)} r="4" fill={onlineColor} />}
                {showWalkIn && <circle cx={lineX(idx)} cy={lineY(pt.walk_in)} r="3" fill={walkInColor} />}
              </>}
              {!lines && showOnline && (
                <rect
                  x={startBarX}
                  y={padTop + plotH - onlineH}
                  width={singleBarW}
                  height={Math.max(pt.online > 0 ? 2 : 0, onlineH)}
                  rx="3"
                  fill="#2863BA"
                />
              )}

              {!lines && showWalkIn && (
                <rect
                  x={
                    showOnline
                      ? startBarX + singleBarW + barGap
                      : startBarX
                  }
                  y={padTop + plotH - walkInH}
                  width={singleBarW}
                  height={Math.max(pt.walk_in > 0 ? 2 : 0, walkInH)}
                  rx="3"
                  fill="#4F91F7"
                />
              )}

              {showLabel && (
                <text
                  x={groupX + stepX / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--admin-text-secondary)"
                >
                  {formatAxisPeriod(pt.period_start, granularity)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      </div>

      <div className="admin-chart-tooltip" role="status">
        <span>
          <strong>
            {granularity === 'day'
              ? formatManilaDateLabel(activePoint.period_start)
              : `${granularity === 'week' ? 'Week of' : 'Month of'} ${formatManilaDateLabel(activePoint.period_start)}`}
          </strong>
        </span>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {showOnline && (
            <span>
              Online: <strong>{formatPhpCurrency(activePoint.online)}</strong>
            </span>
          )}
          {showWalkIn && (
            <span>
              Walk-in: <strong>{formatPhpCurrency(activePoint.walk_in)}</strong>
            </span>
          )}
          <span>
            Combined:{' '}
            <strong>
              {formatPhpCurrency(activePoint.online + activePoint.walk_in)}
            </strong>
          </span>
        </div>
      </div>
    </div>
  )
}

export default SalesChart
