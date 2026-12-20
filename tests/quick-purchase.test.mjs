import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preparePurchase, newBatchNumber } from '../src/utils/quickPurchase.ts'
import { computePurchaseDraftTotals, formatPurchaseStatus } from '../src/utils/adminPurchasingModel.ts'

const line = {
  sellingUnitId: crypto.randomUUID(), piecesPerUnit: 24, quantityRaw: '3',
  unitCostRaw: '104.35', batchNumber: newBatchNumber(), expirationDate: '2027-01-15',
}
const form = {
  supplierId: crypto.randomUUID(), supplierReference: '', notes: '', expectedDeliveryDate: '2026-12-25',
  manilaToday: '2026-12-20', received: true, lines: [line],
}

test('pending saves an ordered purchase without receipt data', () => {
  const result = preparePurchase({ ...form, received: false, lines: [{ ...line, expirationDate: '' }] })
  assert.equal(result.ok, true)
  assert.equal(result.request.p_received, false)
  assert.deepEqual(result.request.p_lots, [])
  assert.equal(result.request.p_data.expected_delivery_date, '2026-12-25')
  assert.equal(formatPurchaseStatus('ordered').label, 'Pending')
})

test('full receipt links one dated batch per case ID and preserves exact cost', () => {
  const result = preparePurchase(form)
  assert.equal(result.ok, true)
  const request = result.request
  assert.equal(request.p_received, true)
  assert.equal(request.p_data.expected_delivery_date, null)
  assert.deepEqual(request.p_data.items, [{ selling_unit_id: line.sellingUnitId, quantity: 3, unit_cost: 104.35 }])
  assert.deepEqual(request.p_lots, [{
    selling_unit_id: line.sellingUnitId, batch_number: line.batchNumber, expiration_date: line.expirationDate,
  }])
  assert.match(line.batchNumber, /^GFH-[0-9A-F]{12}$/)
  assert.notEqual(line.batchNumber, newBatchNumber())
  const totals = computePurchaseDraftTotals(form.lines)
  assert.equal(totals.totalCents, 31305)
  assert.equal(totals.totalPieces, 72)
})

test('received purchases require a batch and a future expiration for each item', () => {
  for (const patch of [{ batchNumber: '' }, { expirationDate: '' }, { expirationDate: form.manilaToday }, { expirationDate: '2026-01-01' }]) {
    assert.equal(preparePurchase({ ...form, lines: [line, { ...line, sellingUnitId: crypto.randomUUID(), ...patch }] }).ok, false)
  }
})

test('reject missing supplier, repeated cases, empty orders and invalid amounts', () => {
  for (const patch of [{ supplierId: '' }, { lines: [line, line] }, { lines: [] }]) {
    assert.equal(preparePurchase({ ...form, ...patch }).ok, false)
  }
  for (const patch of [{ quantityRaw: '1.2' }, { quantityRaw: '0' }, { unitCostRaw: '0' }, { unitCostRaw: '25.345' }]) {
    assert.equal(preparePurchase({ ...form, lines: [{ ...line, ...patch }] }).ok, false)
  }
})
