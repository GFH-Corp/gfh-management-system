import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAdminPurchaseUnitsResponse } from '../src/utils/adminPurchasingModel.ts'
import { supplierPriceChanges, supplierPriceLabel } from '../src/utils/supplierPrices.ts'

const base = {
  selling_unit_id: crypto.randomUUID(), variant_id: crypto.randomUUID(), unit_name: 'case',
  pieces_per_unit: 24, selling_price: 500, is_online_enabled: true, sku: 'GFH-FOOD',
  variant_name: 'Standard', product_id: crypto.randomUUID(), product_name: 'Food',
  brand_name: 'Brand', category_name: 'Food', supplier_cost: 400, price_source: 'demo', price_version: 1,
}
const id = base.selling_unit_id
const parse = row => parseAdminPurchaseUnitsResponse({ units: [row], total_count: 1, limit: 100, offset: 0 })
const edits = (value, confirmDemo = false) => ({ [id]: { value, confirmDemo } })

test('purchase options show price provenance and never fall back to selling price', () => {
  const [demo] = parse(base).units
  assert.equal(supplierPriceLabel(demo), 'Demo price')
  assert.equal(demo.supplier_cost, 400)
  const [missing] = parse({ ...base, supplier_cost: null, price_source: null, price_version: 0 }).units
  assert.equal(missing.supplier_cost, null)
  assert.equal(supplierPriceLabel(missing), 'Price needed')
  assert.equal(parse({ ...base, supplier_cost: -1 }), null)
  assert.equal(parse({ ...base, price_source: 'unrecognized' }), null)
})

test('only edited case costs are submitted with their size and current version', () => {
  assert.deepEqual(supplierPriceChanges([base], {}).changes, [])
  assert.deepEqual(supplierPriceChanges([base], edits('400.00')).changes, [])
  assert.deepEqual(supplierPriceChanges([base], edits('410.35')).changes, [{
    selling_unit_id: id, pieces_per_unit: 24, unit_cost: 410.35, expected_version: 1,
  }])
  assert.equal(supplierPriceChanges([base], edits('400', true)).changes.length, 1)
  const missing = { ...base, supplier_cost: null, price_source: null, price_version: 0 }
  assert.equal(supplierPriceChanges([missing], edits('250')).changes[0].expected_version, 0)
})

test('an invalid cost stops the entire price change', () => {
  const other = { ...base, selling_unit_id: crypto.randomUUID() }
  for (const value of ['', '0', '-1', '9.001', '1e2', '10000000000']) {
    const result = supplierPriceChanges([other, base], { ...edits(value), [other.selling_unit_id]: { value: '120' } })
    assert.ok(result.error)
    assert.deepEqual(result.changes, [])
  }
})
