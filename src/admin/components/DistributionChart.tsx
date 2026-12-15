import { useState } from 'react'

export type DistributionRow = { label: string; value: number; color?: string }

const colors = [
  'var(--cat-1, #2563eb)',
  'var(--cat-2, #0d9488)',
  'var(--cat-3, #d97706)',
  'var(--cat-4, #7c3aed)',
  'var(--cat-5, #e11d48)',
  'var(--cat-6, #16a34a)',
  'var(--cat-7, #0284c7)',
  'var(--cat-8, #ea580c)',
]

const MIN_LABEL_PERCENT = 5.5

function segmentsFor(rows: DistributionRow[], total: number) {
  let offset = 0
  return rows.map((row, index) => {
    const percent = (100 * row.value) / total
    const segment = {
      ...row,
      percent,
      offset,
      color: row.color ?? colors[index % colors.length],
    }
    offset += percent
    return segment
  })
}

function piePoint(percent: number) {
  const angle = (percent * Math.PI) / 50
  return `${60 + 60 * Math.sin(angle)} ${60 - 60 * Math.cos(angle)}`
}

function pieLabelCoords(offset: number, percent: number, isFullCircle: boolean) {
  if (isFullCircle) return { x: 60, y: 60 }
  const midAngle = ((offset + percent / 2) * Math.PI) / 50
  const radius = percent < 8.5 ? 44 : percent < 12 ? 41 : 37
  return {
    x: 60 + radius * Math.sin(midAngle),
    y: 60 - radius * Math.cos(midAngle),
  }
}

export default function DistributionChart({
  rows,
  totalLabel,
  format,
  empty,
  pie = false,
  compactLegend = false,
  sliceLabels = false,
}: {
  pie?: boolean
  compactLegend?: boolean
  sliceLabels?: boolean
  rows: DistributionRow[]
  totalLabel: string
  format: (value: number) => string
  empty: string
}) {
  const [active, setActive] = useState<string | null>(null)
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  if (total === 0) return <p className="admin-state-box">{empty}</p>
  const segments = segmentsFor(rows, total)
  const selected = segments.find((row) => row.label === active)
  const visible = segments.filter((row) => row.value > 0)

  return (
    <div
      className="dash-distribution"
      onMouseLeave={() => setActive(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setActive(null)
        }
      }}
    >
      <div className="dash-ring">
        <svg
          viewBox={pie ? '-5 -5 130 130' : '0 0 120 120'}
          aria-label={totalLabel}
          role="img"
        >
          {pie
            ? visible.map((row, index) => {
                const next = visible[index + 1]
                const end = next ? piePoint(next.offset) : '60 0'
                const isActive = row.label === active
                const isDimmed = active !== null && !isActive
                const sliceClass = isActive
                  ? 'dash-pie-slice active'
                  : isDimmed
                    ? 'dash-pie-slice dimmed'
                    : 'dash-pie-slice'
                const showSliceLabel =
                  sliceLabels && row.percent >= MIN_LABEL_PERCENT
                const labelPos = showSliceLabel
                  ? pieLabelCoords(row.offset, row.percent, visible.length === 1)
                  : null
                return (
                  <g
                    key={row.label}
                    className={sliceClass}
                    fill={row.color}
                    onPointerEnter={() => setActive(row.label)}
                    onClick={() =>
                      setActive((cur) => (cur === row.label ? null : row.label))
                    }
                  >
                    <title>{`${row.label} · ${format(row.value)} · ${row.percent.toFixed(1)}%`}</title>
                    {visible.length === 1 ? (
                      <circle cx="60" cy="60" r="60" />
                    ) : (
                      <path
                        d={`M60 60 L${piePoint(row.offset)} A60 60 0 ${row.percent > 50 ? 1 : 0} 1 ${end} Z`}
                        stroke="var(--admin-card)"
                        strokeWidth={1.6}
                        strokeLinejoin="round"
                      />
                    )}
                    {labelPos && (
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className={
                          row.percent < 8.5
                            ? 'dash-pie-label compact'
                            : 'dash-pie-label'
                        }
                      >
                        {`${row.percent.toFixed(1)}%`}
                      </text>
                    )}
                  </g>
                )
              })
            : visible.map((row) => (
                <circle
                  key={row.label}
                  cx="60"
                  cy="60"
                  r="49"
                  pathLength="100"
                  fill="none"
                  stroke={row.color}
                  strokeWidth={row.label === active ? 16 : 13}
                  strokeDasharray={`${row.percent} ${100 - row.percent}`}
                  strokeDashoffset={-row.offset}
                  transform="rotate(-90 60 60)"
                  onPointerEnter={() => setActive(row.label)}
                  onClick={() => setActive(row.label)}
                >
                  <title>{`${row.label} · ${format(row.value)} · ${row.percent.toFixed(1)}%`}</title>
                </circle>
              ))}
        </svg>
        {!pie && (
          <div className="dash-ring-center">
            <small>{totalLabel}</small>
            <strong>{format(total)}</strong>
          </div>
        )}
        {selected && (
          <output className="dash-ring-tip" aria-live="polite">
            <i
              style={{ backgroundColor: selected.color }}
              aria-hidden="true"
            />
            <span className="dash-ring-tip-label">{selected.label}</span>
            <strong>{format(selected.value)}</strong>
            <small>{selected.percent.toFixed(1)}%</small>
          </output>
        )}
      </div>
      <ul className={compactLegend ? 'dash-legend compact' : 'dash-legend'}>
        {segments.map((row) => {
          const isActive = row.label === active
          return (
            <li
              key={row.label}
              className={isActive ? 'active' : undefined}
              tabIndex={0}
              onFocus={() => setActive(row.label)}
              onPointerEnter={() => setActive(row.label)}
              onClick={() =>
                setActive((cur) => (cur === row.label ? null : row.label))
              }
            >
              <i style={{ backgroundColor: row.color }} aria-hidden="true" />
              <span>{row.label}</span>
              {!compactLegend && (
                <>
                  <strong>{format(row.value)}</strong>
                  <small>{row.percent.toFixed(1)}%</small>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
