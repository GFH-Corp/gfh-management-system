import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminSupplierListResponse, AdminSupplierRow } from '../utils/adminPurchasingModel.ts'
import { MANILA_TIMEZONE, formatManilaDateTime } from '../utils/businessDates.ts'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './supplierDirectory.css'

const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'short', year: 'numeric', timeZone: MANILA_TIMEZONE,
})

type Actions = {
  onEdit: (row: AdminSupplierRow) => void
  onToggle: (row: AdminSupplierRow) => void
}

function SupplierStatus({ active }: { active: boolean }) {
  return <AdminStatusPill label={active ? 'Active' : 'Archived'} tone={active ? 'success' : 'neutral'} />
}

function Star({ fill }: { fill: number }) {
  return (
    <span className="supplier-star" aria-hidden="true">
      <span style={{ width: Math.min(100, Math.max(0, fill * 100)) + '%' }} />
    </span>
  )
}

const stars = [1, 2, 3, 4, 5]

function SupplierRating({ row }: { row: AdminSupplierRow }) {
  const score = row.rating
  if (score == null) return <span className="supplier-unrated">Not rated</span>
  return (
    <span className="supplier-rating" role="img"
      aria-label={(row.rating_is_demo ? 'Demo rating ' : 'Rating ') + score + ' out of 5'}>
      {stars.map(n => <Star key={n} fill={score - n + 1} />)}
      <strong>{score.toFixed(1)}</strong>
      {row.rating_is_demo && <small>Demo</small>}
    </span>
  )
}

export function SupplierRatingInput({ value, demo, onChange, disabled }: {
  value: number | null
  demo: boolean
  onChange: (next: number | null) => void
  disabled: boolean
}) {
  return (
    <div className="wf-field full" role="group" aria-label="Supplier rating">
      <span>Rating (optional)</span>
      <div className="supplier-rating-input">
        {stars.map(n => (
          <button type="button" key={n} disabled={disabled} aria-label={n === 1 ? '1 star' : n + ' stars'}
            aria-pressed={value === n} onClick={() => onChange(n)}>
            <Star fill={(value ?? 0) - n + 1} />
          </button>
        ))}
        <span aria-live="polite">{value === null ? 'Not rated' : value.toFixed(1) + (demo ? ' · Demo' : ' / 5')}</span>
        {value !== null && <button type="button" disabled={disabled} onClick={() => onChange(null)}>Clear</button>}
      </div>
    </div>
  )
}

function SupplierDetails({ row, brands, onClose, onEdit, onToggle }: Actions & {
  row: AdminSupplierRow
  brands: string[]
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="supplier-details"
      aria-labelledby="supplier-name"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="supplier-details-body">
        <div className="supplier-card-row">
          <SupplierStatus active={row.is_active} />
          <button type="button" className="admin-btn" aria-label="Close supplier details" onClick={onClose}>×</button>
        </div>
        <h2 id="supplier-name">{row.name}</h2>
        <SupplierRating row={row} />
        <dl>
          <dt>Contact person</dt><dd>{row.contact_person || '—'}</dd>
          <dt>Phone</dt><dd>{row.phone || '—'}</dd>
          <dt>Email</dt><dd>{row.email || '—'}</dd>
          <dt>Address</dt><dd>{row.address || '—'}</dd>
          <dt>Active brands</dt><dd>{brands.join(', ') || '—'}</dd>
          <dt>Purchase orders</dt><dd>{row.purchase_count} total · {row.open_purchase_count} open</dd>
          <dt>Added</dt><dd>{formatManilaDateTime(row.created_at)}</dd>
          {row.notes && <><dt>Notes</dt><dd>{row.notes}</dd></>}
        </dl>
        <div className="supplier-actions">
          {row.is_active && <>
            <Link to={'/admin/purchasing/new?supplier=' + row.id} className="admin-btn admin-btn-primary">New Purchase</Link>
            <Link to={'/admin/suppliers/prices?supplier=' + row.id} className="admin-btn">Prices</Link>
          </>}
          <Link to={'/admin/purchasing?supplier=' + row.id} className="admin-btn">Purchases</Link>
          <button type="button" className="admin-btn" onClick={() => {
            onClose()
            onEdit(row)
          }}>Edit</button>
          <button type="button" className="admin-btn" onClick={() => {
            onClose()
            onToggle(row)
          }}>{row.is_active ? 'Archive' : 'Restore'}</button>
        </div>
      </div>
    </dialog>
  )
}

