import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import {
  fetchAdminPurchaseUnits, fetchAdminSupplierList, recordAdminPurchase,
} from '../services/adminPurchasingService.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  computePurchaseDraftTotals, PURCHASING_LIMITS,
  type AdminPurchaseUnitOption, type AdminSupplierRow,
} from '../utils/adminPurchasingModel.ts'
import { addCalendarDays, formatManilaDateLabel, getManilaToday } from '../utils/businessDates.ts'
import { newBatchNumber, preparePurchase, selectedCaseRows, type RecordPurchaseRequest } from '../utils/quickPurchase.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import SupplierPriceList from './SupplierPriceList.tsx'
import { supplierPriceLabel } from '../utils/supplierPrices.ts'
import './newPurchase.css'

type Row = {
  unit: AdminPurchaseUnitOption
  cases: string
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

export default function AdminNewPurchase({ priceList = false }: { priceList?: boolean }) {
  const { admin } = useAdminOutletContext()
  return <PurchaseForm key={admin.id + (priceList ? '-prices' : '-new')} priceList={priceList} />
}

function PurchaseForm({ priceList }: { priceList: boolean }) {
  const { refreshOperationsSummary, onAuthErrorRecheck } = useAdminOutletContext()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const initialSupplier = params.get('supplier')
  const [suppliers, setSuppliers] = useState<AdminSupplierRow[]>([])
  const [productsLoading, setProductsLoading] = useState(false)
  const [productsError, setProductsError] = useState(false)
  const [reload, setReload] = useState(0)
  const [supplierId, setSupplierId] = useState(initialSupplier ?? '')
  const [reference, setReference] = useState('')
  const [expected, setExpected] = useState('')
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [search, setSearch] = useState('')
  const [received, setReceived] = useState(false)
  const [managing, setManaging] = useState(false)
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
    void allPages(async offset => {
      const page = await fetchAdminSupplierList({ status: 'active', limit: 100, offset })
      return { rows: page.suppliers, total: page.total_count, limit: page.limit }
    }).then(list => {
      if (!current) return
      setSuppliers(list)
      setSupplierId(id => list.some(s => s.id === id) ? id : '')
      setLoading(false)
    }).catch(err => {
      if (!current) return
      if (err instanceof AdminCatalogInventoryServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setLoadError('Could not load suppliers.')
    })
    return () => { current = false }
  }, [onAuthErrorRecheck])

  useEffect(() => {
    if (!supplierId || loading) return
    let current = true
    setProductsLoading(true)
    setProductsError(false)
    void allPages(async offset => {
      const page = await fetchAdminPurchaseUnits({ supplierId, limit: 100, offset })
      return { rows: page.units, total: page.total_count, limit: page.limit }
    }).then(options => {
      if (!current) return
      setRows(previous => options.map(unit => {
        const old = previous.find(row => row.unit.selling_unit_id === unit.selling_unit_id &&
          row.unit.pieces_per_unit === unit.pieces_per_unit)
        return old ? { ...old, unit } : { unit, cases: '', batchNumber: newBatchNumber(), expirationDate: '' }
      }))
      setProductsLoading(false)
    }).catch(err => {
      if (!current) return
      if (err instanceof AdminCatalogInventoryServiceError && err.classified.requiresAuthRecheck) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setProductsLoading(false)
      setProductsError(true)
    })
    return () => { current = false }
  }, [supplierId, loading, reload, onAuthErrorRecheck])

  const supplier = suppliers.find(s => s.id === supplierId)
  const selected = selectedCaseRows(rows)
  function changeSupplier(id: string) {
    if ((selected.length || reference || expected || notes || received) &&
        !window.confirm('Switch suppliers and clear the current purchase details and quantities?')) return
    setSupplierId(id)
    setProductsLoading(Boolean(id))
    setProductsError(false)
    setRows([])
    setSearch('')
    setReference('')
    setExpected('')
    setNotes('')
    setReceived(false)
  }

  function edit(row: Row, changes: Partial<Row>) {
    const id = row.unit.selling_unit_id
    setRows(list => list.map(item => item.unit.selling_unit_id === id ? { ...item, ...changes } : item))
    setError('')
  }
  function purchaseLine(row: Row) {
    return {
      sellingUnitId: row.unit.selling_unit_id,
      piecesPerUnit: row.unit.pieces_per_unit,
      quantityRaw: row.cases,
      unitCostRaw: row.unit.supplier_cost?.toFixed(2) ?? '',
      batchNumber: row.batchNumber,
      expirationDate: row.expirationDate,
    }
  }
  function reloadPrices() {
    setProductsLoading(true)
    setProductsError(false)
    setError('')
    setReload(n => n + 1)
  }

  const query = search.trim().toLowerCase()
  const visible = rows.filter(row => selected.includes(row) ||
    (productName(row.unit) + ' ' + row.unit.sku).toLowerCase().includes(query))
  const lines = selected.map(purchaseLine)
  const totals = computePurchaseDraftTotals(lines)
  const totalCases = selected.reduce((total, row) => total + Number(row.cases), 0)
  const atLimit = selected.length >= PURCHASING_LIMITS.maxItemsPerPurchase

  async function save() {
    if (busy.current) return
    let request = retry
    if (!request) {
      if (!supplier || !selected.length || productsLoading || productsError) {
        setError('Choose a supplier and enter the cases to purchase.')
        return
      }
      if (selected.some(row => row.unit.supplier_cost == null)) {
        setError('Set missing prices in the supplier price list before ordering.')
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
  if (loading) return <div role="status">Loading suppliers…</div>
  if (!suppliers.length) return <div className="admin-card">Add an active supplier first. <Link to="/admin/suppliers">Manage suppliers</Link></div>

  if (priceList || managing) return <SupplierPriceList
    key={supplierId} supplierId={supplierId} suppliers={suppliers} units={rows.map(row => row.unit)}
    loading={productsLoading} loadError={productsError} onSupplierChange={changeSupplier}
    onReload={reloadPrices} onBack={managing ? () => setManaging(false) : undefined} />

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
        <div className="qp-between">
          <h2>{supplier ? supplier.name + ' products' : 'Products'}</h2>
          {supplier && <button type="button" className="admin-btn" onClick={() => setManaging(true)}>Supplier Price List</button>}
          {rows.length > 0 && <input className="admin-input qp-search" type="search" aria-label="Search products" placeholder="Search product or SKU"
            value={search} onChange={e => setSearch(e.target.value)} maxLength={200}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />}
        </div>
        {!supplier && <p>Select a supplier to see its products.</p>}
        {supplier && productsLoading && <p role="status">Loading products…</p>}
        {supplier && productsError && <p role="alert">Could not load products.{' '}
          <button type="button" className="admin-btn" onClick={() => setReload(n => n + 1)}>Try again</button></p>}
        {supplier && !productsLoading && !productsError && !rows.length &&
          <p role="status">No active cases for this supplier. Check <Link to="/admin/suppliers">Brands supplied</Link> and product availability.</p>}
        {rows.length > 0 && <p>Enter the number of cases you want. Leave the others at zero.</p>}
        {rows.some(row => row.unit.supplier_cost == null) && <p role="status">Add missing prices in the supplier price list to enable those cases.</p>}
        {query && rows.length > 0 && visible.length === selected.length && <p role="status">No other products match your search.</p>}
        {atLimit && <p role="status">Up to {PURCHASING_LIMITS.maxItemsPerPurchase} products per purchase.</p>}
        {visible.map(row => {
          const id = row.unit.selling_unit_id
          const name = productName(row.unit)
          const unpriced = row.unit.supplier_cost == null
          const quantity = Number(row.cases)
          const included = selected.includes(row)
          const line = purchaseLine(row)
          const subtotal = computePurchaseDraftTotals([line])
          const max = Math.floor(PURCHASING_LIMITS.maxPiecesPerLine / row.unit.pieces_per_unit)
          const setQuantity = (cases: string) => edit(row, { cases })
          return <div key={id} className={'qp-line' + (included ? ' qp-selected' : '')}>
            <div className="qp-item">
              <strong>{name}</strong>
              <small>{row.unit.sku} · {row.unit.pieces_per_unit} pcs/case</small>
            </div>
            <div className="qp-quantity">
              <label htmlFor={'cases-' + id}>Cases</label>
              <div className="qp-stepper">
                <button type="button" aria-label={'Decrease cases for ' + name} disabled={quantity <= 0}
                  onClick={() => setQuantity(String(Math.max(0, quantity - 1)))}>−</button>
                <input id={'cases-' + id} aria-label={'Cases for ' + name} type="number" inputMode="numeric"
                  placeholder="0" min="0" max={max} step="1" value={row.cases} disabled={(unpriced || atLimit) && !included}
                  onFocus={e => e.target.select()} onChange={e => setQuantity(e.target.value)} />
                <button type="button" aria-label={'Increase cases for ' + name} disabled={unpriced || (!included && atLimit) || quantity >= max}
                  onClick={() => setQuantity(String(quantity + 1))}>+</button>
              </div>
            </div>
            <div className="qp-item qp-case-price">
              <span>Cost per case</span>
              <strong>{row.unit.supplier_cost == null ? '—' : formatPhpCurrency(row.unit.supplier_cost)}</strong>
              <small className={row.unit.price_source === 'demo' ? 'qp-demo' : ''}>{supplierPriceLabel(row.unit)}</small>
            </div>
            <div className="qp-subtotal">Subtotal<strong>{subtotal.hasInvalidLine ? '—' : formatPhpCurrency(subtotal.totalCost)}</strong></div>
            {received && included && <div className="qp-lot">
              <label>Expiration date<input className="admin-input" required type="date" min={addCalendarDays(today, 1)} value={row.expirationDate} onChange={e => edit(row, { expirationDate: e.target.value })} /></label>
              <label>Batch number<input className="admin-input" required maxLength={120} value={row.batchNumber} onChange={e => edit(row, { batchNumber: e.target.value })} /></label>
            </div>}
          </div>
        })}
      </section>
      <section className="admin-card">
        <div className="qp-between">
          <h2>Total Purchase Amount</h2>
          <strong className="qp-total" aria-live="polite">{totals.hasInvalidLine ? '—' : formatPhpCurrency(totals.totalCost)}</strong>
        </div>
        <p aria-live="polite">{selected.length} {selected.length === 1 ? 'product' : 'products'} · {totalCases.toLocaleString('en-US')} {totalCases === 1 ? 'case' : 'cases'}</p>
        {selected.some(row => row.unit.price_source === 'demo') &&
          <p role="status">This total includes demo prices based on 80% of the original selling price.</p>}
        <label className="qp-check"><input type="checkbox" checked={received} onChange={e => setReceived(e.target.checked)} />
          Products have already been received
        </label>
        <p>{received
          ? 'Only include inspected and accepted cases, with one batch per product. Saving adds ' + (totals.hasInvalidLine ? 'these cases' : totals.totalPieces.toLocaleString('en-US') + ' pieces') + ' to stock.'
          : 'Save an order you placed with the supplier as Pending. Use Receive for partial deliveries or multiple batches.'}</p>
      </section>
    </fieldset>
    {error && <div role="alert">{error}{' '}
      {!retry && !saving && supplier && <button type="button" className="admin-btn" onClick={reloadPrices}>Reload Prices</button>}
    </div>}
    <div className="qp-actions">
      {!saving && !retry && <Link className="admin-btn" to="/admin/purchasing">Cancel</Link>}
      <button className="admin-btn admin-btn-primary" disabled={saving || (!retry && (!supplier || !selected.length || productsLoading || productsError))} type="submit">
        {saving ? 'Saving…' : retry ? 'Retry Save' : 'Save Purchase'}
      </button>
    </div>
  </form>
}
