import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AdminCatalogInventoryServiceError } from '../services/adminCatalogService.ts'
import {
  fetchAdminPurchaseDetail,
  fetchAdminPurchaseSummary,
  fetchAdminPurchaseUnits,
  fetchAdminSupplierList,
  saveAdminPurchase,
} from '../services/adminPurchasingService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  PURCHASING_LIMITS,
  computePurchaseDraftTotals,
  createFrozenPurchaseSubmission,
  hasAllowedPurchaseAction,
  parsePositiveMoneyToCents,
  validatePurchaseDraftForm,
  type AdminPurchaseDetailResponse,
  type AdminPurchaseUnitOption,
  type AdminSupplierRow,
  type FrozenPurchaseSubmission,
} from '../utils/adminPurchasingModel.ts'
import { supplierPriceLabel } from '../utils/supplierPrices.ts'
import { getManilaToday } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'

type DraftLineState = {
  sellingUnitId: string
  productName: string
  brandName: string
  variantName: string
  sizeLabel: string | null
  sku: string
  unitName: 'pack' | 'box' | 'case'
  piecesPerUnit: number
  sellingPriceRef: number
  quantityRaw: string
  unitCostRaw: string
}

function AdminPurchaseEditor() {
  const { purchaseOrderId } = useParams()
  const navigate = useNavigate()
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const isCreateMode = !purchaseOrderId

  const [reservedPurchaseId] = useState(() =>
    globalThis.crypto.randomUUID().toLowerCase()
  )
  const targetPurchaseId = (purchaseOrderId ?? reservedPurchaseId)
    .trim()
    .toLowerCase()

  const [suppliers, setSuppliers] = useState<AdminSupplierRow[]>([])
  const [detail, setDetail] = useState<AdminPurchaseDetailResponse | null>(null)
  const [manilaToday, setManilaToday] = useState(() => getManilaToday())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  // Form fields
  const [supplierId, setSupplierId] = useState('')
  const [supplierReference, setSupplierReference] = useState('')
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DraftLineState[]>([])

  // Wholesale catalog unit search
  const [unitSearchDraft, setUnitSearchDraft] = useState('')
  const [appliedUnitSearch, setAppliedUnitSearch] = useState('')
  const [supplierUnits, setUnitOptions] = useState<AdminPurchaseUnitOption[]>([])
  const unitOptions = supplierUnits.filter(u =>
    [u.sku, u.product_name, u.brand_name, u.variant_name, u.size_label].join(' ').toLowerCase()
      .includes(appliedUnitSearch.toLowerCase())
  )
  const [unitsLoading, setUnitsLoading] = useState(true)
  const [unitsError, setUnitsError] = useState('')

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [uncertainSub, setUncertainSub] =
    useState<FrozenPurchaseSubmission | null>(null)

  const activeAdminRef = useRef<string | null>(admin.id)
  const seqRef = useRef(0)
  const unitsSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const loadEditor = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++seqRef.current
    setLoading(true)
    setLoadError('')

    try {
      const [supRes, sumRes, detailRes] = await Promise.all([
        fetchAdminSupplierList({ status: 'active', limit: 100, offset: 0 }),
        fetchAdminPurchaseSummary(),
        purchaseOrderId
          ? fetchAdminPurchaseDetail(purchaseOrderId)
          : Promise.resolve(null),
      ])

      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }

      setSuppliers(supRes.suppliers)
      setManilaToday(sumRes.today || getManilaToday())
      setDetail(detailRes)

      if (detailRes) {
        setSupplierId(detailRes.order.supplier_id)
        setSupplierReference(detailRes.order.supplier_reference ?? '')
        setExpectedDeliveryDate(detailRes.order.expected_delivery_date ?? '')
        setNotes(detailRes.order.notes ?? '')
        setLines(
          detailRes.items.map((item) => ({
            sellingUnitId: item.selling_unit_id,
            productName: item.product_name,
            brandName: item.brand_name,
            variantName: item.variant_name,
            sizeLabel: item.size_label,
            sku: item.sku,
            unitName: item.unit_name,
            piecesPerUnit: item.pieces_per_unit,
            sellingPriceRef: 0,
            quantityRaw: String(item.quantity),
            unitCostRaw: item.unit_cost.toFixed(2),
          }))
        )
      } else {
        setSupplierId((prev) => prev || supRes.suppliers[0]?.id || '')
      }

      setLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          seqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setLoading(false)
      if (
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load purchase order editor.'
      )
    }
  }, [admin.id, onAuthErrorRecheck, purchaseOrderId])

  const loadUnits = useCallback(async () => {
    const reqAdmin = admin.id
    const reqSeq = ++unitsSeqRef.current
    setUnitsLoading(true)
    setUnitsError('')
    try {
      const all: AdminPurchaseUnitOption[] = []
      let offset = 0
      while (supplierId) {
        const page = await fetchAdminPurchaseUnits({ supplierId, limit: 100, offset })
        all.push(...page.units)
        offset += page.limit
        if (offset >= page.total_count) break
      }
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          unitsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setUnitOptions(all)
      if (supplierId) {
        setLines(previous => previous.map(line => {
          const unit = all.find(u => u.selling_unit_id === line.sellingUnitId)
          return { ...line, unitCostRaw: unit?.supplier_cost?.toFixed(2) ?? '' }
        }))
      }
      setUnitsLoading(false)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          reqAdmin,
          unitsSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setUnitsLoading(false)
      if (
        err instanceof AdminCatalogInventoryServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setUnitsError(
        err instanceof Error
          ? err.message
          : 'Unable to load purchasable wholesale units.'
      )
    }
  }, [admin.id, supplierId, onAuthErrorRecheck])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadEditor()
    })
    return () => {
      active = false
    }
  }, [loadEditor])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadUnits()
    })
    return () => {
      active = false
    }
  }, [loadUnits])

  function handleAddUnit(option: AdminPurchaseUnitOption) {
    setSaveError('')
    if (lines.some((l) => l.sellingUnitId === option.selling_unit_id)) {
      setSaveError(
        `${option.product_name} — ${option.variant_name} (${option.unit_name}) is already in this purchase order.`
      )
      return
    }
    if (lines.length >= PURCHASING_LIMITS.maxItemsPerPurchase) {
      setSaveError(
        `Maximum ${PURCHASING_LIMITS.maxItemsPerPurchase} distinct wholesale units per purchase order.`
      )
      return
    }

    if (option.supplier_cost == null) return
    const cost = option.supplier_cost.toFixed(2)
    setLines((prev) => [
      ...prev,
      {
        sellingUnitId: option.selling_unit_id,
        productName: option.product_name,
        brandName: option.brand_name,
        variantName: option.variant_name,
        sizeLabel: option.size_label,
        sku: option.sku,
        unitName: option.unit_name,
        piecesPerUnit: option.pieces_per_unit,
        sellingPriceRef: option.selling_price,
        quantityRaw: '1',
        unitCostRaw: cost,
      },
    ])
  }

  function handleRemoveLine(sellingUnitId: string) {
    setLines((prev) => prev.filter((l) => l.sellingUnitId !== sellingUnitId))
    if (saveError) setSaveError('')
  }

  function handleUpdateLine(
    sellingUnitId: string,
    patch: Pick<DraftLineState, 'quantityRaw'>
  ) {
    setLines((prev) =>
      prev.map((l) => (l.sellingUnitId === sellingUnitId ? { ...l, ...patch } : l))
    )
    if (saveError) setSaveError('')
  }

  async function executeSaveDraft(submission: FrozenPurchaseSubmission) {
    if (saving) return
    const reqAdmin = admin.id
    setSaving(true)
    setSaveError('')

    try {
      const response = await saveAdminPurchase(submission.payload)
      if (activeAdminRef.current !== reqAdmin) return

      setSaving(false)
      setUncertainSub(null)
      navigate(`/admin/purchasing/${response.purchase.order.id}`, {
        replace: true,
      })
    } catch (err) {
      if (activeAdminRef.current !== reqAdmin) return
      setSaving(false)
      if (err instanceof AdminCatalogInventoryServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          setUncertainSub(null)
          setSaveError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          setUncertainSub(submission)
          setSaveError(c.userMessage)
          return
        }
        setUncertainSub(null)
        setSaveError(c.userMessage)
        if (c.shouldRefresh && !isCreateMode) {
          await loadEditor()
        }
        return
      }

      setUncertainSub(submission)
      setSaveError(
        'Could not confirm whether purchase draft saved. Refresh or retry the exact request.'
      )
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uncertainSub) {
      void executeSaveDraft(uncertainSub)
      return
    }

    if (unitsLoading || unitsError || lines.some(line => !line.unitCostRaw)) {
      setSaveError('Reload the supplier prices and check that all cases have a price.')
      return
    }
    const validated = validatePurchaseDraftForm({
      supplierId,
      supplierReference,
      expectedDeliveryDate,
      notes,
      manilaToday,
      lines: lines.map((l) => ({
        sellingUnitId: l.sellingUnitId,
        piecesPerUnit: l.piecesPerUnit,
        quantityRaw: l.quantityRaw,
        unitCostRaw: l.unitCostRaw,
      })),
    })

    if (!validated.ok) {
      setSaveError(validated.message)
      return
    }

    const frozen = createFrozenPurchaseSubmission({
      ownerId: admin.id,
      purchaseId: targetPurchaseId,
      expectedVersion: detail ? detail.order.row_version : 0,
      data: validated.data,
    })

    void executeSaveDraft(frozen)
  }

  if (loading && !detail && !isCreateMode) {
    return (
      <div className="admin-panel">
        <p style={{ margin: 0, color: 'var(--admin-text-secondary)' }}>
          Loading purchase order draft...
        </p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="admin-panel" role="alert">
        <h2>Unable to load purchase editor</h2>
        <p style={{ color: 'var(--admin-text-secondary)' }}>{loadError}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => void loadEditor()}
          >
            Retry
          </button>
          <Link to="/admin/purchasing" className="admin-btn admin-btn-secondary">
            Back to Purchasing
          </Link>
        </div>
      </div>
    )
  }

  if (detail && !hasAllowedPurchaseAction(detail, 'save_draft')) {
    return (
      <div className="admin-panel" role="alert">
        <h2>Draft Editing Locked</h2>
        <p style={{ color: 'var(--admin-text-secondary)' }}>
          Purchase order <strong className="admin-mono">{detail.order.purchase_order_number}</strong> is currently <strong>{detail.order.status}</strong>. Once ordered, purchase line items and costs are immutable.
        </p>
        <Link
          to={`/admin/purchasing/${detail.order.id}`}
          className="admin-btn admin-btn-primary"
        >
          Go to Purchase Details
        </Link>
      </div>
    )
  }

  const previewTotals = computePurchaseDraftTotals(
    lines.map((l) => ({
      quantityRaw: l.quantityRaw,
      unitCostRaw: l.unitCostRaw,
      piecesPerUnit: l.piecesPerUnit,
    }))
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">
            {isCreateMode
              ? 'New Draft Purchase Order'
              : `Edit Draft ${detail?.order.purchase_order_number ?? ''}`}
          </h1>
          <p className="admin-page-subtitle">
            Saving a draft does not add stock.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <Link
            to={
              detail
                ? `/admin/purchasing/${detail.order.id}`
                : '/admin/purchasing'
            }
            className="admin-btn admin-btn-secondary"
          >
            ← Back
          </Link>
        </div>
      </div>

      <div className="adm64-banner-info">
        Costs come from the <Link to={'/admin/suppliers/prices?supplier=' + supplierId}>supplier price list</Link>.{' '}
        <button type="button" className="admin-btn" disabled={saving || unitsLoading || !!uncertainSub}
          onClick={() => void loadUnits()}>Reload Prices</button>
      </div>

      {saveError && (
        <div className="adm64-banner-danger" role="alert">
          {saveError}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
      >
        <section
          className="admin-panel"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <h2 className="admin-panel-title">Purchase Header</h2>

          <div className="adm64-form-grid">
            <label className="wf-field">
              <span>Active Supplier *</span>
              <select
                className="adm64-select"
                value={supplierId}
                disabled={saving || Boolean(uncertainSub)}
                onChange={(e) => {
                  if (lines.length && !window.confirm('Switch suppliers and remove the current products from this draft?')) return
                  unitsSeqRef.current += 1
                  setLines([])
                  setUnitOptions([])
                  setUnitSearchDraft('')
                  setAppliedUnitSearch('')
                  setSupplierId(e.target.value)
                  if (saveError) setSaveError('')
                }}
              >
                <option value="">Select active supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="wf-field">
              <span>Supplier reference (optional, max 120 chars)</span>
              <input
                type="text"
                className="adm64-input"
                value={supplierReference}
                maxLength={120}
                disabled={saving || Boolean(uncertainSub)}
                onChange={(e) => setSupplierReference(e.target.value)}
                placeholder="e.g., QUOTE-2026-114"
              />
            </label>

            <label className="wf-field">
              <span>
                Expected delivery date (optional, Manila ≥ {manilaToday})
              </span>
              <input
                type="date"
                className="adm64-input"
                value={expectedDeliveryDate}
                min={manilaToday}
                disabled={saving || Boolean(uncertainSub)}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              />
            </label>

            <label className="wf-field full">
              <span>Notes (optional, max 3,000 chars)</span>
              <textarea
                className="adm64-textarea"
                style={{ minHeight: 68 }}
                value={notes}
                maxLength={3000}
                disabled={saving || Boolean(uncertainSub)}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery instructions or supplier quotation terms..."
              />
            </label>
          </div>
        </section>

        {/* Line Items Editor */}
        <section
          className="admin-panel"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div>
              <h2 className="admin-panel-title">
                Purchase Line Items ({lines.length} / {PURCHASING_LIMITS.maxItemsPerPurchase})
              </h2>
              <p className="admin-panel-subtitle">
                Draft total: <strong>{formatPhpCurrency(previewTotals.totalCost)}</strong> · Converted pieces:{' '}
                <strong>{previewTotals.totalPieces.toLocaleString('en-US')} pcs</strong>
              </p>
            </div>
          </div>

          {lines.length === 0 ? (
            <div className="adm64-empty">
              <h3>No line items yet</h3>
              <p>
                Select active cases from the picker below to add them to this purchase order.
              </p>
            </div>
          ) : (
            <div className="adm64-table-scroll">
              <table className="adm64-table">
                <thead>
                  <tr>
                    <th>Product &amp; Wholesale Unit</th>
                    <th>Qty (Units)</th>
                    <th>Supplier Unit Cost (PHP)</th>
                    <th>Pieces</th>
                    <th>Line Total</th>
                    <th style={{ textAlign: 'right' }}>Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => {
                    const qty = Number(line.quantityRaw)
                    const unitCents = parsePositiveMoneyToCents(line.unitCostRaw)
                    const linePieces =
                      Number.isInteger(qty) && qty > 0
                        ? qty * line.piecesPerUnit
                        : null
                    const lineTotal =
                      Number.isInteger(qty) && qty > 0 && unitCents !== null
                        ? (qty * unitCents) / 100
                        : null
                    return (
                      <tr key={line.sellingUnitId}>
                        <td>
                          <div className="adm64-stock-stack">
                            <strong>
                              {line.productName} — {line.variantName}
                              {line.sizeLabel ? ` (${line.sizeLabel})` : ''}
                            </strong>
                            <small style={{ color: 'var(--admin-text-secondary)' }}>
                              SKU: <code>{line.sku}</code> ·{' '}
                              <span style={{ textTransform: 'capitalize' }}>
                                {line.unitName}
                              </span>{' '}
                              ({line.piecesPerUnit} pcs/unit)
                              {line.sellingPriceRef > 0
                                ? ` · Selling ref: ${formatPhpCurrency(line.sellingPriceRef)}`
                                : ''}
                            </small>
                          </div>
                        </td>
                        <td style={{ width: 120 }}>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            className="adm64-input"
                            aria-label={`Quantity for ${line.sku} ${line.unitName}`}
                            value={line.quantityRaw}
                            disabled={saving || Boolean(uncertainSub)}
                            onChange={(e) =>
                              handleUpdateLine(line.sellingUnitId, {
                                quantityRaw: e.target.value,
                              })
                            }
                          />
                        </td>
                        <td style={{ width: 165 }}>
                          {unitCents === null ? 'Price needed' : formatPhpCurrency(unitCents / 100)}
                          {supplierUnits.find(u => u.selling_unit_id === line.sellingUnitId)?.price_source === 'demo' &&
                            <small> · Demo price</small>}
                        </td>
                        <td>
                          {linePieces !== null
                            ? `${linePieces.toLocaleString('en-US')} pcs`
                            : '—'}
                        </td>
                        <td style={{ fontWeight: 700 }}>
                          {lineTotal !== null
                            ? formatPhpCurrency(lineTotal)
                            : '—'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-secondary"
                            disabled={saving || Boolean(uncertainSub)}
                            onClick={() => handleRemoveLine(line.sellingUnitId)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              justifyContent: 'flex-end',
            }}
          >
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={saving}
            >
              {saving
                ? 'Saving Draft...'
                : uncertainSub
                  ? 'Retry Exact Draft Save'
                  : isCreateMode
                    ? 'Save Draft Purchase Order'
                    : 'Save Draft Changes'}
            </button>
          </div>
        </section>
      </form>

      {/* Active Wholesale Units Picker */}
      <section
        className="admin-panel"
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div>
            <h2 className="admin-panel-title">Add Cases</h2>
            <p className="admin-panel-subtitle">
              {supplierId ? 'Only products supplied by this supplier are shown.' : 'Select a supplier to see its products.'}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="adm64-input"
              style={{ width: 240 }}
              value={unitSearchDraft}
              onChange={(e) => setUnitSearchDraft(e.target.value)}
              placeholder="Search SKU, product, brand..."
            />
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => setAppliedUnitSearch(unitSearchDraft.trim())}
            >
              Filter Units
            </button>
          </div>
        </div>

        {unitsError ? (
          <div className="adm64-banner-danger" role="alert">
            {unitsError}
          </div>
        ) : unitsLoading ? (
          <p className="admin-panel-subtitle">Loading active wholesale units...</p>
        ) : unitOptions.length === 0 ? (
          <p className="admin-panel-subtitle">No matching cases for this supplier.</p>
        ) : (
          <div className="adm64-table-scroll">
            <table className="adm64-table">
              <thead>
                <tr>
                  <th>Product &amp; Variant</th>
                  <th>Packaging</th>
                  <th>Supplier price</th>
                  <th>Storefront</th>
                  <th style={{ textAlign: 'right' }}>Add</th>
                </tr>
              </thead>
              <tbody>
                {unitOptions.map((u) => {
                  const alreadyAdded = lines.some(
                    (l) => l.sellingUnitId === u.selling_unit_id
                  )
                  return (
                    <tr key={u.selling_unit_id}>
                      <td>
                        <div className="adm64-stock-stack">
                          <strong>
                            {u.product_name} — {u.variant_name}
                            {u.size_label ? ` (${u.size_label})` : ''}
                          </strong>
                          <small style={{ color: 'var(--admin-text-secondary)' }}>
                            SKU: <code>{u.sku}</code> · {u.brand_name} · {u.category_name}
                          </small>
                        </div>
                      </td>
                      <td style={{ textTransform: 'capitalize' }}>
                        <strong>{u.unit_name}</strong> ({u.pieces_per_unit} pcs)
                      </td>
                      <td>{u.supplier_cost == null ? '—' : formatPhpCurrency(u.supplier_cost)}<br />
                        <small>{supplierPriceLabel(u)}</small></td>
                      <td>
                        <AdminStatusPill
                          label={u.is_online_enabled ? 'Online' : 'Offline active'}
                          tone={u.is_online_enabled ? 'info' : 'neutral'}
                        />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-primary"
                          disabled={alreadyAdded || saving || Boolean(uncertainSub) || u.supplier_cost == null}
                          onClick={() => handleAddUnit(u)}
                        >
                          {alreadyAdded ? 'Added' : u.supplier_cost == null ? 'Price needed' : '+ Add Line'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

export default AdminPurchaseEditor
