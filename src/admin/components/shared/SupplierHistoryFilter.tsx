import type { AdminSupplierRow } from '../../../utils/adminPurchasingModel.ts'

export function SupplierHistoryFilter({
  suppliers, value, onChange, showArchived, onShowArchived,
}: {
  suppliers: AdminSupplierRow[]
  value: string
  onChange: (id: string) => void
  showArchived: boolean
  onShowArchived: (show: boolean) => void
}) {
  const archivedSelection = suppliers.some(s => s.id === value && !s.is_active)
  const includeArchived = showArchived || archivedSelection
  return (
    <div className="adm64-filter-field">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span>Supplier</span>
        {suppliers.some(s => !s.is_active) && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={includeArchived}
              onChange={e => {
                onShowArchived(e.target.checked)
                if (!e.target.checked && archivedSelection) onChange('')
              }} />
            <span>Show archived</span>
          </label>
        )}
      </div>
      <select className="adm64-select" aria-label="Supplier" value={value}
        onChange={e => onChange(e.target.value)}>
        <option value="">All suppliers</option>
        {suppliers.filter(s => s.is_active || includeArchived).map(s => (
          <option key={s.id} value={s.id}>{s.name}{!s.is_active && ' (Archived)'}</option>
        ))}
      </select>
    </div>
  )
}
