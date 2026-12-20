import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import { saveSupplierPrices } from '../services/adminPurchasingService.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import type { AdminPurchaseUnitOption, AdminSupplierRow } from '../utils/adminPurchasingModel.ts'
import {
  supplierPriceChanges, supplierPriceLabel, type PriceEdit, type SaveSupplierPrices,
} from '../utils/supplierPrices.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'

type Props = {
  supplierId: string
  suppliers: AdminSupplierRow[]
  units: AdminPurchaseUnitOption[]
  loading: boolean
  loadError: boolean
  onSupplierChange: (id: string) => void
  onReload: () => void
  onBack?: () => void
}

export default function SupplierPriceList({
  supplierId, suppliers, units, loading, loadError, onSupplierChange, onReload, onBack,
}: Props) {
  const { onAuthErrorRecheck } = useAdminOutletContext()
  const [edits, setEdits] = useState<Record<string, PriceEdit>>({})
  const [retry, setRetry] = useState<SaveSupplierPrices | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const busy = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  const { changes, error: validationError } = supplierPriceChanges(units, edits)
  const dirty = !!(changes.length || validationError)
  const supplier = suppliers.find(s => s.id === supplierId)
  const demos = units.filter(u => u.price_source === 'demo').length
  const missing = units.filter(u => u.supplier_cost === null).length
  const query = search.trim().toLowerCase()
  const visible = units.filter(u => [u.brand_name, u.product_name, u.variant_name, u.size_label, u.sku]
    .join(' ').toLowerCase().includes(query))

  function edit(id: string, value: PriceEdit) {
    setSaved(false)
    setError('')
    setEdits(current => ({ ...current, [id]: value }))
  }

  function mayDiscard() {
    return !dirty || window.confirm('Discard unsaved supplier price changes?')
  }

  function refresh() {
    if (!mayDiscard()) return
    setEdits({})
    setSaved(false)
    setError('')
    onReload()
  }

  async function save() {
    if (busy.current || !supplier || (!retry && (!changes.length || validationError))) return
    const request = retry ?? {
      p_request_id: crypto.randomUUID(), p_supplier_id: supplier.id, p_prices: changes,
    }
    busy.current = true
    setSaving(true)
    setError('')
    try {
      await saveSupplierPrices(request)
      if (!alive.current) return
      setRetry(null)
      setEdits({})
      setSaved(true)
      onReload()
    } catch (err) {
      if (!alive.current) return
      const reason = err instanceof AdminCatalogInventoryServiceError ? err.classified : null
      if (reason?.requiresAuthRecheck) void onAuthErrorRecheck(getAdminAuthErrorReason(reason.code))
      if (!reason || reason.isUncertain) {
        setRetry(request)
        setError('Save could not be confirmed. Retry the same price update here.')
      } else {
        setRetry(null)
        setError(reason.userMessage)
      }
    } finally {
      busy.current = false
      if (alive.current) setSaving(false)
    }
  }

  const locked = saving || !!retry
  return <form className="quick-purchase" onSubmit={event => { event.preventDefault(); void save() }}>
    <div className="qp-between">
      <h1 className="admin-page-title">Supplier Price List</h1>
      {!locked && (onBack
        ? <button type="button" className="admin-btn" onClick={() => { if (mayDiscard()) onBack() }}>Back to Purchase</button>
        : <Link className="admin-btn" to="/admin/suppliers" onClick={e => { if (!mayDiscard()) e.preventDefault() }}>Suppliers</Link>)}
    </div>
    <fieldset disabled={locked}>
      <section className="admin-card">
        <label>Supplier
          <select className="admin-select" value={supplierId} disabled={!!onBack}
            onChange={e => { if (mayDiscard()) onSupplierChange(e.target.value) }}>
            <option value="">Select a supplier</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <p>Enter the supplier’s price per case. Changes apply to future purchases only.</p>
      </section>
      {supplier && <section className="admin-card">
        <div className="qp-between">
          <h2>{supplier.name}</h2>
          <input className="admin-input qp-search" type="search" aria-label="Search price list"
            placeholder="Search product or SKU" value={search} onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />
        </div>
        {loading ? <p role="status">Loading prices…</p> : loadError
          ? <p role="alert">Could not load prices. <button type="button" className="admin-btn" onClick={refresh}>Try again</button></p>
          : !units.length ? <p>No active cases. Check the assigned brands in <Link to="/admin/suppliers">Suppliers</Link>.</p>
          : <>
            <p>{units.length} case options · {demos} demo · {missing} missing</p>
            {demos > 0 && <p>Demo prices were set once at 80% of the selling price. Replace them when you receive a quote.</p>}
            {!visible.length && <p>No products match your search.</p>}
            {visible.map(unit => {
              const id = unit.selling_unit_id
              const name = [unit.brand_name, unit.product_name, unit.variant_name, unit.size_label].filter(Boolean).join(' ')
              const value = edits[id]?.value ?? unit.supplier_cost?.toFixed(2) ?? ''
              return <div className="qp-line qp-price-row" key={id}>
                <div className="qp-item"><strong>{name}</strong><small>{unit.sku} · {unit.pieces_per_unit} pcs/case</small></div>
                <div className="qp-item">
                  <span>{unit.supplier_cost == null ? '—' : formatPhpCurrency(unit.supplier_cost)}</span>
                  <small className={unit.price_source === 'demo' ? 'qp-demo' : ''}>{supplierPriceLabel(unit)}</small>
                </div>
                <div>
                  <label>Price per case (₱)
                    <input className="admin-input" inputMode="decimal" placeholder="Enter price" value={value}
                      aria-label={'Price per case for ' + name} onChange={e => edit(id, { value: e.target.value })} />
                  </label>
                  {unit.price_source === 'demo' && Number(value) === unit.supplier_cost &&
                    <label className="qp-verify"><input type="checkbox" checked={edits[id]?.confirmDemo ?? false}
                      onChange={e => edit(id, { value, confirmDemo: e.target.checked })} />Supplier confirmed this price</label>}
                </div>
              </div>
            })}
          </>}
      </section>}
    </fieldset>
    {saved && <div role="status">Supplier prices saved.</div>}
    {(error || validationError) && <div role="alert">{error || validationError}</div>}
    {supplier && <div className="qp-between">
      {!locked && !loading && <button type="button" className="admin-btn" onClick={refresh}>Reload Prices</button>}
      <div className="qp-actions">
        {!onBack && !locked && <Link className="admin-btn" to={'/admin/purchasing/new?supplier=' + supplier.id}
          onClick={e => { if (!mayDiscard()) e.preventDefault() }}>New Purchase</Link>}
        <button type="submit" className="admin-btn admin-btn-primary"
          disabled={saving || (!retry && (loading || loadError || !changes.length || !!validationError))}>
          {saving ? 'Saving…' : retry ? 'Retry Save' : changes.length ? 'Save Prices (' + changes.length + ')' : 'Save Prices'}
        </button>
      </div>
    </div>}
  </form>
}
