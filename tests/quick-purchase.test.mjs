import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preparePurchase, newBatchNumber, selectedCaseRows } from '../src/utils/quickPurchase.ts'
import { computePurchaseDraftTotals, formatPurchaseStatus, parseAdminSupplierListResponse, createFrozenSupplierSubmission } from '../src/utils/adminPurchasingModel.ts'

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

test('only entered quantities are included in the purchase and expiration checks', () => {
  const rows = selectedCaseRows([
    { ...line, cases: '', expirationDate: '' },
    { ...line, cases: '0', expirationDate: '' },
    { ...line, cases: '2' },
    { ...line, sellingUnitId: crypto.randomUUID(), cases: '5' },
  ])
  const lines = rows.map(row => ({ ...row, quantityRaw: row.cases }))
  const result = preparePurchase({ ...form, lines })
  assert.equal(result.ok, true)
  assert.deepEqual(result.request.p_data.items.map(i => i.quantity), [2, 5])
  assert.equal(result.request.p_lots.length, 2)
  assert.equal(computePurchaseDraftTotals(lines).totalPieces, 168)
})

test('supplier brand links use IDs and survive a supplier rename', () => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  const response = {
    limit: 100, offset: 0, total_count: 1, counts: { total: 1, active: 1, inactive: 0 },
    brand_options: ids.map((id, i) => ({ id, name: 'Brand ' + i, is_active: true })),
    suppliers: [{ id: form.supplierId, name: 'Distributor', is_active: true,
      created_at: '2026-12-01', row_version: 1, brand_ids: ids }],
  }
  const parsed = parseAdminSupplierListResponse(response)
  assert.deepEqual(parsed.brand_options, response.brand_options)
  const supplier = parsed.suppliers[0]
  const save = createFrozenSupplierSubmission({
    ownerId: crypto.randomUUID(), expectedVersion: 1, supplierId: supplier.id,
    data: { name: 'Renamed', brand_ids: supplier.brand_ids },
  })
  assert.deepEqual(save.payload.p_data.brand_ids, ids)
  response.suppliers[0].brand_ids = ['invalid']
  assert.equal(parseAdminSupplierListResponse(response), null)
})
