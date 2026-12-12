#!/usr/bin/env node
/**
 * GFH Corp — Standalone Local Staging QA Harness (Stages B & C)
 *
 * Security guarantees:
 * - Reads ONLY .env.staging.local and hard-rejects any project other than lgixsxwtvzoqfnkyqbgd.
 * - Uses independent in-memory @supabase/supabase-js clients (persistSession: false).
 * - Prompts for test account passwords privately with masked terminal input.
 * - Never writes passwords to disk, never prints JWT/access tokens, never uses service_role.
 * - Isolated outside src/ so it is never bundled into the Vite production build.
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const EXPECTED_STAGING_REF = 'lgixsxwtvzoqfnkyqbgd'
const EXPECTED_STAGING_HOST = `${EXPECTED_STAGING_REF}.supabase.co`

const ACCOUNTS = {
  admin: 'vitolorenil2004@gmail.com',
  staff: 'vitolorenil502+stagingstaff@gmail.com',
  customer1: 'vitolorenil502@gmail.com',
  customer2: 'vitolorenil502+stagingcustomer@gmail.com',
}

// Known Stage D staging references created earlier in lgixsxwtvzoqfnkyqbgd
const KNOWN_CUSTOMER2_ORDER_ID = '62a1f5af-6c9f-4d6c-84df-9f45aeace1ae'
const KNOWN_ADMIN_POS_SALE_ID = '75dd8824-5455-4799-b9ba-02cfdcbe6ec4'
const KNOWN_STAFF_POS_SALE_ID = 'f28dc5c4-9f35-450a-b8eb-b21ddf6e0e05'

function loadStagingEnv() {
  const envPath = path.resolve(process.cwd(), '.env.staging.local')
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing .env.staging.local in project root.')
  }
  const env = {}
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx <= 0) continue
    const key = trimmed.slice(0, eqIdx).trim()
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '')
    env[key] = val
  }

  const url = env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY missing in .env.staging.local.')
  }

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`Invalid VITE_SUPABASE_URL: ${url}`)
  }

  if (parsed.hostname.toLowerCase() !== EXPECTED_STAGING_HOST) {
    throw new Error(
      `SAFETY ABORT: .env.staging.local points to ${parsed.hostname}, NOT expected staging host ${EXPECTED_STAGING_HOST}.`
    )
  }
  if (!key.startsWith('sb_publishable_') && !key.startsWith('eyJ')) {
    throw new Error('Unexpected API key format in .env.staging.local.')
  }
  if (key.includes('service_role')) {
    throw new Error('SAFETY ABORT: service_role key is forbidden in staging QA harness.')
  }

  return { url, key }
}

function makeInMemoryClient(url, key) {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}

function promptMasked(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Interactive TTY terminal required for masked password prompt.'))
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

function extractOrderRecord(data) {
  if (!data || typeof data !== 'object') return null
  if (data.order && typeof data.order === 'object') return data.order
  if (Array.isArray(data) && data.length === 1 && data[0] && typeof data[0] === 'object') {
    return data[0].order && typeof data[0].order === 'object' ? data[0].order : data[0]
  }
  return data
}

function isNonEmptyUuid(val) {
  return (
    typeof val === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
  )
}

function summarizeError(err) {
  if (!err) return null
  return {
    code: err.code ?? null,
    status: err.status ?? null,
    message: String(err.message ?? err).slice(0, 220),
  }
}

async function runTimed(fn) {
  const startWall = new Date().toISOString()
  const t0 = performance.now()
  try {
    const res = await fn()
    const t1 = performance.now()
    return {
      startWall,
      startMs: Number(t0.toFixed(2)),
      endMs: Number(t1.toFixed(2)),
      durationMs: Number((t1 - t0).toFixed(2)),
      ...res,
    }
  } catch (e) {
    const t1 = performance.now()
    return {
      startWall,
      startMs: Number(t0.toFixed(2)),
      endMs: Number(t1.toFixed(2)),
      durationMs: Number((t1 - t0).toFixed(2)),
      data: null,
      error: e,
    }
  }
}

const results = []
function record(id, description, passed, details) {
  results.push({ id, description, passed, details })
  const tag = passed ? 'PASS' : 'FAIL'
  console.log(`[${tag}] ${id} — ${description}`)
  if (details) {
    console.log(`       ${typeof details === 'string' ? details : JSON.stringify(details)}`)
  }
}

// Original successful staging checkout (retrieved from DB by ChatGPT) — replayed verbatim in C3.
const C3_REPLAY = {
  requestId: '016d2e4c-da90-43f0-b031-e21306d8df56',
  expectedOrderId: 'c9870c40-28da-482d-a37c-49f6d343941f',
  sellingUnitId: 'ea529b19-0a95-4436-8a07-3166618dcb73',
  notes: 'Stage C1 concurrent race (Customer #1)',
}

function buildC3Payload(priceValue) {
  return {
    p_request_id: C3_REPLAY.requestId,
    p_items: [
      {
        quantity: 1,
        selling_unit_id: C3_REPLAY.sellingUnitId,
        expected_unit_price: priceValue,
      },
    ],
    p_fulfillment_method: 'pickup',
    p_payment_method: 'cash_on_pickup',
    p_delivery_address: null,
    p_address_id: null,
    p_notes: C3_REPLAY.notes,
  }
}

async function snapshotState(adminClient, customerId) {
  const [inv, detail, catalog] = await Promise.all([
    adminClient.rpc('admin_inventory_cost_report', {
      p_search: null,
      p_status: 'all',
      p_limit: 50,
      p_offset: 0,
    }),
    adminClient.rpc('admin_customer_detail', {
      p_customer_id: customerId,
      p_limit: 50,
      p_offset: 0,
    }),
    adminClient.rpc('get_catalog_availability'),
  ])
  const perUnit = (catalog.data ?? [])
    .map((u) => `${u.variant_id}:${u.available_pieces}`)
    .sort()
  return {
    errors: [inv.error, detail.error, catalog.error].map(summarizeError).filter(Boolean),
    on_hand: inv.data?.summary?.on_hand ?? null,
    reserved: inv.data?.summary?.reserved ?? null,
    available_unexpired: inv.data?.summary?.available_unexpired ?? null,
    customerOrderCount: detail.data?.total_count ?? null,
    customerOrderIds: (detail.data?.orders ?? []).map((o) => o.id).sort(),
    perUnitAvailable: perUnit,
  }
}

async function runTargetedC3C4(url, key) {
  console.log('=== GFH Corp Targeted Follow-Up: C3 (checkout replay) & C4 (stale version) (lgixsxwtvzoqfnkyqbgd) ===')
  console.log('Does NOT rerun C1/C2 races and creates NO new orders, sales or reservations.\n')

  console.log('Enter passwords privately (masked, never logged or saved):')
  const adminPw = await promptMasked(`  Admin (${ACCOUNTS.admin})`)
  const cust1Pw = await promptMasked(`  Customer #1 (${ACCOUNTS.customer1})`)
  console.log('')

  const adminClient = makeInMemoryClient(url, key)
  const customer1Client = makeInMemoryClient(url, key)
  const [aAuth, cAuth] = await Promise.all([
    adminClient.auth.signInWithPassword({ email: ACCOUNTS.admin, password: adminPw }),
    customer1Client.auth.signInWithPassword({ email: ACCOUNTS.customer1, password: cust1Pw }),
  ])
  if (aAuth.error || !aAuth.data?.user) {
    throw new Error(`Admin sign-in failed: ${aAuth.error?.message || 'no user'}`)
  }
  if (cAuth.error || !cAuth.data?.user) {
    throw new Error(`Customer #1 sign-in failed: ${cAuth.error?.message || 'no user'}`)
  }
  const customerId = cAuth.data.user.id

  // ---- C3: genuine customer checkout replay ----
  const before = await snapshotState(adminClient, customerId)
  const hadOriginal = before.customerOrderIds.includes(C3_REPLAY.expectedOrderId)

  // Exact parameters as supplied (numeric 150). If the backend reports a request conflict
  // due only to price representation, retry with the app's string format; both reuse the
  // same UUID so neither variant can create a second order.
  let variant = 'numeric'
  let replayRes = await customer1Client.rpc('place_customer_order', buildC3Payload(150))
  if (replayRes.error && /CONFLICT|INVALID_ORDER_REQUEST/i.test(String(replayRes.error.message))) {
    variant = 'string-2dp'
    replayRes = await customer1Client.rpc('place_customer_order', buildC3Payload('150.00'))
  }

  const replayedOrder = extractOrderRecord(replayRes.data)
  const replayId = replayedOrder?.id ?? null
  const after = await snapshotState(adminClient, customerId)

  const c3Ok =
    hadOriginal &&
    !replayRes.error &&
    isNonEmptyUuid(replayId) &&
    replayId === C3_REPLAY.expectedOrderId &&
    replayRes.data?.replayed === true &&
    before.errors.length === 0 &&
    after.errors.length === 0 &&
    after.customerOrderCount === before.customerOrderCount &&
    JSON.stringify(after.customerOrderIds) === JSON.stringify(before.customerOrderIds) &&
    after.on_hand === before.on_hand &&
    after.reserved === before.reserved &&
    after.available_unexpired === before.available_unexpired &&
    JSON.stringify(after.perUnitAvailable) === JSON.stringify(before.perUnitAvailable)

  record(
    'C3',
    'Genuine Customer #1 checkout replay (original request UUID) returns expected order, replayed=true, no new order/reservation, stock unchanged',
    c3Ok,
    {
      requestId: C3_REPLAY.requestId,
      payloadVariantUsed: variant,
      originalOrderPresentBefore: hadOriginal,
      expectedOrderId: C3_REPLAY.expectedOrderId,
      replayedOrderId: replayId,
      orderNumber: replayedOrder?.order_number ?? null,
      replayedFlag: replayRes.data?.replayed ?? null,
      replayError: summarizeError(replayRes.error),
      before,
      after,
    }
  )

  // ---- C4 prerequisites ----
  const staffListRes = await adminClient.rpc('admin_staff_list', {
    p_search: ACCOUNTS.staff,
    p_status: 'all',
    p_limit: 5,
    p_offset: 0,
  })
  const staffRow = staffListRes.data?.staff?.[0]
  if (!staffRow) {
    throw new Error('Could not find QA Staging Staff Cashier in admin_staff_list.')
  }
  const v2 = staffRow.row_version


  // C4: Genuinely stale positive row_version rejected with GFH_ADMIN_VERSION_CHANGED and target unchanged
  const currentVersion = Number(v2 ?? staffRow.row_version)
  const staleVersion = currentVersion - 1
  if (staleVersion < 1) {
    throw new Error(`Expected currentVersion >= 2 for stale positive version check, got ${currentVersion}`)
  }
  const staleRes = await adminClient.rpc('admin_staff_action', {
    p_request_id: crypto.randomUUID(),
    p_id: staffRow.id,
    p_expected_version: staleVersion,
    p_action: 'rename',
    p_data: { display_name: 'Stale Version Should Fail' },
  })
  const verifyList = await adminClient.rpc('admin_staff_list', {
    p_search: ACCOUNTS.staff,
    p_status: 'all',
    p_limit: 5,
    p_offset: 0,
  })
  const afterStaff = verifyList.data?.staff?.[0]
  const unchanged =
    afterStaff?.row_version === currentVersion &&
    afterStaff?.display_name === staffRow.display_name
  record(
    'C4',
    'Stale positive row-version mutation rejected (GFH_ADMIN_VERSION_CHANGED) with target record unchanged',
    Boolean(
      staleRes.error &&
        String(staleRes.error.message).includes('GFH_ADMIN_VERSION_CHANGED') &&
        unchanged
    ),
    {
      currentVersion,
      sentStaleVersion: staleVersion,
      afterVersion: afterStaff?.row_version ?? null,
      afterDisplayName: afterStaff?.display_name ?? null,
      unchanged,
      error: summarizeError(staleRes.error),
    }
  )

  const outFile = path.resolve(process.cwd(), 'staging-qa-report-c3-c4-20261209.json')
  const summary = {
    executedAt: new Date().toISOString(),
    mode: 'c3-c4-only',
    projectRef: EXPECTED_STAGING_REF,
    totalChecks: results.length,
    passed: results.filter((r) => r.passed).length,
    failed: results.filter((r) => !r.passed).length,
    results,
  }
  fs.writeFileSync(outFile, JSON.stringify(summary, null, 2) + '\n', 'utf8')
  console.log(`\n=== TARGETED SUMMARY: ${summary.passed}/${summary.totalChecks} PASSED ===`)
  console.log(`Saved token-free report to: ${outFile}`)
  if (summary.failed > 0) process.exitCode = 1
}

async function main() {
  const { url, key } = loadStagingEnv()
  if (process.argv.includes('--c3-c4-only')) {
    return runTargetedC3C4(url, key)
  }
  console.log('=== GFH Corp Isolated Staging QA Harness (lgixsxwtvzoqfnkyqbgd) ===')
  console.log(`Verified target: ${url} (in-memory clients, zero session persistence)\n`)

  console.log('Enter passwords privately (masked, never logged or saved):')
  const adminPw = await promptMasked(`  Admin (${ACCOUNTS.admin})`)
  const staffPw = await promptMasked(`  Staff (${ACCOUNTS.staff})`)
  const cust1Pw = await promptMasked(`  Customer #1 (${ACCOUNTS.customer1})`)
  const cust2Pw = await promptMasked(`  Customer #2 (${ACCOUNTS.customer2})`)
  console.log('')

  const adminClient = makeInMemoryClient(url, key)
  const staffClientOld = makeInMemoryClient(url, key)
  const customer1Client = makeInMemoryClient(url, key)
  const customer2Client = makeInMemoryClient(url, key)

  const [aAuth, sAuth, c1Auth, c2Auth] = await Promise.all([
    adminClient.auth.signInWithPassword({ email: ACCOUNTS.admin, password: adminPw }),
    staffClientOld.auth.signInWithPassword({ email: ACCOUNTS.staff, password: staffPw }),
    customer1Client.auth.signInWithPassword({ email: ACCOUNTS.customer1, password: cust1Pw }),
    customer2Client.auth.signInWithPassword({ email: ACCOUNTS.customer2, password: cust2Pw }),
  ])

  for (const [label, res] of [
    ['Admin', aAuth],
    ['Staff', sAuth],
    ['Customer #1', c1Auth],
    ['Customer #2', c2Auth],
  ]) {
    if (res.error || !res.data?.user) {
      throw new Error(`${label} sign-in failed: ${res.error?.message || 'no user'}`)
    }
  }
  console.log('All 4 independent in-memory sessions authenticated successfully.\n')

  // =========================================================================
  // STAGE B — Direct API Security & Authorization
  // =========================================================================
  console.log('--- Stage B: Backend API Authorization & Session Isolation ---')

  const restrictedAdminCalls = [
    ['admin_financial_report', { p_start: '2026-12-09', p_end: '2026-12-09', p_channel: null }],
    ['admin_sales_ledger', { p_start: '2026-12-09', p_end: '2026-12-09', p_channel: null, p_search: null, p_cost_status: 'all', p_limit: 5, p_offset: 0 }],
    ['admin_purchase_list', { p_search: null, p_status: 'all', p_supplier_id: null, p_limit: 5, p_offset: 0 }],
    ['admin_inventory_cost_report', { p_search: null, p_status: 'all', p_limit: 5, p_offset: 0 }],
    ['admin_staff_list', { p_search: null, p_status: 'all', p_limit: 5, p_offset: 0 }],
  ]

  // B1: Customer direct calls to Admin & POS RPCs
  const custRpcResults = {}
  let custAllBlocked = true
  for (const [rpc, args] of [...restrictedAdminCalls, ['pos_catalog', { p_search: null, p_category_id: null, p_brand_id: null, p_limit: 5, p_offset: 0 }]]) {
    const { error } = await customer1Client.rpc(rpc, args)
    custRpcResults[rpc] = error ? error.message : 'UNEXPECTED_SUCCESS'
    if (!error) custAllBlocked = false
  }
  record('B1', 'Direct Customer calls to restricted Admin & POS RPCs rejected', custAllBlocked, custRpcResults)

  // B2: Staff direct calls to restricted Admin RPCs
  const staffRpcResults = {}
  let staffAllBlocked = true
  for (const [rpc, args] of restrictedAdminCalls) {
    const { error } = await staffClientOld.rpc(rpc, args)
    staffRpcResults[rpc] = error ? error.message : 'UNEXPECTED_SUCCESS'
    if (!error) staffAllBlocked = false
  }
  record('B2', 'Direct Staff calls to restricted Admin RPCs rejected', staffAllBlocked, staffRpcResults)

  // B3: Unauthorized Storage upload to gfh-product-images
  const tinyPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
  const cUpload = await customer1Client.storage
    .from('gfh-product-images')
    .upload(`qa-unauth-customer-${Date.now()}.png`, tinyPng, { contentType: 'image/png' })
  const sUpload = await staffClientOld.storage
    .from('gfh-product-images')
    .upload(`qa-unauth-staff-${Date.now()}.png`, tinyPng, { contentType: 'image/png' })
  record(
    'B3',
    'Unauthorized gfh-product-images Storage uploads rejected for Customer & Staff',
    Boolean(cUpload.error && sUpload.error),
    { customer: summarizeError(cUpload.error), staff: summarizeError(sUpload.error) }
  )

  // B4: Customer #1 cannot read Customer #2's order
  const c1ForeignOrder = await customer1Client.rpc('get_customer_order', {
    p_order_id: KNOWN_CUSTOMER2_ORDER_ID,
  })
  record(
    'B4',
    'Customer #1 cannot access Customer #2 order (ownership isolation)',
    Boolean(c1ForeignOrder.error || !c1ForeignOrder.data),
    { error: summarizeError(c1ForeignOrder.error), hasData: Boolean(c1ForeignOrder.data) }
  )

  // B5: Staff cannot read Admin's POS receipt & pos_sales_list returns only own receipts
  const staffAdminReceipt = await staffClientOld.rpc('pos_sale_detail', {
    p_sale_id: KNOWN_ADMIN_POS_SALE_ID,
  })
  const staffOwnList = await staffClientOld.rpc('pos_sales_list', {
    p_search: null,
    p_start: null,
    p_end: null,
    p_limit: 25,
    p_offset: 0,
  })
  const staffSaleIds = (staffOwnList.data?.sales ?? []).map((s) => s.id)
  const receiptIsolationOk =
    Boolean(staffAdminReceipt.error) &&
    !staffOwnList.error &&
    staffSaleIds.includes(KNOWN_STAFF_POS_SALE_ID) &&
    !staffSaleIds.includes(KNOWN_ADMIN_POS_SALE_ID)
  record('B5', 'Staff receipt ownership isolation (Admin receipt blocked, own list scoped)', receiptIsolationOk, {
    adminReceiptError: summarizeError(staffAdminReceipt.error),
    staffListIds: staffSaleIds,
  })

  // B6 & B7: Live Staff suspension rejection + Pre-reactivation old-session rejection + Fresh login succeeds
  const staffListRes = await adminClient.rpc('admin_staff_list', {
    p_search: ACCOUNTS.staff,
    p_status: 'all',
    p_limit: 5,
    p_offset: 0,
  })
  const staffRow = staffListRes.data?.staff?.[0]
  if (!staffRow) {
    throw new Error('Could not find QA Staging Staff Cashier in admin_staff_list.')
  }

  // Suspend while staffClientOld is open
  const suspendRes = await adminClient.rpc('admin_staff_action', {
    p_request_id: crypto.randomUUID(),
    p_id: staffRow.id,
    p_expected_version: staffRow.row_version,
    p_action: 'suspend',
    p_data: { reason: 'Staging harness live suspension test' },
  })
  const suspendedVersion = suspendRes.data?.staff?.row_version
  const oldWhileSuspended = await staffClientOld.rpc('employee_access')
  const oldCatalogSuspended = await staffClientOld.rpc('pos_catalog', {
    p_search: null,
    p_category_id: null,
    p_brand_id: null,
    p_limit: 5,
    p_offset: 0,
  })
  record(
    'B6',
    'Open Staff session immediately rejected after Admin suspension',
    Boolean(!suspendRes.error && oldWhileSuspended.error && oldCatalogSuspended.error),
    {
      suspendedVersion,
      employee_access: summarizeError(oldWhileSuspended.error),
      pos_catalog: summarizeError(oldCatalogSuspended.error),
    }
  )

  // Reactivate — old session (created before access_since) must STILL be rejected
  const reactivateRes = await adminClient.rpc('admin_staff_action', {
    p_request_id: crypto.randomUUID(),
    p_id: staffRow.id,
    p_expected_version: suspendedVersion,
    p_action: 'reactivate',
    p_data: { reason: 'Staging harness reactivation access_since epoch test' },
  })
  const reactivatedVersion = reactivateRes.data?.staff?.row_version
  const oldAfterReactivate = await staffClientOld.rpc('employee_access')
  record(
    'B7a',
    'Pre-reactivation Staff session rejected after reactivation (access_since epoch)',
    Boolean(!reactivateRes.error && oldAfterReactivate.error),
    {
      reactivatedVersion,
      oldSessionError: summarizeError(oldAfterReactivate.error),
    }
  )

  // Fresh Staff login must succeed
  const staffClientFresh = makeInMemoryClient(url, key)
  const freshAuth = await staffClientFresh.auth.signInWithPassword({
    email: ACCOUNTS.staff,
    password: staffPw,
  })
  const freshAccess = await staffClientFresh.rpc('employee_access')
  record(
    'B7b',
    'Fresh Staff login after reactivation succeeds',
    Boolean(!freshAuth.error && !freshAccess.error && freshAccess.data?.role === 'staff'),
    {
      role: freshAccess.data?.role ?? null,
      permissions: freshAccess.data?.permissions ?? null,
      error: summarizeError(freshAuth.error || freshAccess.error),
    }
  )

  // =========================================================================
  // STAGE C — True Overlapping Concurrency, Idempotency & Stale Version
  // =========================================================================
  console.log('\n--- Stage C: Overlapping Concurrency, Idempotency & Stale Version ---')

  const catalogRes = await staffClientFresh.rpc('pos_catalog', {
    p_search: null,
    p_category_id: null,
    p_brand_id: null,
    p_limit: 50,
    p_offset: 0,
  })
  const units = catalogRes.data?.units ?? []
  const raceOnlineCase = units.find(
    (u) => u.sku === 'STAGE-RACE-ONLINE-001' && u.unit_name === 'case'
  )
  const raceSharedCase = units.find(
    (u) => u.sku === 'STAGE-RACE-SHARED-001' && String(u.unit_name).toLowerCase() === 'case'
  )

  if (!raceOnlineCase || !raceSharedCase || ![raceOnlineCase, raceSharedCase].every(u => u.is_online_enabled && u.available_units === 1)) {
    throw new Error('Race fixtures need an online-enabled case with exactly one complete case available on each QA variant.')
  }

  // C1: Two Customers competing simultaneously for the last complete case of STAGE-RACE-ONLINE-001
  const c1ReqId = crypto.randomUUID()
  const c2ReqId = crypto.randomUUID()
  const c1Payload = {
    p_request_id: c1ReqId,
    p_items: [
      {
        selling_unit_id: raceOnlineCase.selling_unit_id,
        quantity: 1,
        expected_unit_price: Number(raceOnlineCase.unit_price).toFixed(2),
      },
    ],
    p_fulfillment_method: 'pickup',
    p_payment_method: 'cash_on_pickup',
    p_delivery_address: null,
    p_notes: 'Stage C1 concurrent race (Customer #1)',
    p_address_id: null,
  }
  const c2Payload = {
    p_request_id: c2ReqId,
    p_items: [
      {
        selling_unit_id: raceOnlineCase.selling_unit_id,
        quantity: 1,
        expected_unit_price: Number(raceOnlineCase.unit_price).toFixed(2),
      },
    ],
    p_fulfillment_method: 'pickup',
    p_payment_method: 'cash_on_pickup',
    p_delivery_address: null,
    p_notes: 'Stage C1 concurrent race (Customer #2)',
    p_address_id: null,
  }

  const [rOnline1, rOnline2] = await Promise.all([
    runTimed(() => customer1Client.rpc('place_customer_order', c1Payload)),
    runTimed(() => customer2Client.rpc('place_customer_order', c2Payload)),
  ])
  const c1Overlapped = Math.max(rOnline1.startMs, rOnline2.startMs) < Math.min(rOnline1.endMs, rOnline2.endMs)
  const c1Successes = [!rOnline1.error, !rOnline2.error].filter(Boolean).length
  const c1Order1 = extractOrderRecord(rOnline1.data)
  const c1Order2 = extractOrderRecord(rOnline2.data)
  const c1Winner = !rOnline1.error
    ? { actor: 'Customer #1', client: customer1Client, payload: c1Payload, order: c1Order1 }
    : !rOnline2.error
      ? { actor: 'Customer #2', client: customer2Client, payload: c2Payload, order: c1Order2 }
      : null

  record('C1', 'STAGE-RACE-ONLINE-001 simultaneous checkout race (exactly 1 wins, overlapping)', c1Successes === 1 && c1Overlapped, {
    overlapped: c1Overlapped,
    customer1: {
      ok: !rOnline1.error,
      startMs: rOnline1.startMs,
      endMs: rOnline1.endMs,
      durationMs: rOnline1.durationMs,
      order_number: c1Order1?.order_number ?? null,
      order_id: c1Order1?.id ?? null,
      error: summarizeError(rOnline1.error),
    },
    customer2: {
      ok: !rOnline2.error,
      startMs: rOnline2.startMs,
      endMs: rOnline2.endMs,
      durationMs: rOnline2.durationMs,
      order_number: c1Order2?.order_number ?? null,
      order_id: c1Order2?.id ?? null,
      error: summarizeError(rOnline2.error),
    },
  })

  // C2: Online checkout (one complete case) vs Staff POS (one complete case) on STAGE-RACE-SHARED-001
  const sharedOnlineReqId = crypto.randomUUID()
  const sharedPosReqId = crypto.randomUUID()
  const sharedOnlinePayload = {
    p_request_id: sharedOnlineReqId,
    p_items: [
      {
        selling_unit_id: raceSharedCase.selling_unit_id,
        quantity: 1,
        expected_unit_price: Number(raceSharedCase.unit_price).toFixed(2),
      },
    ],
    p_fulfillment_method: 'pickup',
    p_payment_method: 'cash_on_pickup',
    p_delivery_address: null,
    p_notes: 'Stage C2 concurrent race (online case)',
    p_address_id: null,
  }
  const sharedPosPayload = {
    p_request_id: sharedPosReqId,
    p_data: {
      customer_name: 'Stage C2 Concurrent POS Buyer',
      cash_received: Number(raceSharedCase.unit_price),
      items: [
        {
          selling_unit_id: raceSharedCase.selling_unit_id,
          quantity: 1,
          expected_unit_price: Number(raceSharedCase.unit_price),
        },
      ],
    },
  }

  const [rSharedOnline, rSharedPos] = await Promise.all([
    runTimed(() => customer1Client.rpc('place_customer_order', sharedOnlinePayload)),
    runTimed(() => staffClientFresh.rpc('pos_complete_sale', sharedPosPayload)),
  ])
  const c2Overlapped = Math.max(rSharedOnline.startMs, rSharedPos.startMs) < Math.min(rSharedOnline.endMs, rSharedPos.endMs)
  const c2Successes = [!rSharedOnline.error, !rSharedPos.error].filter(Boolean).length
  record('C2', 'STAGE-RACE-SHARED-001 simultaneous Online vs POS race (exactly 1 wins, overlapping)', c2Successes === 1 && c2Overlapped, {
    overlapped: c2Overlapped,
    online1Case: {
      ok: !rSharedOnline.error,
      startMs: rSharedOnline.startMs,
      endMs: rSharedOnline.endMs,
      durationMs: rSharedOnline.durationMs,
      order_number: rSharedOnline.data?.order_number ?? null,
      order_id: rSharedOnline.data?.id ?? null,
      error: summarizeError(rSharedOnline.error),
    },
    pos1Case: {
      ok: !rSharedPos.error,
      startMs: rSharedPos.startMs,
      endMs: rSharedPos.endMs,
      durationMs: rSharedPos.durationMs,
      sale_number: rSharedPos.data?.receipt?.sale?.sale_number ?? null,
      sale_id: rSharedPos.data?.receipt?.sale?.id ?? null,
      error: summarizeError(rSharedPos.error),
    },
  })

  // C3: Duplicate request idempotency replay (strict non-null matching UUIDs)
  if (c1Winner) {
    const replayRes = await c1Winner.client.rpc('place_customer_order', c1Winner.payload)
    const replayedOrder = extractOrderRecord(replayRes.data)
    const origId = c1Winner.order?.id ?? null
    const replayId = replayedOrder?.id ?? null
    const sameOrder =
      !replayRes.error &&
      isNonEmptyUuid(origId) &&
      isNonEmptyUuid(replayId) &&
      origId === replayId
    record('C3', 'Duplicate request UUID idempotency replay returns identical non-null order without duplication', sameOrder, {
      actor: c1Winner.actor,
      originalOrderId: origId,
      replayedOrderId: replayId,
      orderNumber: replayedOrder?.order_number ?? null,
      replayedFlag: replayRes.data?.replayed ?? null,
      error: summarizeError(replayRes.error),
    })
  } else {
    record('C3', 'Duplicate request UUID idempotency replay', false, 'Skipped because C1 had no winner')
  }

  // C4: Stale positive row-version mutation rejection (GFH_ADMIN_VERSION_CHANGED)
  const beforeStaleList = await adminClient.rpc('admin_staff_list', {
    p_search: ACCOUNTS.staff,
    p_status: 'all',
    p_limit: 5,
    p_offset: 0,
  })
  const currentStaff = beforeStaleList.data?.staff?.[0]
  const staleVersion = Math.max(1, Number(currentStaff?.row_version ?? 2) - 1)
  const staleRes = await adminClient.rpc('admin_staff_action', {
    p_request_id: crypto.randomUUID(),
    p_id: currentStaff.id,
    p_expected_version: staleVersion,
    p_action: 'rename',
    p_data: { display_name: 'Stale Version Should Fail' },
  })
  const afterStaleList = await adminClient.rpc('admin_staff_list', {
    p_search: ACCOUNTS.staff,
    p_status: 'all',
    p_limit: 5,
    p_offset: 0,
  })
  const afterStaff = afterStaleList.data?.staff?.[0]
  const unchanged =
    afterStaff?.row_version === currentStaff?.row_version &&
    afterStaff?.display_name === currentStaff?.display_name
  record(
    'C4',
    'Stale positive row-version mutation rejected (GFH_ADMIN_VERSION_CHANGED) with target record unchanged',
    Boolean(
      staleRes.error &&
        String(staleRes.error.message).includes('GFH_ADMIN_VERSION_CHANGED') &&
        unchanged
    ),
    {
      currentVersion: currentStaff?.row_version ?? null,
      sentStaleVersion: staleVersion,
      afterVersion: afterStaff?.row_version ?? null,
      displayNameUnchanged: afterStaff?.display_name === currentStaff?.display_name,
      error: summarizeError(staleRes.error),
    }
  )

  // Save token-free summary JSON
  const outFile = path.resolve(process.cwd(), 'staging-qa-report-phase9.json')
  const summary = {
    executedAt: new Date().toISOString(),
    projectRef: EXPECTED_STAGING_REF,
    totalChecks: results.length,
    passed: results.filter((r) => r.passed).length,
    failed: results.filter((r) => !r.passed).length,
    results,
  }
  fs.writeFileSync(outFile, JSON.stringify(summary, null, 2) + '\n', 'utf8')
  console.log(`\n=== SUMMARY: ${summary.passed}/${summary.totalChecks} PASSED ===`)
  console.log(`Saved token-free report to: ${outFile}`)
  if (summary.failed > 0) process.exitCode = 1
}

main().catch((err) => {
  console.error('HARNESS ERROR:', err.message || err)
  process.exitCode = 1
})
