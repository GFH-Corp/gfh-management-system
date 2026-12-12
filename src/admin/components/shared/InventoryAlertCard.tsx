import type { ReactNode } from 'react'

export function InventoryAlertCard({
  title,
  countText,
  description,
  tone = 'info',
  actionSlot,
}: {
  title: string
  countText: string
  description: string
  tone?: 'info' | 'warning' | 'danger'
  actionSlot?: ReactNode
}) {
  return (
    <div className={`adm64-alert-card ${tone}`}>
      <span
        style={{
          fontSize: 12,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: 'var(--admin-text-muted)',
        }}
      >
        {title}
      </span>
      <strong style={{ fontSize: 22, color: 'var(--admin-text)' }}>
        {countText}
      </strong>
      <p
        style={{
          margin: 0,
          fontSize: 12.5,
          color: 'var(--admin-text-secondary)',
          lineHeight: 1.4,
        }}
      >
        {description}
      </p>
      {actionSlot && <div style={{ marginTop: 4 }}>{actionSlot}</div>}
    </div>
  )
}
