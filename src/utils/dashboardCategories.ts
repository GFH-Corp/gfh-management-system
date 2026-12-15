import { isRecord } from './storage.ts'

const catalogCategories = [
  'Beverages',
  'Coffee & Dairy',
  'Snacks & Confectionery',
  'Biscuits',
  'Canned Goods',
  'Noodles & Grains',
  'Condiments & Pantry',
]

export type CategoryRevenueRow = {
  label: string
  value: number
}

export type RevenueDistribution = {
  total: number
  rows: CategoryRevenueRow[]
  rankedRows: CategoryRevenueRow[]
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function compareCategoryRows(a: CategoryRevenueRow, b: CategoryRevenueRow): number {
  if (b.value !== a.value) return b.value - a.value
  return a.label.localeCompare(b.label)
}

export function parseCategoryRevenue(raw: unknown): RevenueDistribution | null {
  if (!isRecord(raw) || !isAmount(raw.total) || !Array.isArray(raw.categories)) {
    return null
  }
  const values = new Map<string, number>()
  let cents = 0
  for (const row of raw.categories) {
    if (
      !isRecord(row) ||
      typeof row.category !== 'string' ||
      !row.category.trim() ||
      !isAmount(row.revenue)
    ) {
      return null
    }
    const label = row.category.trim()
    if (values.has(label)) return null
    values.set(label, row.revenue)
    cents += Math.round(row.revenue * 100)
  }
  if (cents !== Math.round(raw.total * 100)) return null

  const rankedRows = Array.from(values.entries(), ([label, value]) => ({
    label,
    value,
  }))
    .filter((row) => row.value > 0)
    .sort(compareCategoryRows)

  const labels = new Set([...catalogCategories, ...values.keys()])
  const rows = Array.from(labels, (label) => ({
    label,
    value: values.get(label) ?? 0,
  })).sort(compareCategoryRows)

  return {
    total: raw.total,
    rows,
    rankedRows,
  }
}
