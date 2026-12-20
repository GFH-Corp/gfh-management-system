import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import {
  fetchAdminPurchaseUnits, fetchAdminSupplierList, fetchSupplierCaseCosts, recordAdminPurchase,
} from '../services/adminPurchasingService.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  computePurchaseDraftTotals, PURCHASING_LIMITS,
  type AdminPurchaseUnitOption, type AdminSupplierRow,
} from '../utils/adminPurchasingModel.ts'
import { addCalendarDays, formatManilaDateLabel, getManilaToday } from '../utils/businessDates.ts'
import { newBatchNumber, preparePurchase, type RecordPurchaseRequest } from '../utils/quickPurchase.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import './newPurchase.css'

type Row = {
  unit: AdminPurchaseUnitOption
  cases: string
  cost: string | null
  batchNumber: string
  expirationDate: string
}

async function allPages<T>(fetchPage: (offset: number) => Promise<{ rows: T[]; total: number; limit: number }>) {
  const result: T[] = []
  let offset = 0
  while (true) {
    const { rows, total, limit } = await fetchPage(offset)
    result.push(...rows)
    offset += limit
    if (offset >= total) return result
  }
}

function productName(unit: AdminPurchaseUnitOption) {
  return [unit.brand_name, unit.product_name, unit.variant_name, unit.size_label].filter(Boolean).join(' ')
}

export default function AdminNewPurchase() {
  const { admin } = useAdminOutletContext()
  return <PurchaseForm key={admin.id} />
}

