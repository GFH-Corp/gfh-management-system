import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  APPROVED_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_SUPPLIERS,
  deterministicDemoUuid,
  summarizeDemoDataset,
} from '../scripts/academic-demo-dataset.mjs'
import {
  EXPECTED_STAGING_HOST,
  EXPECTED_STAGING_ORIGIN,
  EXPECTED_STAGING_REF,
  FORBIDDEN_DEV_REF,
  buildDryRunPlan,
  executeStagingSeed,
  parseSeedCliArgs,
  validateStagingTargetEnv,
} from '../scripts/seed-academic-demo-staging.mjs'

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${header}.${body}.signature`
}

/**
 * In-memory mock of live staging Admin RPCs matching the exact JSON response shapes
 * returned by gfh_schema_baseline.sql.
 */
function createMockStagingRpcServer(options?: {
  role?: string
  failAfterWriteCalls?: number
  overrideResponse?: (fnName: string, params: Record<string, unknown>) => unknown
}) {
  const role = options?.role ?? 'admin'
  let writeCount = 0
  const calls: string[] = []
  const writeCalls: string[] = []

  // Seed a pre-existing historical QA record to verify it is preserved untouched
  const categories = new Map<string, any>([
    ['qa-cat-1', { id: 'qa-cat-1', name: 'QA Historical Category', sort_order: 99, is_active: true }],
  ])
  const brands = new Map<string, any>()
  const products = new Map<string, any>()
  const variants = new Map<string, any>()
  const sellingUnits = new Map<string, any>()
  const suppliers = new Map<string, any>()
  const purchaseOrders = new Map<string, any>()
  const purchaseOrderItems = new Map<string, any[]>()
  const purchaseReceipts = new Map<string, any[]>()
  const receivedBatches: any[] = []

  function maybeFailWrite(fnName: string) {
    writeCount += 1
    writeCalls.push(fnName)
    if (
      options?.failAfterWriteCalls !== undefined &&
      writeCount > options.failAfterWriteCalls
    ) {
      throw new Error(`Simulated interruption at write #${writeCount} (${fnName})`)
    }
  }

  function buildPurchaseSnapshot(poId: string) {
    const order = purchaseOrders.get(poId)
    const items = (purchaseOrderItems.get(poId) || []).map((item) => {
      const unit = sellingUnits.get(item.selling_unit_id)
      const piecesPerUnit = unit?.pieces_per_unit ?? 1
      const receiptsForPo = purchaseReceipts.get(poId) || []
      let receivedQty = 0
      for (const r of receiptsForPo) {
        for (const l of r.lines) {
          if (l.purchase_order_item_id === item.id) {
            receivedQty += l.quantity
          }
        }
      }
      return {
        ...item,
        pieces_per_unit: piecesPerUnit,
        received_quantity: receivedQty,
        received_pieces: receivedQty * piecesPerUnit,
        received_cost: receivedQty * item.unit_cost,
        remaining_quantity: item.quantity - receivedQty,
      }
    })
    return {
      order: { ...order },
      items,
      receipts: [...(purchaseReceipts.get(poId) || [])],
    }
  }

  const client = {
    async rpc(fnName: string, params: Record<string, any> = {}) {
      calls.push(fnName)
      if (options?.overrideResponse) {
        const overridden = options.overrideResponse(fnName, params)
        if (overridden !== undefined) {
          return { data: overridden, error: null }
        }
      }

      switch (fnName) {
        case 'employee_access':
          return {
            data: { user_id: 'admin-1', role, display_name: 'Staging Admin' },
            error: null,
          }

        case 'admin_catalog_options':
          return {
            data: {
              categories: Array.from(categories.values()),
              brands: Array.from(brands.values()),
            },
            error: null,
          }

        case 'admin_catalog_list':
          return {
            data: {
              total_count: products.size,
              products: Array.from(products.values()),
            },
            error: null,
          }

        case 'admin_catalog_detail': {
          const prod = products.get(params.p_product_id)
          const prodVariants = Array.from(variants.values())
            .filter((v) => v.product_id === params.p_product_id)
            .map((v) => ({
              ...v,
              selling_units: Array.from(sellingUnits.values()).filter(
                (u) => u.variant_id === v.id
              ),
            }))
          return {
            data: { product: prod, variants: prodVariants },
            error: null,
          }
        }

        case 'admin_save_catalog': {
          maybeFailWrite(fnName)
          const { p_entity, p_id, p_data } = params
          if (p_entity === 'category') {
            categories.set(p_id, { id: p_id, ...p_data, row_version: 1 })
          } else if (p_entity === 'brand') {
            brands.set(p_id, { id: p_id, ...p_data, row_version: 1 })
          } else if (p_entity === 'product') {
            products.set(p_id, { id: p_id, ...p_data, row_version: 1 })
          } else if (p_entity === 'variant') {
            variants.set(p_id, { id: p_id, ...p_data, row_version: 1 })
          } else if (p_entity === 'selling_unit') {
            sellingUnits.set(p_id, { id: p_id, ...p_data, row_version: 1 })
          }
          return { data: { entity: p_entity, row: { id: p_id, ...p_data } }, error: null }
        }

        case 'admin_supplier_list':
          return {
            data: {
              total_count: suppliers.size,
              suppliers: Array.from(suppliers.values()),
            },
            error: null,
          }

        case 'admin_save_supplier': {
          maybeFailWrite(fnName)
          const { p_id, p_data } = params
          suppliers.set(p_id, { id: p_id, ...p_data, row_version: 1 })
          return { data: { supplier: suppliers.get(p_id) }, error: null }
        }

        case 'admin_purchase_list':
          return {
            data: {
              total_count: purchaseOrders.size,
              orders: Array.from(purchaseOrders.values()),
            },
            error: null,
          }

        case 'admin_save_purchase': {
          maybeFailWrite(fnName)
          const { p_id, p_data } = params
          purchaseOrders.set(p_id, {
            id: p_id,
            supplier_id: p_data.supplier_id,
            supplier_reference: p_data.supplier_reference,
            expected_delivery_date: p_data.expected_delivery_date,
            notes: p_data.notes,
            status: 'draft',
            row_version: 1,
          })
          const items = p_data.items.map((it: any, idx: number) => ({
            id: deterministicDemoUuid(`mock-po-item:${p_id}:${idx}`),
            purchase_order_id: p_id,
            selling_unit_id: it.selling_unit_id,
            quantity: it.quantity,
            unit_cost: it.unit_cost,
          }))
          purchaseOrderItems.set(p_id, items)
          purchaseReceipts.set(p_id, [])
          return { data: { purchase: buildPurchaseSnapshot(p_id) }, error: null }
        }

        case 'admin_advance_purchase': {
          maybeFailWrite(fnName)
          const po = purchaseOrders.get(params.p_id)
          if (!po || po.row_version !== params.p_expected_version) {
            return {
              data: null,
              error: { message: 'GFH_ADMIN_VERSION_CHANGED', code: 'P0001' },
            }
          }
          po.status = 'ordered'
          po.row_version += 1
          return { data: { purchase: buildPurchaseSnapshot(params.p_id) }, error: null }
        }

        case 'admin_purchase_detail':
          return {
            data: buildPurchaseSnapshot(params.p_purchase_order_id),
            error: null,
          }

        case 'admin_receive_purchase': {
          maybeFailWrite(fnName)
          const po = purchaseOrders.get(params.p_id)
          if (!po || po.row_version !== params.p_expected_version) {
            return {
              data: null,
              error: { message: 'GFH_ADMIN_VERSION_CHANGED', code: 'P0001' },
            }
          }
          if (po.status !== 'ordered') {
            return {
              data: null,
              error: { message: 'GFH_INVALID_PURCHASE_TRANSITION', code: '22023' },
            }
          }
          const receipts = purchaseReceipts.get(params.p_id) || []
          receipts.push({
            id: deterministicDemoUuid(`mock-receipt:${params.p_id}:${receipts.length}`),
            supplier_delivery_reference: params.p_data.supplier_delivery_reference,
            lines: params.p_data.lines,
          })
          purchaseReceipts.set(params.p_id, receipts)
          for (const line of params.p_data.lines) {
            receivedBatches.push({ poId: params.p_id, ...line })
          }
          po.status = 'received'
          po.row_version += 1
          return { data: { purchase: buildPurchaseSnapshot(params.p_id) }, error: null }
        }

        default:
          return { data: null, error: { message: `Unknown RPC: ${fnName}`, code: '42883' } }
      }
    },
  }

  return {
    client,
    calls,
    writeCalls,
    state: {
      categories,
      brands,
      products,
      variants,
      sellingUnits,
      suppliers,
      purchaseOrders,
      purchaseOrderItems,
      purchaseReceipts,
      receivedBatches,
    },
    resetWriteLimit() {
      if (options) {
        options.failAfterWriteCalls = undefined
      }
      writeCalls.length = 0
    },
  }
}

