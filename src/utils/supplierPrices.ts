import { parsePositiveMoneyToCents, type AdminPurchaseUnitOption } from './adminPurchasingModel.ts'

export type PriceEdit = { value: string; confirmDemo?: boolean }
export type PriceChange = {
  selling_unit_id: string
  pieces_per_unit: number
  unit_cost: number
  expected_version: number
}

export type SaveSupplierPrices = {
  p_request_id: string
  p_supplier_id: string
  p_prices: PriceChange[]
}

export function supplierPriceLabel(unit: AdminPurchaseUnitOption) {
  if (unit.supplier_cost == null) return 'Price needed'
  if (unit.price_source === 'demo') return 'Demo price'
  return unit.price_source === 'delivery' ? 'Last delivery' : 'Supplier quote'
}

export function supplierPriceChanges(
  units: readonly AdminPurchaseUnitOption[],
  edits: Record<string, PriceEdit>
): { changes: PriceChange[]; error: string } {
  const changes: PriceChange[] = []
  for (const unit of units) {
    const edit = edits[unit.selling_unit_id]
    if (!edit || (unit.supplier_cost == null && !edit.value.trim())) continue
    const cents = parsePositiveMoneyToCents(edit.value)
    if (cents === null) {
      return { changes: [], error: `Enter a positive price with up to two decimal places for ${unit.sku}.` }
    }
    if (unit.supplier_cost !== null && cents === parsePositiveMoneyToCents(unit.supplier_cost)
        && !(unit.price_source === 'demo' && edit.confirmDemo)) continue
    changes.push({
      selling_unit_id: unit.selling_unit_id,
      pieces_per_unit: unit.pieces_per_unit,
      unit_cost: cents / 100,
      expected_version: unit.price_version,
    })
  }
  if (changes.length > 100) return { changes: [], error: 'Save up to 100 price changes at a time.' }
  return { changes, error: '' }
}