function PurchaseForm() {
  const { refreshOperationsSummary, onAuthErrorRecheck } = useAdminOutletContext()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const initialSupplier = params.get('supplier')
  const [suppliers, setSuppliers] = useState<AdminSupplierRow[]>([])
  const [units, setUnits] = useState<AdminPurchaseUnitOption[]>([])
  const [supplierId, setSupplierId] = useState(initialSupplier ?? '')
  const [reference, setReference] = useState('')
  const [expected, setExpected] = useState('')
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState('')
  const [received, setReceived] = useState(false)
  const [costs, setCosts] = useState<Record<string, string>>({})
  const [costError, setCostError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState<RecordPurchaseRequest | null>(null)
  const alive = useRef(false)
  const busy = useRef(false)
  const today = getManilaToday()

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    let current = true
    void Promise.all([
      allPages(async offset => {
        const page = await fetchAdminSupplierList({ status: 'active', limit: 100, offset })
        return { rows: page.suppliers, total: page.total_count, limit: page.limit }
      }),
      allPages(async offset => {
        const page = await fetchAdminPurchaseUnits({ limit: 100, offset })
        return { rows: page.units, total: page.total_count, limit: page.limit }
      }),
    ]).then(([list, options]) => {
      if (!current) return
      setSuppliers(list)
      setUnits(options.filter(unit => unit.unit_name === 'case'))
      setSupplierId(id => list.some(s => s.id === id) ? id : '')
      setLoading(false)
    }).catch(err => {
      if (!current) return
      if (err instanceof AdminCatalogInventoryServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setLoadError('Could not load suppliers and products.')
    })
    return () => { current = false }
  }, [onAuthErrorRecheck])

  useEffect(() => {
    if (!supplierId || loading) return
    let current = true
    void fetchSupplierCaseCosts(supplierId).then(result => {
      if (current) setCosts(result)
    }).catch(err => {
      if (!current) return
      if (err instanceof AdminCatalogInventoryServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setCostError(true)
    })
    return () => { current = false }
  }, [supplierId, loading, onAuthErrorRecheck])

  function changeSupplier(id: string) {
    setSupplierId(id)
    setCosts({})
    setCostError(false)
    setRows(list => list.map(row => ({ ...row, cost: null })))
  }

  const available = units.filter(unit =>
    !rows.some(row => row.unit.selling_unit_id === unit.selling_unit_id) &&
    (productName(unit) + ' ' + unit.sku).toLowerCase().includes(search.trim().toLowerCase())
  )
  const chosen = available.find(unit => unit.selling_unit_id === selected) ??
    (available.length === 1 && search.trim() ? available[0] : undefined)
  function addProduct() {
    if (!chosen) return
    setRows([...rows, { unit: chosen, cases: '1', cost: null, batchNumber: newBatchNumber(), expirationDate: '' }])
    setSearch('')
    setSelected('')
    setError('')
  }
  function edit(index: number, changes: Partial<Row>) {
    setRows(list => list.map((row, i) => i === index ? { ...row, ...changes } : row))
  }
  const lines = rows.map(row => ({
    sellingUnitId: row.unit.selling_unit_id,
    piecesPerUnit: row.unit.pieces_per_unit,
    quantityRaw: row.cases,
    unitCostRaw: row.cost ?? costs[row.unit.selling_unit_id] ?? '',
    batchNumber: row.batchNumber,
    expirationDate: row.expirationDate,
  }))
  const totals = computePurchaseDraftTotals(lines)

  async function save() {
    if (busy.current) return
    let request = retry
    if (!request) {
      if (chosen && rows.length < PURCHASING_LIMITS.maxItemsPerPurchase) {
        setError('Click Add Product or clear your selection before saving.')
        return
      }
      const result = preparePurchase({
        supplierId, supplierReference: reference, expectedDeliveryDate: expected,
        notes, manilaToday: getManilaToday(), received, lines,
      })
      if (!result.ok) {
        setError(result.message)
        return
      }
      request = result.request
    }
    busy.current = true
    setSaving(true)
    setError('')
    try {
      const id = await recordAdminPurchase(request)
      if (!alive.current) return
      void refreshOperationsSummary()
      navigate('/admin/purchasing/' + id, { replace: true })
    } catch (err) {
      if (!alive.current) return
      busy.current = false
      setSaving(false)
      const reason = err instanceof AdminCatalogInventoryServiceError ? err.classified : null
      if (reason?.requiresAuthRecheck) void onAuthErrorRecheck(getAdminAuthErrorReason(reason.code))
      if (!reason || reason.isUncertain) {
        setRetry(request)
        setError('Save could not be confirmed. Retry here to check the same purchase without duplicating it.')
      } else {
        setRetry(null)
        setError(reason.userMessage)
      }
    }
  }

  if (loadError) return <div className="admin-card" role="alert">{loadError}{' '}
    <button className="admin-btn" onClick={() => window.location.reload()}>Try again</button></div>
  if (loading) return <div role="status">Loading suppliers and products…</div>
  if (!suppliers.length) return <div className="admin-card">Add an active supplier first. <Link to="/admin/suppliers">Manage suppliers</Link></div>
  if (!units.length) return <div className="admin-card">Add an active product case first. <Link to="/admin/products">Manage products</Link></div>

  return <form className="quick-purchase" onSubmit={e => { e.preventDefault(); void save() }}>
    <div className="qp-between">
      <h1 className="admin-page-title">New Purchase</h1>
      <span>Purchase date · {formatManilaDateLabel(today)}</span>
    </div>
    <fieldset disabled={saving || !!retry} onChange={() => setError('')}>
      <section className="admin-card">
        <label>Supplier
          <select className="admin-select" required value={supplierId} onChange={e => changeSupplier(e.target.value)}>
            <option value="">Select a supplier</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <details>
          <summary>More details (optional)</summary>
          <div className="qp-options">
            <label>Supplier reference<input className="admin-input" maxLength={120} value={reference} onChange={e => setReference(e.target.value)} /></label>
            {!received && <label>Expected delivery<input className="admin-input" type="date" min={today} value={expected} onChange={e => setExpected(e.target.value)} /></label>}
            <label>Notes<input className="admin-input" maxLength={3000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
          </div>
        </details>
      </section>
      <section className="admin-card">
        <h2>Products</h2>
        <div className="qp-picker">
          <input className="admin-input" type="search" aria-label="Search products" placeholder="Search product or SKU"
            value={search} onChange={e => { setSearch(e.target.value); setSelected('') }}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />
          <select aria-label="Product" className="admin-select" value={chosen?.selling_unit_id ?? ''} onChange={e => { setSelected(e.target.value); if (!e.target.value) setSearch('') }}>
            <option value="">{available.length ? 'Select a product' : 'No matching products'}</option>
            {available.map(unit => <option key={unit.selling_unit_id} value={unit.selling_unit_id}>
              {productName(unit)} · {unit.pieces_per_unit} pcs/case · {unit.sku}
            </option>)}
          </select>
          <button type="button" className="admin-btn" disabled={!chosen || rows.length >= PURCHASING_LIMITS.maxItemsPerPurchase}
            onClick={addProduct}>+ Add Product</button>
        </div>
        {costError && <p role="status">Previous costs unavailable. Enter the cost per case.</p>}
        {rows.map((row, i) => {
          const id = row.unit.selling_unit_id
          const subtotal = computePurchaseDraftTotals([lines[i]])
          return <div key={id} className="qp-line">
            <div className="qp-item">
              <strong>{productName(row.unit)}</strong>
              <small>{row.unit.sku} · {row.unit.pieces_per_unit} pcs/case</small>
              <button type="button" onClick={() => setRows(rows.filter(r => r !== row))}>Remove</button>
            </div>
            <label>Cases
              <input className="admin-input" required type="number" step="1" min="1" value={row.cases} onChange={e => edit(i, { cases: e.target.value })} />
            </label>
            <label>Cost per case (₱)
              <input className="admin-input" required inputMode="decimal" placeholder="0.00" value={lines[i].unitCostRaw} onChange={e => edit(i, { cost: e.target.value })} />
              {row.cost === null && costs[id] && <small>Last delivery</small>}
            </label>
            <div className="qp-subtotal">Subtotal<strong>{subtotal.hasInvalidLine ? '—' : formatPhpCurrency(subtotal.totalCost)}</strong></div>
            {received && <div className="qp-lot">
              <label>Expiration date<input className="admin-input" required type="date" min={addCalendarDays(today, 1)} value={row.expirationDate} onChange={e => edit(i, { expirationDate: e.target.value })} /></label>
              <label>Batch number<input className="admin-input" required maxLength={120} value={row.batchNumber} onChange={e => edit(i, { batchNumber: e.target.value })} /></label>
            </div>}
          </div>
        })}
      </section>
      <section className="admin-card">
        <div className="qp-between">
          <h2>Total Purchase Amount</h2>
          <strong className="qp-total" aria-live="polite">{totals.hasInvalidLine ? '—' : formatPhpCurrency(totals.totalCost)}</strong>
        </div>
        <label className="qp-check"><input type="checkbox" checked={received} onChange={e => setReceived(e.target.checked)} />
          Products have already been received
        </label>
        <p>{received
          ? 'Only include inspected and accepted cases, with one batch per product. Saving adds ' + (totals.hasInvalidLine ? 'these cases' : totals.totalPieces.toLocaleString('en-US') + ' pieces') + ' to stock.'
          : 'Save an order you placed with the supplier as Pending. Use Receive for partial deliveries or multiple batches.'}</p>
      </section>
    </fieldset>
    {error && <div role="alert">{error}</div>}
    <div className="qp-actions">
      {!saving && !retry && <Link className="admin-btn" to="/admin/purchasing">Cancel</Link>}
      <button className="admin-btn admin-btn-primary" disabled={saving} type="submit">
        {saving ? 'Saving…' : retry ? 'Retry Save' : 'Save Purchase'}
      </button>
    </div>
  </form>
}
