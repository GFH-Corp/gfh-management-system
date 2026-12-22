import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminFilterBar } from '../admin/components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from '../admin/components/shared/AdminStatusPill.tsx'
import {
  PosStaffServiceError,
  completePosSale,
  fetchPosCatalog,
  fetchPosSaleByRequest,
} from '../services/posStaffService.ts'
import type { AdminAuthErrorReason } from '../utils/adminAuth.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import {
  clearPosAttemptLocked,
  loadPersistedPosAttempt,
  markPosAttemptUncertainLocked,
  persistPosAttemptLocked,
  type PersistedPosAttempt,
} from '../utils/posAttemptStorage.ts'
import {
  POS_STAFF_LIMITS,
  computePosCartTotals,
  createFrozenPosSaleSubmission,
  validatePosCartAndTender,
  type PosCartLine,
  type PosCatalogResponse,
  type PosCatalogUnit,
  type PosReceipt,
} from '../utils/posStaffModel.ts'
import ProductImageFrame from '../components/ProductImageFrame.tsx'
import { PosReceiptCard } from './PosReceiptCard.tsx'

export function PosWorkspace({
  actorId,
  actorName,
  receiptsRoute,
  onAuthErrorRecheck,
  onSaleCompleted,
}: {
  actorId: string
  actorName: string
  receiptsRoute: string
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
  onSaleCompleted?: () => Promise<void>
}) {
  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [brandFilter, setBrandFilter] = useState('')
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  const [catalog, setCatalog] = useState<PosCatalogResponse | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')

  const [cart, setCart] = useState<PosCartLine[]>([])
  const [customerName, setCustomerName] = useState('')
  const [cashReceivedRaw, setCashReceivedRaw] = useState('')

  const [saleError, setSaleError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [pendingAttempt, setPendingAttempt] =
    useState<PersistedPosAttempt | null>(() => loadPersistedPosAttempt(actorId))

  const [completedReceipt, setCompletedReceipt] = useState<{
    receipt: PosReceipt
    replayed: boolean
  } | null>(null)

  const activeActorRef = useRef<string | null>(actorId)
  const catalogSeqRef = useRef(0)
  const submittingRef = useRef(false)
  const cartItemsRef = useRef<HTMLDivElement>(null)
  const previousLineCount = useRef(0)

  useEffect(() => {
    const list = cartItemsRef.current
    if (list && cart.length > previousLineCount.current) {
      list.scrollTop = list.scrollHeight
    }
    previousLineCount.current = cart.length
  }, [cart.length])

  useEffect(() => {
    activeActorRef.current = actorId
    return () => {
      activeActorRef.current = null
    }
  }, [actorId])

  const loadCatalog = useCallback(async () => {
    const reqActor = actorId
    const reqSeq = ++catalogSeqRef.current
    setCatalogLoading(true)
    setCatalogError('')

    try {
      const data = await fetchPosCatalog({
        search: appliedSearch,
        categoryId: categoryFilter || null,
        brandId: brandFilter || null,
        limit,
        offset,
      })
      if (
        activeActorRef.current !== reqActor ||
        catalogSeqRef.current !== reqSeq
      ) {
        return
      }
      setCatalog(data)
      // Sync live price and availability metadata into any open cart lines.
      setCart((prev) =>
        prev.map((line) => {
          const fresh = data.units.find(
            (u) => u.selling_unit_id === line.selling_unit_id
          )
          return fresh
            ? {
                ...line,
                unit_price: fresh.unit_price,
                available_pieces: fresh.available_pieces,
              }
            : line
        })
      )
      setCatalogLoading(false)
    } catch (err) {
      if (
        activeActorRef.current !== reqActor ||
        catalogSeqRef.current !== reqSeq
      ) {
        return
      }
      setCatalogLoading(false)
      if (
        err instanceof PosStaffServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setCatalogError(
        err instanceof Error ? err.message : 'Unable to load POS catalog.'
      )
    }
  }, [
    actorId,
    appliedSearch,
    brandFilter,
    categoryFilter,
    limit,
    offset,
    onAuthErrorRecheck,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadCatalog()
    })
    return () => {
      active = false
    }
  }, [loadCatalog])

  const reconcilePendingAttempt = useCallback(
    async (attempt: PersistedPosAttempt) => {
      const reqActor = actorId
      try {
        const check = await fetchPosSaleByRequest(attempt.requestId)
        if (activeActorRef.current !== reqActor) return
        if (check.found && check.receipt) {
          await clearPosAttemptLocked(reqActor, attempt.requestId)
          if (activeActorRef.current !== reqActor) return
          setPendingAttempt(null)
          setCart([])
          setCashReceivedRaw('')
          setCustomerName('')
          setCompletedReceipt({ receipt: check.receipt, replayed: true })
          setSaleError('')
          await Promise.all([
            loadCatalog(),
            onSaleCompleted ? onSaleCompleted() : Promise.resolve(),
          ])
        } else {
          await markPosAttemptUncertainLocked(reqActor, attempt.requestId)
          setPendingAttempt(loadPersistedPosAttempt(reqActor))
        }
      } catch (err) {
        if (
          err instanceof PosStaffServiceError &&
          err.classified.requiresAuthRecheck
        ) {
          void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
        }
      }
    },
    [actorId, loadCatalog, onAuthErrorRecheck, onSaleCompleted]
  )

  const mountReconciledRef = useRef(false)
  useEffect(() => {
    if (mountReconciledRef.current) return
    mountReconciledRef.current = true
    if (!pendingAttempt) return
    const attemptToCheck = pendingAttempt
    void Promise.resolve().then(() => reconcilePendingAttempt(attemptToCheck))
  }, [pendingAttempt, reconcilePendingAttempt])

  const cartSummary = computePosCartTotals(cart)

  function handleAddToCart(unit: PosCatalogUnit) {
    setSaleError('')
    setCart((prev) => {
      const idx = prev.findIndex(
        (l) => l.selling_unit_id === unit.selling_unit_id
      )
      if ((prev[idx]?.quantity ?? 0) >= unit.available_units) {
        setSaleError('No more complete cases available for this item.')
        return prev
      }
      if (idx !== -1) {
        return prev.map((l, i) =>
          i === idx ? { ...l, quantity: l.quantity + 1 } : l
        )
      }
      if (prev.length >= POS_STAFF_LIMITS.maxItemsPerSale) {
        setSaleError(
          `Maximum ${POS_STAFF_LIMITS.maxItemsPerSale} distinct selling units per sale.`
        )
        return prev
      }
      return [
        ...prev,
        {
          selling_unit_id: unit.selling_unit_id,
          variant_id: unit.variant_id,
          unit_name: unit.unit_name,
          pieces_per_unit: unit.pieces_per_unit,
          unit_price: unit.unit_price,
          sku: unit.sku,
          variant_name: unit.variant_name,
          size_label: unit.size_label,
          image_path: unit.image_path,
          product_name: unit.product_name,
          brand_name: unit.brand_name,
          available_pieces: unit.available_pieces,
          quantity: 1,
        },
      ]
    })
  }

  function handleUpdateQuantity(sellingUnitId: string, nextQty: number) {
    setSaleError('')
    setCart((prev) =>
      prev.map((l) =>
        l.selling_unit_id === sellingUnitId
          ? { ...l, quantity: nextQty }
          : l
      )
    )
  }

  async function submitPosPayload(attempt: PersistedPosAttempt) {
    if (submittingRef.current) return
    const reqActor = actorId
    submittingRef.current = true
    setSubmitting(true)
    setSaleError('')

    try {
      const response = await completePosSale(attempt.payload)
      if (activeActorRef.current !== reqActor) return

      await clearPosAttemptLocked(reqActor, attempt.requestId)
      if (activeActorRef.current !== reqActor) return

      submittingRef.current = false
      setSubmitting(false)
      setPendingAttempt(null)
      setCart([])
      setCustomerName('')
      setCashReceivedRaw('')
      setCompletedReceipt({
        receipt: response.receipt,
        replayed: response.replayed,
      })

      await Promise.all([
        loadCatalog(),
        onSaleCompleted ? onSaleCompleted() : Promise.resolve(),
      ])
    } catch (err) {
      if (activeActorRef.current !== reqActor) return
      submittingRef.current = false
      setSubmitting(false)

      if (err instanceof PosStaffServiceError) {
        const c = err.classified
        if (c.requiresAuthRecheck) {
          await clearPosAttemptLocked(reqActor, attempt.requestId)
          setPendingAttempt(null)
          setSaleError(c.userMessage)
          void onAuthErrorRecheck(getAdminAuthErrorReason(c.code))
          return
        }
        if (c.isUncertain) {
          await markPosAttemptUncertainLocked(reqActor, attempt.requestId)
          setPendingAttempt(loadPersistedPosAttempt(reqActor))
          setSaleError(c.userMessage)
          return
        }
        await clearPosAttemptLocked(reqActor, attempt.requestId)
        setPendingAttempt(null)
        setSaleError(c.userMessage)
        if (c.shouldRefresh) {
          await loadCatalog()
        }
        return
      }

      await markPosAttemptUncertainLocked(reqActor, attempt.requestId)
      setPendingAttempt(loadPersistedPosAttempt(reqActor))
      setSaleError(
        'Could not confirm whether this cash sale completed. Use Check / Retry Same Request below.'
      )
    }
  }

  async function handleConfirmSale() {
    if (submittingRef.current) return

    if (pendingAttempt) {
      await submitPosPayload(pendingAttempt)
      return
    }

    const validated = validatePosCartAndTender({
      items: cart,
      customerName,
      cashReceivedRaw,
    })
    if (!validated.ok) {
      setSaleError(validated.message)
      return
    }

    const submission = createFrozenPosSaleSubmission({
      ownerId: actorId,
      customerName: validated.customerName,
      cashReceivedPesos: validated.cashReceivedPesos,
      items: cart,
    })

    const nowIso = new Date().toISOString()
    const persisted = await persistPosAttemptLocked({
      version: 1,
      ownerId: actorId,
      requestId: submission.requestId,
      state: 'submitting',
      payload: submission.payload,
      createdAt: nowIso,
      updatedAt: nowIso,
    })

    if (!persisted.ok) {
      setSaleError(
        'Unable to lock transaction safety state in browser storage. Check storage settings and retry.'
      )
      return
    }

    setPendingAttempt(persisted.attempt)
    await submitPosPayload(persisted.attempt)
  }

  if (completedReceipt) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="admin-page-header pos66-no-print">
          <div>
            <h1 className="admin-page-title">
              Walk-In Sale Confirmed — {completedReceipt.receipt.sale.sale_number}
            </h1>
            <p className="admin-page-subtitle">
              FEFO warehouse inventory and cash payment have been recorded
              atomically.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <Link to={receiptsRoute} className="admin-btn admin-btn-secondary">
              View All Receipts
            </Link>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => window.print()}
            >
              Print / Reprint Receipt
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => {
                setCompletedReceipt(null)
                setSaleError('')
              }}
            >
              + Start New Transaction
            </button>
          </div>
        </div>

        <PosReceiptCard
          receipt={completedReceipt.receipt}
          replayed={completedReceipt.replayed}
        />
      </div>
    )
  }

  const tenderValidation =
    cart.length > 0 && cashReceivedRaw.trim()
      ? validatePosCartAndTender({
          items: cart,
          customerName,
          cashReceivedRaw,
        })
      : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="admin-page-header pos66-no-print">
        <div>
          <h1 className="admin-page-title">Wholesale POS Cashier</h1>
          <p className="admin-page-subtitle">
            Cash-only walk-in wholesale counter for case orders.
            Operator: <strong>{actorName}</strong>.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => void loadCatalog()}
          >
            Refresh Stock
          </button>
          <Link to={receiptsRoute} className="admin-btn admin-btn-secondary">
            Receipt History
          </Link>
        </div>
      </div>

      {pendingAttempt && (
        <div className="admin-alert admin-alert-warning" role="alert">
          <div>
            <strong>Pending / Uncertain POS Transaction Detected</strong> (Request{' '}
            <code>{pendingAttempt.requestId}</code>, Cash:{' '}
            {formatPhpCurrency(pendingAttempt.payload.p_data.cash_received)}).
            Verify server status or retry using the exact same request ID before
            starting a new cart.
          </div>
          <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={submitting}
              onClick={() => void submitPosPayload(pendingAttempt)}
            >
              {submitting ? 'Checking / Completing...' : 'Retry Same Request'}
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={submitting}
              onClick={() => void reconcilePendingAttempt(pendingAttempt)}
            >
              Check Request Status
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-danger"
              disabled={submitting}
              onClick={async () => {
                const check = await fetchPosSaleByRequest(
                  pendingAttempt.requestId
                ).catch(() => null)
                if (check?.found && check.receipt) {
                  await clearPosAttemptLocked(actorId, pendingAttempt.requestId)
                  setPendingAttempt(null)
                  setCompletedReceipt({
                    receipt: check.receipt,
                    replayed: true,
                  })
                  return
                }
                await clearPosAttemptLocked(actorId, pendingAttempt.requestId)
                setPendingAttempt(null)
                setSaleError('')
              }}
            >
              Discard Unsent Attempt
            </button>
          </div>
        </div>
      )}

      <div className="pos66-grid">
        {/* Left: POS Wholesale Catalog */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <AdminFilterBar
            onSubmit={() => {
              setOffset(0)
              setAppliedSearch(searchDraft.trim())
            }}
            onReset={() => {
              setSearchDraft('')
              setAppliedSearch('')
              setCategoryFilter('')
              setBrandFilter('')
              setOffset(0)
            }}
          >
            <label className="adm64-filter-field search">
              <span>Search product, SKU, brand, variant</span>
              <input
                id="pos-catalog-search"
                type="text"
                className="adm64-input"
                placeholder="Search POS catalog..."
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
              />
            </label>

            <label className="adm64-filter-field">
              <span>Category</span>
              <select
                id="pos-category-filter"
                className="adm64-select"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value)
                  setOffset(0)
                }}
              >
                <option value="">All categories</option>
                {(catalog?.categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="adm64-filter-field">
              <span>Brand</span>
              <select
                id="pos-brand-filter"
                className="adm64-select"
                value={brandFilter}
                onChange={(e) => {
                  setBrandFilter(e.target.value)
                  setOffset(0)
                }}
              >
                <option value="">All brands</option>
                {(catalog?.brands ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          </AdminFilterBar>

          {catalogLoading && (
            <div className="admin-card" style={{ padding: 24 }}>
              Loading sellable wholesale catalog...
            </div>
          )}

          {!catalogLoading && catalogError && (
            <div className="admin-card" style={{ padding: 24 }}>
              <div className="admin-alert admin-alert-danger" role="alert">
                {catalogError}
              </div>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                style={{ marginTop: 12 }}
                onClick={() => void loadCatalog()}
              >
                Retry
              </button>
            </div>
          )}

          {!catalogLoading && !catalogError && catalog && (
            <>
              {catalog.units.length === 0 ? (
                <div className="admin-card" style={{ padding: 24 }}>
                  No active wholesale units matched your search or filters.
                </div>
              ) : (
                <div className="pos66-catalog-grid">
                  {catalog.units.map((unit) => {
                    const inCartQty =
                      cart.find(
                        (c) => c.selling_unit_id === unit.selling_unit_id
                      )?.quantity ?? 0

                    return (
                      <article
                        key={unit.selling_unit_id}
                        className="pos66-unit-card"
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <ProductImageFrame
                            variant="pos"
                            className="pos66-unit-thumb"
                            productImagePath={unit.image_path}
                            alt={`${unit.product_name} — ${unit.variant_name}`}
                            placeholderText={unit.sku}
                          />

                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: 6,
                              alignItems: 'center',
                            }}
                          >
                            <AdminStatusPill
                              label={`${unit.unit_name.toUpperCase()} (${unit.pieces_per_unit} pcs)`}
                              tone="info"
                            />
                            {!unit.is_online_enabled && (
                              <AdminStatusPill
                                label="POS / Offline Only"
                                tone="warning"
                              />
                            )}
                          </div>

                          <div>
                            <strong style={{ fontSize: 14.5 }}>
                              {unit.product_name}
                            </strong>
                            <div
                              style={{
                                fontSize: 12.5,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              {unit.brand_name} · {unit.variant_name}
                              {unit.size_label ? ` (${unit.size_label})` : ''}
                            </div>
                            <div
                              style={{
                                fontSize: 11.5,
                                color: 'var(--admin-text-secondary)',
                              }}
                            >
                              SKU: {unit.sku} · {unit.category_name}
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            borderTop: '1px solid var(--admin-border)',
                            paddingTop: 10,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'baseline',
                            }}
                          >
                            <strong style={{ fontSize: 16 }}>
                              {formatPhpCurrency(unit.unit_price)}
                            </strong>
                            <span
                              style={{
                                fontSize: 12,
                                color:
                                  unit.available_units > 0
                                    ? 'var(--admin-text-secondary)'
                                    : '#b91c1c',
                              }}
                            >
                              {unit.available_units} cases available ({unit.available_pieces}{' '}
                              pcs)
                            </span>
                          </div>

                          <button
                            type="button"
                            className="admin-btn admin-btn-primary"
                            disabled={
                              inCartQty >= unit.available_units || Boolean(pendingAttempt)
                            }
                            onClick={() => handleAddToCart(unit)}
                          >
                            {unit.available_units <= 0
                              ? 'Out of Stock'
                              : inCartQty >= unit.available_units
                                ? 'All available cases in cart'
                              : inCartQty > 0
                                ? `Add Another (${inCartQty} in cart)`
                                : `Add ${unit.unit_name}`}
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}

              {catalog.total_count > limit && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingTop: 6,
                  }}
                >
                  <span style={{ fontSize: 12.5 }}>
                    Showing {offset + 1}–
                    {Math.min(offset + limit, catalog.total_count)} of{' '}
                    {catalog.total_count}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - limit))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-secondary"
                      disabled={offset + limit >= catalog.total_count}
                      onClick={() => setOffset(offset + limit)}
                    >
                      Next
                    </button>
                    <select
                      aria-label="POS catalog page size"
                      value={limit}
                      onChange={(e) => {
                        setLimit(Number(e.target.value))
                        setOffset(0)
                      }}
                    >
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                    </select>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Right: Walk-In Cart & Cash Tender */}
        <aside className="pos66-cart-panel" aria-label="POS Transaction Cart">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <h2 style={{ margin: 0, fontSize: 17 }}>Current Walk-In Cart</h2>
            {cart.length > 0 && (
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                onClick={() => {
                  setCart([])
                  setSaleError('')
                }}
              >
                Clear Cart
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <p
              style={{
                margin: '4px 0',
                fontSize: 13,
                color: 'var(--admin-text-secondary)',
              }}
            >
              Select active cases from the catalog to start a
              walk-in cash transaction.
            </p>
          ) : (
            <div
              ref={cartItemsRef}
              className="pos66-cart-items"
              role="region"
              aria-label="Cart items"
              tabIndex={0}
            >
              {cart.map((line) => {
                const demand = cartSummary.variantDemand.get(line.variant_id)
                return (
                  <div key={line.selling_unit_id} className="pos66-cart-line">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        alignItems: 'flex-start',
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 13.5 }}>
                          {line.product_name}
                        </strong>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--admin-text-secondary)',
                          }}
                        >
                          {line.variant_name} · {line.unit_name} (
                          {line.pieces_per_unit} pcs) @{' '}
                          {formatPhpCurrency(line.unit_price)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="admin-btn admin-btn-secondary"
                        style={{ padding: '4px 8px', fontSize: 12 }}
                        onClick={() =>
                          setCart(current => current.filter(item => item.selling_unit_id !== line.selling_unit_id))
                        }
                      >
                        Remove
                      </button>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div className="pos66-qty-stepper">
                        <button
                          type="button"
                          disabled={line.quantity <= 1}
                          aria-label={`Decrease ${line.product_name} ${line.unit_name} quantity`}
                          onClick={() =>
                            handleUpdateQuantity(
                              line.selling_unit_id,
                              line.quantity - 1
                            )
                          }
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          aria-label={`${line.product_name} ${line.unit_name} quantity`}
                          value={line.quantity || ''}
                          onChange={(e) => {
                            handleUpdateQuantity(line.selling_unit_id, Number(e.target.value))
                          }}
                        />
                        <button
                          type="button"
                          aria-label={`Increase ${line.product_name} ${line.unit_name} quantity`}
                          onClick={() =>
                            handleUpdateQuantity(
                              line.selling_unit_id,
                              line.quantity + 1
                            )
                          }
                        >
                          +
                        </button>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <strong>
                          {Number.isSafeInteger(line.quantity) && line.quantity > 0
                            ? formatPhpCurrency(line.quantity * line.unit_price) : '—'}
                        </strong>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: 'var(--admin-text-secondary)',
                          }}
                        >
                          {Number.isSafeInteger(line.quantity) && line.quantity > 0 ? line.quantity * line.pieces_per_unit : 0} pcs
                        </div>
                      </div>
                    </div>

                    {demand?.exceeds && (
                      <div
                        style={{
                          fontSize: 12,
                          color: '#b91c1c',
                          fontWeight: 600,
                        }}
                      >
                        Combined variant demand: {demand.requestedPieces} pcs
                        exceeds {demand.availablePieces} sellable pcs!
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <div className="adm64-form-field">
            <label htmlFor="pos-customer-name">
              Walk-in Customer Name (optional)
            </label>
            <input
              id="pos-customer-name"
              type="text"
              className="adm64-input"
              maxLength={POS_STAFF_LIMITS.customerNameMax}
              placeholder="Leave blank for Walk-in Customer"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>

          <div className="adm64-form-field">
            <label htmlFor="pos-cash-received">Cash Received (₱) *</label>
            <input
              id="pos-cash-received"
              type="text"
              className="adm64-input"
              inputMode="decimal"
              placeholder="0.00"
              value={cashReceivedRaw}
              onChange={(e) => {
                setCashReceivedRaw(e.target.value)
                if (saleError) setSaleError('')
              }}
            />
            {cart.length > 0 && (
              <div className="pos66-quick-cash">
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() =>
                    setCashReceivedRaw(cartSummary.subtotalPesos.toFixed(2))
                  }
                >
                  Exact ({formatPhpCurrency(cartSummary.subtotalPesos)})
                </button>
                {[500, 1000, 2000].map((bill) => (
                  <button
                    key={bill}
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    style={{ padding: '4px 9px', fontSize: 12 }}
                    onClick={() => setCashReceivedRaw(bill.toFixed(2))}
                  >
                    ₱{bill.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pos66-summary-box">
            <div className="pos66-summary-row">
              <span>Lines / Total Pieces</span>
              <strong>
                {cartSummary.lineCount} lines · {cartSummary.totalPieces} pcs
              </strong>
            </div>
            <div className="pos66-summary-row">
              <span>Delivery Fee (Walk-in)</span>
              <strong>₱0.00</strong>
            </div>
            <div className="pos66-summary-row pos66-summary-total">
              <span>Merchandise Total</span>
              <span>{formatPhpCurrency(cartSummary.subtotalPesos)}</span>
            </div>
            <div className="pos66-summary-row">
              <span>Estimated Change Due</span>
              <strong>
                {tenderValidation && tenderValidation.ok
                  ? formatPhpCurrency(tenderValidation.changeGivenPesos)
                  : '—'}
              </strong>
            </div>
          </div>

          {tenderValidation && !tenderValidation.ok && <p role="status">{tenderValidation.message}</p>}
          {saleError && (
            <div className="admin-alert admin-alert-danger" role="alert">
              {saleError}
            </div>
          )}

          <button
            type="button"
            className="admin-btn admin-btn-primary"
            style={{ width: '100%', padding: '12px 16px', fontSize: 15 }}
            disabled={
              submitting || !tenderValidation?.ok || Boolean(pendingAttempt)
            }
            aria-busy={submitting}
            onClick={() => void handleConfirmSale()}
          >
            {submitting
              ? 'Recording Cash Sale...'
              : 'Confirm Cash Sale & Print Receipt'}
          </button>
        </aside>
      </div>
    </div>
  )
}