export function SupplierDirectory({ result, loading, error, onRetry, onPageChange, onEdit, onToggle }: Actions & {
  result: AdminSupplierListResponse | null
  loading: boolean
  error: string
  onRetry: () => void
  onPageChange: (offset: number) => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)

  if (error) return (
    <div className="adm64-error-box" role="alert">
      <h3>Unable to load suppliers</h3>
      <p>{error}</p>
      <button type="button" className="admin-btn admin-btn-primary" onClick={onRetry}>Retry</button>
    </div>
  )
  if (loading) return <div className="adm64-empty" role="status">Loading suppliers…</div>
  if (!result?.suppliers.length) return (
    <div className="adm64-empty" role="status">
      <h3>No suppliers found</h3>
      <p>Add a supplier or adjust your filters.</p>
    </div>
  )

  const { suppliers, brand_options = [], total_count, offset, limit } = result
  const end = offset + suppliers.length
  const selected = suppliers.find(row => row.id === selectedId)
  const activeBrands = (row: AdminSupplierRow) => brand_options
    .filter(brand => brand.is_active && row.brand_ids?.includes(brand.id))
    .map(brand => brand.name)

  return (
    <div className="supplier-directory">
      <div className="supplier-grid">
        {suppliers.map(row => {
          const brands = activeBrands(row)
          const added = new Date(row.created_at)
          return (
            <button
              type="button"
              className="supplier-card"
              key={row.id}
              aria-haspopup="dialog"
              onClick={() => setSelectedId(row.id)}
            >
              <span className="supplier-card-row">
                <span className="supplier-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 21V8l9-5 9 5v13H3ZM7 21V11h10v10M7 14h10M7 17h10" />
                  </svg>
                </span>
                <SupplierStatus active={row.is_active} />
              </span>
              <strong className="supplier-name">{row.name}</strong>
              <span className="supplier-subtitle">{row.address || (brands.length ? 'Brands · ' + brands.join(', ') : row.email || 'No address')}</span>
              <span className="supplier-metrics">
                <span>Purchase orders<strong>{row.purchase_count}</strong></span>
                <span>Open orders<strong>{row.open_purchase_count}</strong></span>
                <span>Active brands<strong>{row.brand_ids && result.brand_options ? brands.length : '—'}</strong></span>
                <span>Added<strong>{Number.isNaN(added.getTime()) ? '—' : monthYear.format(added)}</strong></span>
              </span>
              <span className="supplier-card-row supplier-footer">
                <SupplierRating row={row} />
                <span className="supplier-contact">{row.contact_person || row.phone || 'View details'}<span aria-hidden="true"> ›</span></span>
              </span>
            </button>
          )
        })}
      </div>
      {total_count > limit && (
        <div className="adm64-pagination">
          <span>Showing {offset + 1}–{end} of {total_count}</span>
          <div className="supplier-actions">
            <button type="button" className="admin-btn" disabled={offset === 0}
              onClick={() => onPageChange(Math.max(0, offset - limit))}>Previous</button>
            <button type="button" className="admin-btn" disabled={end >= total_count}
              onClick={() => onPageChange(offset + limit)}>Next</button>
          </div>
        </div>
      )}
      {selected && (
        <SupplierDetails row={selected} brands={activeBrands(selected)} onClose={() => setSelectedId(null)}
          onEdit={onEdit} onToggle={onToggle} />
      )}
    </div>
  )
}
