import {
  validatePurchaseDraftForm,
  validateReceivePurchaseForm,
  type SavePurchaseData,
} from './adminPurchasingModel.ts'

export function newBatchNumber() {
  return 'GFH-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()
}

// Blank and zero mean unselected. Keep invalid entries for validation instead of dropping them.
export function selectedCaseRows<T extends { cases: string }>(rows: readonly T[]): T[] {
  return rows.filter(row => Number(row.cases) !== 0)
}

type PurchaseLine = {
  sellingUnitId: string
  piecesPerUnit: number
  quantityRaw: string
  unitCostRaw: string
  batchNumber: string
  expirationDate: string
}

export type RecordPurchaseRequest = {
  p_request_id: string
  p_id: string
  p_data: SavePurchaseData
  p_received: boolean
  p_lots: { selling_unit_id: string; batch_number: string; expiration_date: string }[]
}

export function preparePurchase(input: {
  supplierId: string
  supplierReference: string
  expectedDeliveryDate: string
  notes: string
  manilaToday: string
  received: boolean
  lines: PurchaseLine[]
}): { ok: true; request: RecordPurchaseRequest } | { ok: false; message: string } {
  if (!input.lines.length) return { ok: false, message: 'Add a product to this purchase.' }
  const order = validatePurchaseDraftForm({
    ...input,
    expectedDeliveryDate: input.received ? '' : input.expectedDeliveryDate,
  })
  if (!order.ok) return order

  let lots: RecordPurchaseRequest['p_lots'] = []
  if (input.received) {
    // Before saving, each distinct case ID identifies exactly one order line.
    const receipt = validateReceivePurchaseForm({
      manilaToday: input.manilaToday,
      notes: '',
      supplierDeliveryReference: '',
      remainingByItemId: new Map(order.data.items.map(item => [item.selling_unit_id, item.quantity])),
      lines: input.lines.map(line => ({
        purchaseOrderItemId: line.sellingUnitId,
        quantityRaw: line.quantityRaw,
        batchNumber: line.batchNumber,
        expirationDate: line.expirationDate,
      })),
    })
    if (!receipt.ok) return receipt
    lots = receipt.data.lines.map(line => ({
      selling_unit_id: line.purchase_order_item_id,
      batch_number: line.batch_number,
      expiration_date: line.expiration_date,
    }))
  }

  return {
    ok: true,
    request: {
      p_request_id: crypto.randomUUID(),
      p_id: crypto.randomUUID(),
      p_data: order.data,
      p_received: input.received,
      p_lots: lots,
    },
  }
}
