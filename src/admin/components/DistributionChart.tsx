import { useState } from 'react'

export type DistributionRow = { label: string; value: number; color?: string }

const colors = ['#3477cb', '#09877f', '#b67b29', '#8268b0', '#c05d73', '#558651', '#547594', '#aa6854']

function segmentsFor(rows: DistributionRow[], total: number) {
  let offset = 0
  return rows.map((row, index) => {
    const percent = 100 * row.value / total
    const segment = { ...row, percent, offset, color: row.color ?? colors[index % colors.length] }
    offset += percent
    return segment
  })
}

export default function DistributionChart({ rows, totalLabel, format, empty, pie = false }: {
  pie?: boolean
  rows: DistributionRow[]
  totalLabel: string
  format: (value: number) => string
  empty: string
}) {
  const [active, setActive] = useState<string | null>(null)
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  if (total === 0) return <p className="admin-state-box">{empty}</p>
  const segments = segmentsFor(rows, total)
  const selected = segments.find(row => row.label === active)
  return (
    <div className="dash-distribution" onMouseLeave={() => setActive(null)} onBlur={() => setActive(null)}>
      <div className="dash-ring">
        <svg viewBox="0 0 120 120" aria-label={totalLabel} role="img">
          {segments.filter(row => row.value > 0).map(row => (
            <circle key={row.label} cx="60" cy="60" r={pie ? 27 : 49} pathLength="100"
              fill="none" stroke={row.color} strokeWidth={pie ? 54 : row.label === active ? 16 : 13}
              strokeDasharray={`${row.percent} ${100 - row.percent}`}
              strokeDashoffset={-row.offset} transform="rotate(-90 60 60)"
              onPointerEnter={() => setActive(row.label)} onClick={() => setActive(row.label)}>
              <title>{`${row.label} · ${format(row.value)} · ${row.percent.toFixed(1)}%`}</title>
            </circle>
          ))}
        </svg>
        {!pie && <div className="dash-ring-center"><small>{totalLabel}</small><strong>{format(total)}</strong></div>}
      </div>
      <ul className="dash-legend">
        {segments.map(row => (
          <li key={row.label} tabIndex={0} onFocus={() => setActive(row.label)}
            onPointerEnter={() => setActive(row.label)} onClick={() => setActive(row.label)}>
            <i style={{ backgroundColor: row.color }} aria-hidden="true" />
            <span>{row.label}</span><strong>{format(row.value)}</strong><small>{row.percent.toFixed(1)}%</small>
          </li>
        ))}
      </ul>
      {selected && <output className="dash-ring-tip">{selected.label} · {format(selected.value)} · {selected.percent.toFixed(1)}%</output>}
    </div>
  )
}
