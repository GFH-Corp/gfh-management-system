// Run with Node 24 or newer using node --test tests/delivery-rates.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { matchArea, provinceName, requiresHandoff } from '../src/utils/deliveryArea.ts'
import { classifyOrderError } from '../src/utils/orderModel.ts'
import { getAdminCombinedActionPlan } from '../src/utils/orderFulfillmentModel.ts'
import { deriveQuotationBadge, createFrozenWorkflowSubmission } from '../src/utils/orderWorkflowModel.ts'

const sql = readFileSync(new URL('../supabase/migrations/20261219144525_gfh_negros_delivery_rates.sql', import.meta.url), 'utf8')
const rows = [...sql.matchAll(/^\('(\d{10})','([^']+)','([^']+)',(\d+)\)/gm)]
  .map(([, code, city, barangay, fee]) => ({ code, city, barangay, fee: Number(fee), enabled: true, revision: 1 }))

test('all seeded areas match uniquely, including the Silay exceptions and Bacolod', () => {
  assert.equal(rows.length, 662)
  assert.equal(new Set(rows.map(r => r.code)).size, 662)
  assert.equal(new Set(rows.map(r => r.city)).size, 32)
  assert.equal(rows.filter(r => r.city === 'Bacolod City' && r.fee === 150).length, 61)
  const mainland = []
  for (const row of rows) {
    assert.equal(matchArea(rows, provinceName, row.city, row.barangay).rate, row)
    if (row.city === 'Silay City') {
      const fee = row.barangay === 'Patag' ? 150 : ['Guimbala-on','Kapitan Ramon'].includes(row.barangay) ? 100 : 50
      assert.equal(row.fee, fee)
    }
    if (requiresHandoff(row.code)) mainland.push(row.barangay)
  }
  assert.deepEqual(mainland.sort(), ['Ermita', 'Molocaboc', 'San Juan'])
})

test('old saved address names match only supported, active areas', () => {
  const area = matchArea(rows, provinceName, 'City of Bacolod', 'Brgy. 1').rate
  assert.equal(area.fee, 150)
  assert.equal(matchArea(rows, 'Negros Oriental', area.city, area.barangay).rate, null)
  assert.equal(matchArea([{...area, enabled: false}], provinceName, area.city, area.barangay).rate, null)
  assert.equal(matchArea(rows, provinceName, 'Silay', 'Brgy. Balaring').rate.fee, 50)
  assert.equal(matchArea(rows, provinceName, 'Silay', '').rate, null)
  for (const message of ['GFH_RATE_CHANGED', 'GFH_AREA_UNAVAILABLE', 'GFH_RATE_REQUIRED']) {
    assert.equal(classifyOrderError({ message, code: '22023' }).disposition, 'definitive_reject')
  }
})

test('admin confirms the agreed amount without quoting again, legacy orders keep their quote action', () => {
  const orderId = randomUUID()
  const current = {order_id:orderId, fulfillment_method:'delivery', status:'pending_confirmation',
    version:0, subtotal:2500, delivery_fee:150, total:2650, quote:null,
    reservation_expired:false, payment_review_required:false, allowed_actions:['confirm_delivery','cancel']}
  const primary = w => getAdminCombinedActionPlan(orderId, w, {...w, allowed_actions:[],inventory_review_required:false}).phase62Primary
  assert.equal(deriveQuotationBadge(current, 'customer'), null)
  assert.deepEqual(primary(current).map(a => a.action), ['confirm_delivery'])
  const {payload} = createFrozenWorkflowSubmission({orderId, ownerId:randomUUID(), action:'confirm_delivery', expectedVersion:0, deliveryFee:999})
  assert.equal(payload.p_delivery_fee, null)
  const old = {...current, delivery_fee:null, total:null, allowed_actions:['quote_delivery','cancel']}
  assert.equal(deriveQuotationBadge(old,'customer').label, 'Awaiting delivery quotation')
  assert.equal(primary(old)[0].action, 'quote_delivery')
})
