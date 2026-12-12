export type AdminPillTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

export function AdminStatusPill({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: AdminPillTone
}) {
  return <span className={`adm64-pill ${tone}`}>{label}</span>
}
