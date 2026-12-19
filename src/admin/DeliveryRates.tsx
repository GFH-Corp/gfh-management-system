import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { fetchRates, saveRate } from '../services/deliveryRates.ts'
import { requiresHandoff } from '../utils/deliveryArea.ts'
import type { DeliveryRate } from '../utils/deliveryArea.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import './deliveryRates.css'

const limit = 20
const emptyRate: DeliveryRate = {
  code: '', city: '', barangay: '', fee: 0, revision: 0, enabled: true,
}

export default function DeliveryRates() {
  const [rows, setRows] = useState<DeliveryRate[]>([])
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [city, setCity] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(0)
  const [draft, setDraft] = useState<DeliveryRate | null>(null)
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    fetchRates(true).then(data => {
      if (active) setRows(data)
    }).catch(() => {
      if (active) setError('Unable to load delivery rates. Check your admin session and reload.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [refresh])

  useEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal()
    if (!draft) dialog.current?.close()
  }, [draft])

  const cities = [...new Set(rows.map(r => r.city))]
  const search = query.trim().toLowerCase()
  const filtered = rows.filter(r =>
    (!city || r.city === city) &&
    (status === 'all' || r.enabled === (status === 'active')) &&
    [r.barangay, r.city, r.code].some(v => v.toLowerCase().includes(search))
  )
  const last = Math.max(0, Math.ceil(filtered.length / limit) - 1)
  const start = Math.min(page, last) * limit
  const visible = filtered.slice(start, start + limit)

  function edit(row: DeliveryRate) {
    setDraft(row)
    setAmount(row.revision ? row.fee.toFixed(2) : '')
    setMessage('')
    setError('')
  }
  function close() {
    if (!saving) {
      setDraft(null)
      setError('')
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || saving) return
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount.trim())) {
      setError('Enter a non-negative fee with at most two decimal places.')
      return
    }
    const row = { ...draft, barangay: draft.barangay.trim(), fee: Number(amount) }
    if (!row.barangay || !row.city || !/^\d{10}$/.test(row.code) ||
        !rows.some(r => r.city === row.city && r.code.slice(0,7) === row.code.slice(0,7))) {
      setError('Enter the barangay name and its 10-digit PSGC code for this city or municipality.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await saveRate(row)
      setDraft(null)
      setMessage(row.barangay + ', ' + row.city + ' · ' + (row.enabled ? formatPhpCurrency(row.fee) + ' per order' : 'Delivery disabled'))
      setRefresh(n => n + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save. Reload and try again.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="admin-container gfh-rates">
      <section className="admin-card">
        <div className="gfh-rates-row">
          <div>
            <h1 className="admin-page-title">Delivery Rates</h1>
            <span>Silay City dispatch · Negros Occidental and Bacolod City</span>
          </div>
          <div className="gfh-rates-buttons">
            <button type="button" className="admin-btn" disabled={loading} onClick={() => { setMessage(''); setRefresh(n => n + 1) }}>Reload</button>
            <button type="button" className="admin-btn admin-btn-primary" disabled={loading || !rows.length}
              onClick={() => edit({ ...emptyRate, city })}>Add barangay</button>
          </div>
        </div>
        <div className="gfh-rates-filters">
          <label>Search
            <input className="admin-input" type="search" placeholder="Barangay, city or PSGC code"
              value={query} onChange={e => { setQuery(e.target.value); setPage(0) }} />
          </label>
          <label>City / Municipality
            <select className="admin-input" value={city} onChange={e => { setCity(e.target.value); setPage(0) }}>
              <option value="">All locations</option>
              {cities.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>Status
            <select className="admin-input" value={status} onChange={e => { setStatus(e.target.value); setPage(0) }}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
        </div>
        {message && <p role="status">{message}</p>}
        {error && !draft && <p role="alert">{error}</p>}
        {loading ? <p role="status">Loading delivery areas…</p> : (
          <>
            <div className="gfh-rates-table">
              <table>
                <thead><tr><th>Barangay</th><th>City / Municipality</th><th>Fee per order</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {visible.map(r => <tr key={r.code}>
                    <td><strong>{r.barangay}</strong>{requiresHandoff(r.code) && <small> · Mainland handoff</small>}</td>
                    <td>{r.city}</td>
                    <td>{formatPhpCurrency(r.fee)}</td>
                    <td><span className={r.enabled ? 'admin-badge success' : 'admin-badge neutral'}>{r.enabled ? 'Active' : 'Disabled'}</span></td>
                    <td><button type="button" className="admin-btn" aria-label={'Edit ' + r.barangay + ', ' + r.city}
                      onClick={() => edit(r)}>Edit</button></td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            {!visible.length && <p>No matching areas.</p>}
            <div className="gfh-rates-row">
              <span>{filtered.length ? start + 1 : 0}–{start + visible.length} of {filtered.length} barangays</span>
              <div className="gfh-rates-buttons">
                <button className="admin-btn" disabled={!start} onClick={() => setPage(start / limit - 1)}>Previous</button>
                <button className="admin-btn" disabled={start / limit >= last} onClick={() => setPage(start / limit + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>
      <dialog ref={dialog} aria-labelledby="rate-title" onCancel={e => { e.preventDefault(); close() }}>
        {draft && <form onSubmit={save}>
          <h2 id="rate-title">{draft.revision ? 'Edit delivery rate' : 'Add barangay'}</h2>
          {draft.revision ? <strong>{draft.barangay}, {draft.city}</strong> : <>
            <label>City / Municipality
              <select required className="admin-input" value={draft.city} onChange={e => setDraft({ ...draft, city: e.target.value })}>
                <option value="">Select a location</option>
                {cities.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>Barangay name<input required className="admin-input" maxLength={150} value={draft.barangay} onChange={e => setDraft({ ...draft, barangay: e.target.value })} /></label>
            <label>PSGC code<input required className="admin-input" inputMode="numeric" maxLength={10} value={draft.code} onChange={e => setDraft({ ...draft, code: e.target.value })} /></label>
          </>}
          <label>Fee per order (₱)
            <input className="admin-input" required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
          </label>
          <label className="gfh-rates-buttons">
            <input type="checkbox" checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} />
            Available at checkout
          </label>
          <small>Changes apply to new orders only.</small>
          {error && <p role="alert">{error}</p>}
          <div className="gfh-rates-buttons">
            <button type="button" className="admin-btn" disabled={saving} onClick={close}>Cancel</button>
            <button className="admin-btn admin-btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save rate'}</button>
          </div>
        </form>}
      </dialog>
    </div>
  )
}
