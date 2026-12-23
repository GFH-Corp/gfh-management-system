import { isNonEmptyString, isRecord } from './storage.ts'

export type ProductMetric = 'revenue' | 'cases'
export type ProductRank = { id: string; name: string; brand: string; value: number }
export type ProductRankings = Record<ProductMetric, ProductRank[]>

function validRanking(rows: unknown, metric: ProductMetric): rows is ProductRank[] {
  if (!Array.isArray(rows) || rows.length > 5) return false
  const ids = new Set<string>()
  let previous = Infinity
  for (const row of rows) {
    if (
      !isRecord(row) || !isNonEmptyString(row.id) || ids.has(row.id) ||
      !isNonEmptyString(row.name) || !isNonEmptyString(row.brand) ||
      typeof row.value !== 'number' || !Number.isFinite(row.value) ||
      row.value <= 0 || row.value > previous ||
      (metric === 'cases' && !Number.isSafeInteger(row.value))
    ) return false
    ids.add(row.id)
    previous = row.value
  }
  return true
}

export function isProductRankings(data: unknown): data is ProductRankings {
  return isRecord(data) && validRanking(data.revenue, 'revenue') && validRanking(data.cases, 'cases')
}

const compact = new Intl.NumberFormat('en-PH', {
  notation: 'compact', maximumFractionDigits: 2,
})

export function productAxis(maximum: number, metric: ProductMetric) {
  // Four equal intervals. Round up a half-step at the current order of magnitude.
  const minimum = metric === 'cases' ? 1 : 0.01
  const target = Math.max(minimum, maximum / 4)
  const scale = Math.max(minimum, 0.5 * 10 ** Math.floor(Math.log10(target)))
  const step = Math.ceil(target / scale) * scale
  return {
    ceiling: step * 4,
    labels: [0, 1, 2, 3, 4].map(i =>
      (metric === 'revenue' ? '₱' : '') + compact.format(i * step)
    ),
  }
}
