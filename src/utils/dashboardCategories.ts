import { isRecord } from './storage.ts'

const catalogCategories = [
  'Beverages', 'Coffee & Dairy', 'Snacks & Confectionery', 'Biscuits',
  'Canned Goods', 'Noodles & Grains', 'Condiments & Pantry',
]

export type RevenueDistribution = {
  total: number
  rows: { label: string; value: number }[]
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function parseCategoryRevenue(raw: unknown): RevenueDistribution | null {
  if (!isRecord(raw) || !isAmount(raw.total) || !Array.isArray(raw.categories)) return null
  const values = new Map<string, number>()
  let cents = 0
  for (const row of raw.categories) {
    if (!isRecord(row) || typeof row.category !== 'string' || !row.category.trim()
      || values.has(row.category) || !isAmount(row.revenue)) return null
    values.set(row.category, row.revenue)
    cents += Math.round(row.revenue * 100)
  }
  if (cents !== Math.round(raw.total * 100)) return null
  const labels = new Set([...catalogCategories, ...values.keys()])
  return {
    total: raw.total,
    rows: Array.from(labels, label => ({ label, value: values.get(label) ?? 0 })),
  }
}