describe('Phase 7.3.1 Academic Demonstration Dataset & Staging Seed Safeguards', () => {
  it('defines exact dataset totals: 7 categories, 11 brands, 14 products/variants, 28 units, 4 suppliers (null phone), 6 POs, 14 batches, 5,668 pcs, ₱60,116 received, ₱16,360 pending', () => {
    const summary = summarizeDemoDataset()
    assert.equal(summary.categories, 7)
    assert.equal(summary.brands, 11)
    assert.equal(summary.products, 14)
    assert.equal(summary.variants, 14)
    assert.equal(summary.sellingUnits, 28)
    assert.equal(summary.suppliers, 4)
    assert.equal(summary.purchaseOrders, 6)
    assert.equal(summary.receivedPurchaseOrders, 4)
    assert.equal(summary.orderedPurchaseOrders, 2)
    assert.equal(summary.inventoryBatches, 14)
    assert.equal(summary.totalReceivedPieces, 5668)
    assert.equal(summary.totalReceivedCost, 60116)
    assert.equal(summary.pendingRestockCost, 16360)
    assert.deepEqual(summary.scenarioCounts, {
      normal: 8,
      low_stock: 4,
      out_of_stock: 2,
    })

    // Suppliers must use null phone numbers and .example synthetic emails
    for (const sup of DEMO_SUPPLIERS) {
      assert.equal(sup.phone, null)
      assert.ok(sup.email.endsWith('.example'))
    }

    // All 7 approved categories have 2 products each and valid wholesale margins
    const categoryCounts = new Map<string, number>()
    const skus = new Set<string>()
    for (const prod of DEMO_PRODUCTS) {
      categoryCounts.set(prod.categoryKey, (categoryCounts.get(prod.categoryKey) ?? 0) + 1)
      assert.ok(!skus.has(prod.sku))
      skus.add(prod.sku)
      const procUnit = prod.units.find((u) => u.key === prod.procurement.unitKey)!
      const costPerPiece = prod.procurement.unitCost / procUnit.pieces_per_unit
      for (const u of prod.units) {
        assert.ok(u.price / u.pieces_per_unit > costPerPiece)
      }
    }
    for (const cat of APPROVED_CATEGORIES) {
      assert.equal(categoryCounts.get(cat.key), 2)
    }
  })

  it('enforces exact HTTPS staging origin and rejects legacy JWT service_role keys', () => {
    assert.equal(parseSeedCliArgs([]).dryRun, true)
    assert.throws(() => parseSeedCliArgs(['--apply']), /SAFETY ABORT/)

    // Exact HTTPS staging origin with publishable key passes
    const validPub = validateStagingTargetEnv({
      VITE_SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key_example',
    })
    assert.equal(validPub.origin, EXPECTED_STAGING_ORIGIN)
    assert.equal(validPub.projectRef, EXPECTED_STAGING_REF)

    // Exact HTTPS staging origin with legacy anon JWT passes
    const validAnonJwt = validateStagingTargetEnv({
      VITE_SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
      VITE_SUPABASE_PUBLISHABLE_KEY: makeFakeJwt({ role: 'anon', ref: EXPECTED_STAGING_REF }),
    })
    assert.equal(validAnonJwt.projectRef, EXPECTED_STAGING_REF)

    // Non-HTTPS protocol is rejected
    assert.throws(
      () =>
        validateStagingTargetEnv({
          VITE_SUPABASE_URL: `http://${EXPECTED_STAGING_HOST}`,
          VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key_example',
        }),
      /must use HTTPS/
    )

    // Extra path or query on staging URL is rejected
    assert.throws(
      () =>
        validateStagingTargetEnv({
          VITE_SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}/rest/v1`,
          VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key_example',
        }),
      /exact expected staging origin/
    )

    // Development project is rejected
    assert.throws(
      () =>
        validateStagingTargetEnv({
          VITE_SUPABASE_URL: `https://${FORBIDDEN_DEV_REF}.supabase.co`,
          VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key_example',
        }),
      /development project/
    )

    // Legacy JWT carrying role === "service_role" is hard-rejected
    assert.throws(
      () =>
        validateStagingTargetEnv({
          VITE_SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
          VITE_SUPABASE_PUBLISHABLE_KEY: makeFakeJwt({ role: 'service_role' }),
        }),
      /service_role/
    )

    // sb_secret_ key is hard-rejected
    assert.throws(
      () =>
        validateStagingTargetEnv({
          VITE_SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
          VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_forbidden',
        }),
      /strictly forbidden/
    )

    const plan = buildDryRunPlan('2026-12-10')
    assert.equal(plan.targetOrigin, EXPECTED_STAGING_ORIGIN)
    assert.equal(plan.summary.totalReceivedCost, 60116)
    assert.equal(plan.summary.pendingRestockCost, 16360)
  })

  it('executes initial seeding, final verification, and idempotent rerun with zero duplicate writes', async () => {
    const mock = createMockStagingRpcServer()

    const first = await executeStagingSeed(mock.client, { todayManila: '2026-12-10' })
    assert.equal(first.verified, true)
    assert.equal(first.stats.created.categories, 7)
    assert.equal(first.stats.created.brands, 11)
    assert.equal(first.stats.created.products, 14)
    assert.equal(first.stats.created.variants, 14)
    assert.equal(first.stats.created.sellingUnits, 28)
    assert.equal(first.stats.created.suppliers, 4)
    assert.equal(first.stats.created.purchaseOrders, 6)
    assert.equal(first.stats.created.orderedTransitions, 6)
    assert.equal(first.stats.created.receipts, 4)
    assert.equal(mock.state.receivedBatches.length, 14)
    assert.equal(first.verifiedTotals.totalReceivedPieces, 5668)
    assert.equal(first.verifiedTotals.totalReceivedCost, 60116)
    assert.equal(first.verifiedTotals.pendingRestockCost, 16360)
    // Pre-existing QA record preserved untouched
    assert.ok(mock.state.categories.has('qa-cat-1'))

    // Second run must be 100% idempotent with ZERO write RPC calls
    mock.writeCalls.length = 0
    const second = await executeStagingSeed(mock.client, { todayManila: '2026-12-10' })
    assert.equal(second.verified, true)
    assert.equal(mock.writeCalls.length, 0)
    assert.equal(second.stats.reused.products, 14)
    assert.equal(second.stats.reused.purchaseOrders, 6)
    assert.equal(mock.state.receivedBatches.length, 14)
  })

  it('safely resumes an interrupted seeding run without duplicates or repeated receiving', async () => {
    // Interrupt after 80 writes (mid-way through purchase orders/receiving)
    const opts: { failAfterWriteCalls?: number } = { failAfterWriteCalls: 80 }
    const mock = createMockStagingRpcServer(opts)

    await assert.rejects(
      () => executeStagingSeed(mock.client, { todayManila: '2026-12-10' }),
      /Simulated interruption/
    )

    // Resume with interruption cleared
    mock.resetWriteLimit()
    const resumed = await executeStagingSeed(mock.client, { todayManila: '2026-12-10' })
    assert.equal(resumed.verified, true)
    assert.equal(mock.state.products.size, 14)
    assert.equal(mock.state.sellingUnits.size, 28)
    assert.equal(mock.state.purchaseOrders.size, 6)
    assert.equal(mock.state.receivedBatches.length, 14)
    assert.equal(resumed.verifiedTotals.totalReceivedPieces, 5668)
    assert.equal(resumed.verifiedTotals.totalReceivedCost, 60116)
    assert.equal(resumed.verifiedTotals.pendingRestockCost, 16360)
  })

  it('rejects non-admin callers, malformed RPC response structures, missing PO items, and mismatched existing records', async () => {
    // 1. Non-admin role aborts before any writes
    const staffMock = createMockStagingRpcServer({ role: 'staff' })
    await assert.rejects(
      () => executeStagingSeed(staffMock.client, { todayManila: '2026-12-10' }),
      /AUTHORIZATION ABORT/
    )
    assert.equal(staffMock.writeCalls.length, 0)

    // 2. Wrong admin_purchase_list response shape (purchase_orders instead of orders)
    const badPoListMock = createMockStagingRpcServer({
      overrideResponse: (fn) =>
        fn === 'admin_purchase_list' ? { purchase_orders: [] } : undefined,
    })
    await assert.rejects(
      () => executeStagingSeed(badPoListMock.client, { todayManila: '2026-12-10' }),
      /admin_purchase_list\.orders/
    )

    // 3. Wrong admin_save_purchase response shape (flat purchase.row_version instead of purchase.order.row_version)
    const badSavePoMock = createMockStagingRpcServer({
      overrideResponse: (fn) =>
        fn === 'admin_save_purchase'
          ? { purchase: { row_version: 1, status: 'draft' } }
          : undefined,
    })
    await assert.rejects(
      () => executeStagingSeed(badSavePoMock.client, { todayManila: '2026-12-10' }),
      /purchase\.order/
    )

    // 4. Missing purchase order item in admin_purchase_detail is rejected (never silently skipped)
    const missingItemMock = createMockStagingRpcServer({
      overrideResponse: (fn) =>
        fn === 'admin_purchase_detail'
          ? {
              order: { row_version: 2, status: 'ordered' },
              items: [],
              receipts: [],
            }
          : undefined,
    })
    await assert.rejects(
      () => executeStagingSeed(missingItemMock.client, { todayManila: '2026-12-10' }),
      /Missing purchase order item/
    )

    // 5. Mismatched existing supplier email is rejected before reusing
    const mismatchSupplierMock = createMockStagingRpcServer()
    mismatchSupplierMock.state.suppliers.set('other-sup-id', {
      id: 'other-sup-id',
      name: DEMO_SUPPLIERS[0].name,
      email: 'wrong@other.example',
      is_active: true,
    })
    await assert.rejects(
      () =>
        executeStagingSeed(mismatchSupplierMock.client, {
          todayManila: '2026-12-10',
        }),
      /email mismatch/
    )
  })
})
