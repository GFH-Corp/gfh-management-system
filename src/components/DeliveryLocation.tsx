import { useEffect, useState } from 'react'
import { fetchRates } from '../services/deliveryRates.ts'
import { matchArea, provinceName, requiresHandoff } from '../utils/deliveryArea.ts'
import type { DeliveryRate } from '../utils/deliveryArea.ts'
import './deliveryLocation.css'

export function useDeliveryLocation(
  owner: string | null, province = '', city = '', barangay = ''
) {
  const [rows, setRows] = useState<DeliveryRate[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [revision, setRevision] = useState(0)
  const reload = () => { setBusy(true); setRevision(n => n + 1) }
  useEffect(() => {
    if (!owner) return
    let active = true
    setBusy(true)
    setError('')
    fetchRates().then(data => {
      if (active) setRows(data)
    }).catch(() => {
      if (active) {
        setRows([])
        setError('Delivery rates are unavailable.')
      }
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [owner, revision])
  const choices = busy || !owner ? [] : rows.filter(r => r.enabled)
  const match = matchArea(choices, province, city, barangay)
  return { ...match, cities: [...new Set(choices.map(r => r.city))], busy, error, reload,
    unmatched: Boolean((province && province.trim().toLowerCase() !== provinceName.toLowerCase()) ||
      (city && !match.city) || (barangay && !match.rate)) }
}

export function DeliveryLocation({ location, disabled, change }: {
  location: ReturnType<typeof useDeliveryLocation>
  disabled: boolean
  change: (province: string, city: string, barangay: string) => void
}) {
  const { busy, error, cities, options, city, rate, unmatched, reload } = location
  if (busy) return <p className="gfh-location-status" role="status">Loading delivery areas…</p>
  if (error || !cities.length) return (
    <div className="gfh-location-status" role="alert">
      {error || 'Delivery is unavailable. Store pickup is free.'}{' '}
      <button type="button" onClick={reload} disabled={disabled}>Retry</button>
    </div>
  )
  return (
    <div className="gfh-location">
      <label>Province *
        <select value={provinceName} disabled aria-label="Province">
          <option>{provinceName}</option>
        </select>
      </label>
      <label>City / Municipality *
        <select value={city} required disabled={disabled} aria-label="City / Municipality"
          onChange={e => change(provinceName, e.target.value, '')}>
          <option value="">Select city or municipality</option>
          {cities.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>Barangay *
        <select value={rate?.barangay ?? ''} required disabled={disabled || !city} aria-label="Barangay"
          onChange={e => change(provinceName, city, e.target.value)}>
          <option value="">Select barangay</option>
          {options.map(r => <option key={r.code}>{r.barangay}</option>)}
        </select>
      </label>
      {unmatched && <p role="alert">This address does not match an active delivery area. Choose a supported address or use store pickup.</p>}
      {rate && <p role="status">Delivery fee per order <strong>{rate.fee.toLocaleString('en-PH', {style:'currency',currency:'PHP'})}</strong>
        {requiresHandoff(rate.code) && ' · Meet at an agreed mainland handoff point. Enter the meeting point in the street field. Boat transfers are excluded.'}
      </p>}
    </div>
  )
}
