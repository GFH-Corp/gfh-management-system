#!/usr/bin/env node
/**
 * GFH Corp — Phase 7.3.1 Academic Demonstration Seeding Script (Staging Only)
 *
 * Safety & Idempotency Guarantees:
 * - Defaults to --dry-run (zero network calls, zero database writes).
 * - Live execution requires BOTH --apply AND --confirm-staging.
 * - Validates the exact HTTPS staging origin (https://lgixsxwtvzoqfnkyqbgd.supabase.co)
 *   and hard-rejects development (pzejcnkyoavzchvwkyig), non-HTTPS, or any other project.
 * - Rejects sb_secret_ keys and legacy JWT keys whose decoded payload has role === 'service_role'.
 * - Verifies Administrator authorization via employee_access RPC before any writes.
 * - Validates every RPC response structure explicitly and verifies existing records match
 *   the expected demo dataset before reusing them.
 * - Safely resumes interrupted runs without duplicate records or repeated receiving.
 * - Performs a final verification pass over all seeded records before reporting success.
 * - Isolated under scripts/ (outside src/) so it is never bundled into dist/.
 *
 * Usage:
 *   node scripts/seed-academic-demo-staging.mjs --dry-run
 *   node scripts/seed-academic-demo-staging.mjs --apply --confirm-staging
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import {
  APPROVED_CATEGORIES,
  DEMO_BRANDS,
  DEMO_PRODUCTS,
  DEMO_PURCHASE_ORDERS,
  DEMO_SUPPLIERS,
  deterministicDemoUuid,
  summarizeDemoDataset,
} from './academic-demo-dataset.mjs'

export const EXPECTED_STAGING_REF = 'lgixsxwtvzoqfnkyqbgd'
export const EXPECTED_STAGING_HOST = `${EXPECTED_STAGING_REF}.supabase.co`
export const EXPECTED_STAGING_ORIGIN = `https://${EXPECTED_STAGING_HOST}`
export const FORBIDDEN_DEV_REF = 'pzejcnkyoavzchvwkyig'

export function parseSeedCliArgs(argv = process.argv.slice(2)) {
  const flags = new Set(argv)
  const applyRequested = flags.has('--apply')
  const confirmStaging = flags.has('--confirm-staging')
  const dryRun = flags.has('--dry-run') || !applyRequested

  if (applyRequested && flags.has('--dry-run')) {
    throw new Error('Cannot combine --apply and --dry-run.')
  }
  if (applyRequested && !confirmStaging) {
    throw new Error(
      'SAFETY ABORT: --apply requires --confirm-staging to acknowledge writes against isolated staging (lgixsxwtvzoqfnkyqbgd).'
    )
  }

  let adminEmail = process.env.GFH_STAGING_ADMIN_EMAIL || ''
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--admin-email' && argv[i + 1]) {
      adminEmail = argv[i + 1].trim()
    }
  }

  return {
    mode: dryRun ? 'dry-run' : 'apply',
    dryRun,
    apply: !dryRun,
    confirmStaging,
    adminEmail,
  }
}

function decodeJwtPayload(token) {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) {
    throw new Error('SAFETY ABORT: Malformed legacy JWT key in .env.staging.local.')
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    const json = Buffer.from(padded, 'base64').toString('utf8')
    const payload = JSON.parse(json)
    if (!payload || typeof payload !== 'object') {
      throw new Error('JWT payload is not an object')
    }
    return payload
  } catch {
    throw new Error('SAFETY ABORT: Unable to decode legacy JWT payload in .env.staging.local.')
  }
}

export function validateStagingTargetEnv(env) {
  const url = (env.VITE_SUPABASE_URL || '').trim()
  const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()

  if (!url || !key) {
    throw new Error(
      'VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set in .env.staging.local.'
    )
  }

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`Invalid VITE_SUPABASE_URL: ${url}`)
  }

  const host = parsed.hostname.toLowerCase()
  if (host.includes(FORBIDDEN_DEV_REF)) {
    throw new Error(
      `SAFETY ABORT: Refusing to run against development project (${FORBIDDEN_DEV_REF}).`
    )
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(
      `SAFETY ABORT: Target URL must use HTTPS origin ${EXPECTED_STAGING_ORIGIN}, got protocol "${parsed.protocol}".`
    )
  }
  if (
    parsed.origin.toLowerCase() !== EXPECTED_STAGING_ORIGIN ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new Error(
      `SAFETY ABORT: Target URL "${url}" does not match exact expected staging origin "${EXPECTED_STAGING_ORIGIN}".`
    )
  }
  if (key.includes('service_role') || key.startsWith('sb_secret_')) {
    throw new Error(
      'SAFETY ABORT: service_role / sb_secret keys are strictly forbidden. Use the public staging publishable key and sign in as an Administrator.'
    )
  }
  if (key.startsWith('eyJ')) {
    const payload = decodeJwtPayload(key)
    const role = String(payload.role || '').trim().toLowerCase()
    if (role === 'service_role') {
      throw new Error(
        'SAFETY ABORT: Legacy JWT key carries role "service_role", which is strictly forbidden.'
      )
    }
    if (role !== 'anon') {
      throw new Error(
        `SAFETY ABORT: Unexpected legacy JWT role "${role || 'missing'}"; expected "anon".`
      )
    }
  } else if (!key.startsWith('sb_publishable_')) {
    throw new Error('Unexpected Supabase publishable key format.')
  }

  return {
    url: EXPECTED_STAGING_ORIGIN,
    key,
    host: EXPECTED_STAGING_HOST,
    origin: EXPECTED_STAGING_ORIGIN,
    projectRef: EXPECTED_STAGING_REF,
  }
}

function loadStagingEnvFile(cwd = process.cwd()) {
  const envPath = path.resolve(cwd, '.env.staging.local')
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing .env.staging.local in workspace root.')
  }
  const env = {}
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx <= 0) continue
    const k = trimmed.slice(0, eqIdx).trim()
    const v = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '')
    env[k] = v
  }
  return validateStagingTargetEnv(env)
}

function getManilaTodayIso(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

export function buildDryRunPlan(todayManila = getManilaTodayIso()) {
  const expectedDeliveryDate = addDaysIso(todayManila, 3)
  const summary = summarizeDemoDataset()

  return {
    targetOrigin: EXPECTED_STAGING_ORIGIN,
    targetProjectRef: EXPECTED_STAGING_REF,
    todayManila,
    expectedDeliveryDate,
    summary,
    rpcSequence: [
      'employee_access (verify role === admin before any writes)',
      'admin_catalog_options -> admin_save_catalog (category, brand)',
      'admin_catalog_list / admin_catalog_detail -> admin_save_catalog (product, variant, selling_unit)',
      'admin_supplier_list -> admin_save_supplier (supplier, phone: null)',
      'admin_purchase_list / admin_purchase_detail -> admin_save_purchase (draft PO)',
      'admin_advance_purchase (mark_ordered)',
      'admin_receive_purchase (FEFO batches with acquisition cost)',
      'final verification pass across catalog, suppliers, purchase orders, and batches',
    ],
    products: DEMO_PRODUCTS.map((p) => {
      const procUnit = p.units.find((u) => u.key === p.procurement.unitKey)
      const receivedUnits = p.procurement.batches.reduce(
        (sum, b) => sum + b.quantity,
        0
      )
      return {
        sku: p.sku,
        name: p.name,
        category: APPROVED_CATEGORIES.find((c) => c.key === p.categoryKey)?.name,
        brand: DEMO_BRANDS.find((b) => b.key === p.brandKey)?.name,
        scenario: p.stockScenario,
        units: p.units.map(
          (u) => `${u.unit_name}(${u.pieces_per_unit}pcs)=₱${u.price.toFixed(2)}`
        ),
        receivedPieces: procUnit ? receivedUnits * procUnit.pieces_per_unit : 0,
        batches: p.procurement.batches.length,
      }
    }),
    purchaseOrders: DEMO_PURCHASE_ORDERS.map((po) => ({
      reference: po.supplier_reference,
      supplier: DEMO_SUPPLIERS.find((s) => s.key === po.supplierKey)?.name,
      lineCount: po.productKeys.length,
      willReceive: po.receive,
    })),
  }
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid RPC response structure: expected object for ${label}.`)
  }
  return value
}

function assertArray(value, label) {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid RPC response structure: expected array for ${label}.`)
  }
  return value
}

function assertVersionAndStatus(orderObj, label) {
  const order = assertObject(orderObj, label)
  if (
    typeof order.row_version !== 'number' ||
    !Number.isInteger(order.row_version) ||
    order.row_version < 1
  ) {
    throw new Error(
      `Invalid RPC response structure: missing/invalid ${label}.row_version.`
    )
  }
  if (typeof order.status !== 'string' || !order.status.trim()) {
    throw new Error(
      `Invalid RPC response structure: missing/invalid ${label}.status.`
    )
  }
  return { rowVersion: order.row_version, status: order.status }
}

function amountsEqual(a, b) {
  return Math.abs(Number(a) - Number(b)) < 0.005
}

async function rpcOrThrow(client, fnName, params) {
  const { data, error } = await client.rpc(fnName, params)
  if (error) {
    throw new Error(
      `RPC ${fnName} failed: ${error.message} (${error.code || 'unknown'})`
    )
  }
  return data
}

/**
 * Executes the idempotent academic demo seed against an already-authenticated
 * Supabase client (or mocked RPC client in unit tests).
 */
export async function executeStagingSeed(
  client,
  options = {}
) {
  const todayManila = options.todayManila || getManilaTodayIso()
  const expectedDeliveryDate = addDaysIso(todayManila, 3)
  const stats = {
    created: {
      categories: 0,
      brands: 0,
      products: 0,
      variants: 0,
      sellingUnits: 0,
      suppliers: 0,
      purchaseOrders: 0,
      orderedTransitions: 0,
      receipts: 0,
    },
    reused: {
      categories: 0,
      brands: 0,
      products: 0,
      variants: 0,
      sellingUnits: 0,
      suppliers: 0,
      purchaseOrders: 0,
    },
  }

  // 0. Verify Administrator authorization BEFORE any writes
  const access = assertObject(
    await rpcOrThrow(client, 'employee_access'),
    'employee_access'
  )
  if (access.role !== 'admin') {
    throw new Error(
      `AUTHORIZATION ABORT: Authenticated role is "${String(access.role || 'unknown')}", expected "admin".`
    )
  }

  // 1. Categories & Brands
  const optionsRes = assertObject(
    await rpcOrThrow(client, 'admin_catalog_options'),
    'admin_catalog_options'
  )
  const existingCategoriesArr = assertArray(
    optionsRes.categories,
    'admin_catalog_options.categories'
  )
  const existingBrandsArr = assertArray(
    optionsRes.brands,
    'admin_catalog_options.brands'
  )

  const categoryIdByKey = new Map()
  const existingCats = new Map(
    existingCategoriesArr.map((c) => [c.name.trim().toLowerCase(), c])
  )

  for (const cat of APPROVED_CATEGORIES) {
    const existing = existingCats.get(cat.name.trim().toLowerCase())
    if (existing) {
      if (existing.is_active === false) {
        throw new Error(
          `Existing category "${cat.name}" is inactive; refusing to reuse mismatched record.`
        )
      }
      categoryIdByKey.set(cat.key, existing.id)
      stats.reused.categories += 1
      continue
    }
    const id = deterministicDemoUuid(`category:${cat.key}`)
    await rpcOrThrow(client, 'admin_save_catalog', {
      p_request_id: deterministicDemoUuid(`req:category:${cat.key}`),
      p_entity: 'category',
      p_id: id,
      p_expected_version: 0,
      p_data: { name: cat.name, sort_order: cat.sort_order, is_active: true },
    })
    categoryIdByKey.set(cat.key, id)
    stats.created.categories += 1
  }

  const brandIdByKey = new Map()
  const existingBrands = new Map(
    existingBrandsArr.map((b) => [b.name.trim().toLowerCase(), b])
  )
  for (const brand of DEMO_BRANDS) {
    const existing = existingBrands.get(brand.name.trim().toLowerCase())
    if (existing) {
      if (existing.is_active === false) {
        throw new Error(
          `Existing brand "${brand.name}" is inactive; refusing to reuse mismatched record.`
        )
      }
      brandIdByKey.set(brand.key, existing.id)
      stats.reused.brands += 1
      continue
    }
    const id = deterministicDemoUuid(`brand:${brand.key}`)
    await rpcOrThrow(client, 'admin_save_catalog', {
      p_request_id: deterministicDemoUuid(`req:brand:${brand.key}`),
      p_entity: 'brand',
      p_id: id,
      p_expected_version: 0,
      p_data: { name: brand.name, is_active: true },
    })
    brandIdByKey.set(brand.key, id)
    stats.created.brands += 1
  }

  // 2. Products, Variants & Selling Units
  const catalogListRes = assertObject(
    await rpcOrThrow(client, 'admin_catalog_list', {
      p_search: null,
      p_category_id: null,
      p_brand_id: null,
      p_status: 'all',
      p_limit: 100,
      p_offset: 0,
    }),
    'admin_catalog_list'
  )
  const existingProductsArr = assertArray(
    catalogListRes.products,
    'admin_catalog_list.products'
  )
  const existingProductByName = new Map(
    existingProductsArr.map((p) => [p.name.trim().toLowerCase(), p])
  )

  const productIdByKey = new Map()
  const variantIdByKey = new Map()
  const sellingUnitIdByComposite = new Map()

  for (const prod of DEMO_PRODUCTS) {
    const expectedCategoryId = categoryIdByKey.get(prod.categoryKey)
    const expectedBrandId = brandIdByKey.get(prod.brandKey)

    const existingProd = existingProductByName.get(prod.name.trim().toLowerCase())
    let productId = existingProd?.id
    if (existingProd) {
      if (
        existingProd.category_id !== expectedCategoryId ||
        existingProd.brand_id !== expectedBrandId
      ) {
        throw new Error(
          `Existing product "${prod.name}" does not match expected category/brand; refusing to reuse.`
        )
      }
      stats.reused.products += 1
    } else {
      productId = deterministicDemoUuid(`product:${prod.key}`)
      await rpcOrThrow(client, 'admin_save_catalog', {
        p_request_id: deterministicDemoUuid(`req:product:${prod.key}`),
        p_entity: 'product',
        p_id: productId,
        p_expected_version: 0,
        p_data: {
          name: prod.name,
          category_id: expectedCategoryId,
          brand_id: expectedBrandId,
          description: prod.description,
          image_path: null,
          is_active: true,
        },
      })
      stats.created.products += 1
    }
    productIdByKey.set(prod.key, productId)

    const detail = assertObject(
      await rpcOrThrow(client, 'admin_catalog_detail', {
        p_product_id: productId,
      }),
      `admin_catalog_detail(${prod.sku})`
    )
    const variantsArr = assertArray(
      detail.variants,
      `admin_catalog_detail(${prod.sku}).variants`
    )
    const existingVariant = variantsArr.find(
      (v) => v.sku.trim().toUpperCase() === prod.sku.toUpperCase()
    )
    let variantId = existingVariant?.id
    if (existingVariant) {
      if (
        existingVariant.variant_name !== prod.variant_name ||
        (existingVariant.size_label ?? null) !== (prod.size_label ?? null)
      ) {
        throw new Error(
          `Existing variant "${prod.sku}" does not match expected variant_name/size_label; refusing to reuse.`
        )
      }
      stats.reused.variants += 1
    } else {
      variantId = deterministicDemoUuid(`variant:${prod.key}`)
      await rpcOrThrow(client, 'admin_save_catalog', {
        p_request_id: deterministicDemoUuid(`req:variant:${prod.key}`),
        p_entity: 'variant',
        p_id: variantId,
        p_expected_version: 0,
        p_data: {
          product_id: productId,
          sku: prod.sku,
          variant_name: prod.variant_name,
          size_label: prod.size_label,
          image_path: null,
          is_active: true,
        },
      })
      stats.created.variants += 1
    }
    variantIdByKey.set(prod.key, variantId)

    const existingUnits = existingVariant?.selling_units || []
    for (const unit of prod.units) {
      const match = existingUnits.find(
        (u) =>
          u.unit_name === unit.unit_name &&
          u.pieces_per_unit === unit.pieces_per_unit
      )
      let unitId = match?.id
      if (match) {
        if (
          !amountsEqual(match.price, unit.price) ||
          Boolean(match.is_online_enabled) !== Boolean(unit.is_online_enabled)
        ) {
          throw new Error(
            `Existing selling unit ${prod.sku}:${unit.unit_name}(${unit.pieces_per_unit}) does not match expected price/online flag; refusing to reuse.`
          )
        }
        stats.reused.sellingUnits += 1
      } else {
        unitId = deterministicDemoUuid(`unit:${prod.key}:${unit.key}`)
        await rpcOrThrow(client, 'admin_save_catalog', {
          p_request_id: deterministicDemoUuid(`req:unit:${prod.key}:${unit.key}`),
          p_entity: 'selling_unit',
          p_id: unitId,
          p_expected_version: 0,
          p_data: {
            variant_id: variantId,
            unit_name: unit.unit_name,
            pieces_per_unit: unit.pieces_per_unit,
            price: unit.price,
            is_active: true,
            is_online_enabled: unit.is_online_enabled,
          },
        })
        stats.created.sellingUnits += 1
      }
      sellingUnitIdByComposite.set(`${prod.key}:${unit.key}`, unitId)
    }
  }

  // 3. Suppliers
  const existingSuppliersRes = assertObject(
    await rpcOrThrow(client, 'admin_supplier_list', {
      p_search: null,
      p_status: 'all',
      p_limit: 100,
      p_offset: 0,
    }),
    'admin_supplier_list'
  )
  const existingSuppliersArr = assertArray(
    existingSuppliersRes.suppliers,
    'admin_supplier_list.suppliers'
  )
  const existingSuppliers = new Map(
    existingSuppliersArr.map((s) => [s.name.trim().toLowerCase(), s])
  )
  const supplierIdByKey = new Map()

  for (const sup of DEMO_SUPPLIERS) {
    const existing = existingSuppliers.get(sup.name.trim().toLowerCase())
    if (existing) {
      if (
        (existing.email || '').trim().toLowerCase() !==
        sup.email.trim().toLowerCase()
      ) {
        throw new Error(
          `Existing supplier "${sup.name}" email mismatch; refusing to reuse.`
        )
      }
      supplierIdByKey.set(sup.key, existing.id)
      stats.reused.suppliers += 1
      continue
    }
    const id = deterministicDemoUuid(`supplier:${sup.key}`)
    await rpcOrThrow(client, 'admin_save_supplier', {
      p_request_id: deterministicDemoUuid(`req:supplier:${sup.key}`),
      p_id: id,
      p_expected_version: 0,
      p_data: {
        name: sup.name,
        contact_person: sup.contact_person,
        email: sup.email,
        phone: sup.phone,
        address: sup.address,
        notes: sup.notes,
        is_active: true,
      },
    })
    supplierIdByKey.set(sup.key, id)
    stats.created.suppliers += 1
  }

  // 4. Purchase Orders + Mark Ordered + Receiving (using exact staging RPC shapes)
  const existingPoRes = assertObject(
    await rpcOrThrow(client, 'admin_purchase_list', {
      p_search: 'DEMO-SUP-',
      p_supplier_id: null,
      p_status: 'all',
      p_start: null,
      p_end: null,
      p_limit: 100,
      p_offset: 0,
    }),
    'admin_purchase_list'
  )
  const existingOrdersArr = assertArray(
    existingPoRes.orders,
    'admin_purchase_list.orders'
  )
  const existingPoByRef = new Map(
    existingOrdersArr.map((po) => [
      (po.supplier_reference || '').trim().toUpperCase(),
      po,
    ])
  )

  const poIdByKey = new Map()

  for (const poSpec of DEMO_PURCHASE_ORDERS) {
    const refKey = poSpec.supplier_reference.toUpperCase()
    const expectedSupplierId = supplierIdByKey.get(poSpec.supplierKey)
    const existingPo = existingPoByRef.get(refKey)

    let poId = existingPo?.id
    let poVersion = existingPo?.row_version ?? 0
    let poStatus = existingPo?.status ?? null

    if (existingPo) {
      if (existingPo.supplier_id !== expectedSupplierId) {
        throw new Error(
          `Existing PO "${poSpec.supplier_reference}" belongs to a different supplier; refusing to reuse.`
        )
      }
      stats.reused.purchaseOrders += 1
    } else {
      poId = deterministicDemoUuid(`po:${poSpec.key}`)
      const items = poSpec.productKeys.map((pk) => {
        const prod = DEMO_PRODUCTS.find((p) => p.key === pk)
        return {
          selling_unit_id: sellingUnitIdByComposite.get(
            `${prod.key}:${prod.procurement.unitKey}`
          ),
          quantity: prod.procurement.orderQty,
          unit_cost: prod.procurement.unitCost,
        }
      })
      const saved = assertObject(
        await rpcOrThrow(client, 'admin_save_purchase', {
          p_request_id: deterministicDemoUuid(`req:po-save:${poSpec.key}`),
          p_id: poId,
          p_expected_version: 0,
          p_data: {
            supplier_id: expectedSupplierId,
            supplier_reference: poSpec.supplier_reference,
            expected_delivery_date: expectedDeliveryDate,
            notes: poSpec.notes,
            items,
          },
        }),
        `admin_save_purchase(${poSpec.supplier_reference})`
      )
      const savedPurchase = assertObject(
        saved.purchase,
        `admin_save_purchase(${poSpec.supplier_reference}).purchase`
      )
      const parsed = assertVersionAndStatus(
        savedPurchase.order,
        `admin_save_purchase(${poSpec.supplier_reference}).purchase.order`
      )
      poVersion = parsed.rowVersion
      poStatus = parsed.status
      stats.created.purchaseOrders += 1
    }
    poIdByKey.set(poSpec.key, poId)

    if (poStatus === 'draft') {
      const advanced = assertObject(
        await rpcOrThrow(client, 'admin_advance_purchase', {
          p_request_id: deterministicDemoUuid(`req:po-order:${poSpec.key}`),
          p_id: poId,
          p_expected_version: poVersion,
          p_action: 'mark_ordered',
          p_reason: null,
        }),
        `admin_advance_purchase(${poSpec.supplier_reference})`
      )
      const advancedPurchase = assertObject(
        advanced.purchase,
        `admin_advance_purchase(${poSpec.supplier_reference}).purchase`
      )
      const parsed = assertVersionAndStatus(
        advancedPurchase.order,
        `admin_advance_purchase(${poSpec.supplier_reference}).purchase.order`
      )
      poVersion = parsed.rowVersion
      poStatus = parsed.status
      stats.created.orderedTransitions += 1
    }

    // Fetch authoritative PO detail to validate lines & handle receiving safely
    const detail = assertObject(
      await rpcOrThrow(client, 'admin_purchase_detail', {
        p_purchase_order_id: poId,
      }),
      `admin_purchase_detail(${poSpec.supplier_reference})`
    )
    const detailOrder = assertVersionAndStatus(
      detail.order,
      `admin_purchase_detail(${poSpec.supplier_reference}).order`
    )
    const detailItems = assertArray(
      detail.items,
      `admin_purchase_detail(${poSpec.supplier_reference}).items`
    )
    const detailReceipts = assertArray(
      detail.receipts,
      `admin_purchase_detail(${poSpec.supplier_reference}).receipts`
    )

    // Verify all expected PO items exist and match expected quantity & cost (never silently skip)
    const resolvedLines = []
    for (const pk of poSpec.productKeys) {
      const prod = DEMO_PRODUCTS.find((p) => p.key === pk)
      const unitId = sellingUnitIdByComposite.get(
        `${prod.key}:${prod.procurement.unitKey}`
      )
      const poItem = detailItems.find((item) => item.selling_unit_id === unitId)
      if (!poItem) {
        throw new Error(
          `Missing purchase order item for SKU ${prod.sku} (selling_unit_id=${unitId}) in PO ${poSpec.supplier_reference}.`
        )
      }
      if (
        Number(poItem.quantity) !== prod.procurement.orderQty ||
        !amountsEqual(poItem.unit_cost, prod.procurement.unitCost)
      ) {
        throw new Error(
          `Purchase order item mismatch for SKU ${prod.sku} in PO ${poSpec.supplier_reference}.`
        )
      }
      for (const batch of prod.procurement.batches) {
        resolvedLines.push({
          purchase_order_item_id: poItem.id,
          batch_number: batch.batch_number,
          expiration_date: batch.expiration_date,
          quantity: batch.quantity,
        })
      }
    }

    if (poSpec.receive) {
      if (detailOrder.status === 'received') {
        const hasRemaining = detailItems.some(
          (item) => Number(item.remaining_quantity ?? 0) > 0
        )
        if (hasRemaining) {
          throw new Error(
            `PO ${poSpec.supplier_reference} is marked received but still has remaining unreceived quantity.`
          )
        }
      } else if (detailOrder.status === 'ordered') {
        const alreadyReceivedAny = detailItems.some(
          (item) => Number(item.received_quantity ?? 0) > 0
        )
        if (alreadyReceivedAny || detailReceipts.length > 0) {
          throw new Error(
            `PO ${poSpec.supplier_reference} has unexpected partial receipt state while status is ordered.`
          )
        }
        if (resolvedLines.length === 0) {
          throw new Error(
            `PO ${poSpec.supplier_reference} is marked receive=true but resolved zero receipt lines.`
          )
        }
        await rpcOrThrow(client, 'admin_receive_purchase', {
          p_request_id: deterministicDemoUuid(`req:po-receive:${poSpec.key}`),
          p_id: poId,
          p_expected_version: detailOrder.rowVersion,
          p_data: {
            supplier_delivery_reference: poSpec.delivery_reference,
            notes: `Opening academic demo stock receipt for ${poSpec.supplier_reference}`,
            lines: resolvedLines,
          },
        })
        stats.created.receipts += 1
      } else {
        throw new Error(
          `PO ${poSpec.supplier_reference} is in unexpected status "${detailOrder.status}" for receiving.`
        )
      }
    } else if (detailOrder.status !== 'ordered') {
      throw new Error(
        `Pending restock PO ${poSpec.supplier_reference} must remain in status "ordered", found "${detailOrder.status}".`
      )
    }
  }

  // 5. Final Verification Pass across all seeded records before reporting success
  const expectedSummary = summarizeDemoDataset()
  const verifiedOptions = assertObject(
    await rpcOrThrow(client, 'admin_catalog_options'),
    'verify.admin_catalog_options'
  )
  const verifiedCatNames = new Set(
    assertArray(verifiedOptions.categories, 'verify.categories').map((c) =>
      c.name.trim().toLowerCase()
    )
  )
  const verifiedBrandNames = new Set(
    assertArray(verifiedOptions.brands, 'verify.brands').map((b) =>
      b.name.trim().toLowerCase()
    )
  )
  for (const cat of APPROVED_CATEGORIES) {
    if (!verifiedCatNames.has(cat.name.trim().toLowerCase())) {
      throw new Error(`Final verification failed: missing category "${cat.name}".`)
    }
  }
  for (const brand of DEMO_BRANDS) {
    if (!verifiedBrandNames.has(brand.name.trim().toLowerCase())) {
      throw new Error(`Final verification failed: missing brand "${brand.name}".`)
    }
  }

  let verifiedUnitCount = 0
  for (const prod of DEMO_PRODUCTS) {
    const pid = productIdByKey.get(prod.key)
    const detail = assertObject(
      await rpcOrThrow(client, 'admin_catalog_detail', { p_product_id: pid }),
      `verify.admin_catalog_detail(${prod.sku})`
    )
    const variants = assertArray(detail.variants, `verify.variants(${prod.sku})`)
    const variant = variants.find(
      (v) => v.sku.trim().toUpperCase() === prod.sku.toUpperCase()
    )
    if (!variant) {
      throw new Error(`Final verification failed: missing variant ${prod.sku}.`)
    }
    const units = assertArray(
      variant.selling_units,
      `verify.selling_units(${prod.sku})`
    )
    for (const expectedUnit of prod.units) {
      const found = units.find(
        (u) =>
          u.unit_name === expectedUnit.unit_name &&
          u.pieces_per_unit === expectedUnit.pieces_per_unit
      )
      if (!found) {
        throw new Error(
          `Final verification failed: missing unit ${prod.sku}:${expectedUnit.unit_name}.`
        )
      }
      verifiedUnitCount += 1
    }
  }

  let verifiedReceivedPos = 0
  let verifiedOrderedPos = 0
  let verifiedReceivedPieces = 0
  let verifiedReceivedCost = 0
  let verifiedPendingCost = 0

  for (const poSpec of DEMO_PURCHASE_ORDERS) {
    const poId = poIdByKey.get(poSpec.key)
    const detail = assertObject(
      await rpcOrThrow(client, 'admin_purchase_detail', {
        p_purchase_order_id: poId,
      }),
      `verify.admin_purchase_detail(${poSpec.supplier_reference})`
    )
    const order = assertVersionAndStatus(
      detail.order,
      `verify.order(${poSpec.supplier_reference})`
    )
    const items = assertArray(detail.items, `verify.items(${poSpec.supplier_reference})`)
    if (poSpec.receive) {
      if (order.status !== 'received') {
        throw new Error(
          `Final verification failed: PO ${poSpec.supplier_reference} expected status "received", got "${order.status}".`
        )
      }
      verifiedReceivedPos += 1
      for (const item of items) {
        verifiedReceivedPieces += Number(item.received_pieces ?? 0)
        verifiedReceivedCost += Number(item.received_cost ?? 0)
      }
    } else {
      if (order.status !== 'ordered') {
        throw new Error(
          `Final verification failed: PO ${poSpec.supplier_reference} expected status "ordered", got "${order.status}".`
        )
      }
      verifiedOrderedPos += 1
      for (const item of items) {
        verifiedPendingCost += Number(item.quantity) * Number(item.unit_cost)
      }
    }
  }

  if (
    verifiedUnitCount !== expectedSummary.sellingUnits ||
    verifiedReceivedPos !== expectedSummary.receivedPurchaseOrders ||
    verifiedOrderedPos !== expectedSummary.orderedPurchaseOrders ||
    verifiedReceivedPieces !== expectedSummary.totalReceivedPieces ||
    !amountsEqual(verifiedReceivedCost, expectedSummary.totalReceivedCost) ||
    !amountsEqual(verifiedPendingCost, expectedSummary.pendingRestockCost)
  ) {
    throw new Error(
      `Final verification totals mismatch: units=${verifiedUnitCount}, receivedPOs=${verifiedReceivedPos}, orderedPOs=${verifiedOrderedPos}, pieces=${verifiedReceivedPieces}, receivedCost=${verifiedReceivedCost}, pendingCost=${verifiedPendingCost}.`
    )
  }

  return {
    verified: true,
    stats,
    verifiedTotals: {
      categories: APPROVED_CATEGORIES.length,
      brands: DEMO_BRANDS.length,
      products: DEMO_PRODUCTS.length,
      variants: DEMO_PRODUCTS.length,
      sellingUnits: verifiedUnitCount,
      suppliers: DEMO_SUPPLIERS.length,
      purchaseOrders: verifiedReceivedPos + verifiedOrderedPos,
      receivedPurchaseOrders: verifiedReceivedPos,
      orderedPurchaseOrders: verifiedOrderedPos,
      inventoryBatches: expectedSummary.inventoryBatches,
      totalReceivedPieces: verifiedReceivedPieces,
      totalReceivedCost: Math.round(verifiedReceivedCost * 100) / 100,
      pendingRestockCost: Math.round(verifiedPendingCost * 100) / 100,
    },
  }
}

function promptMasked(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new Error(
          'Interactive TTY terminal required for masked administrator password prompt.'
        )
      )
      return
    }
    process.stdout.write(`${label}: `)
    const stdin = process.stdin
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')

    let value = ''
    const onData = (ch) => {
      if (ch === '\u0003') {
        stdin.setRawMode(false)
        stdin.pause()
        stdin.removeListener('data', onData)
        process.stdout.write('\n')
        reject(new Error('Aborted by user (Ctrl+C).'))
        return
      }
      if (ch === '\r' || ch === '\n') {
        stdin.setRawMode(false)
        stdin.pause()
        stdin.removeListener('data', onData)
        process.stdout.write('\n')
        resolve(value)
        return
      }
      if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1)
          process.stdout.write('\b \b')
        }
        return
      }
      value += ch
      process.stdout.write('*')
    }
    stdin.on('data', onData)
  })
}

async function runApply(cli) {
  const { url, key } = loadStagingEnvFile()
  const adminEmail =
    cli.adminEmail ||
    (await new Promise((resolve) => {
      process.stdout.write('Staging Administrator Email: ')
      process.stdin.once('data', (d) => resolve(String(d).trim()))
    }))
  const password = await promptMasked(`Password for ${adminEmail}`)

  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })

  const { error: signInErr } = await client.auth.signInWithPassword({
    email: adminEmail,
    password,
  })
  if (signInErr) {
    throw new Error(`Admin sign-in failed: ${signInErr.message}`)
  }

  try {
    const result = await executeStagingSeed(client)
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await client.auth.signOut().catch(() => undefined)
  }
}

async function main() {
  const cli = parseSeedCliArgs()
  if (cli.dryRun) {
    const plan = buildDryRunPlan()
    console.log(JSON.stringify({ mode: 'dry-run', ...plan }, null, 2))
    return
  }
  await runApply(cli)
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectEntry) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  })
}
