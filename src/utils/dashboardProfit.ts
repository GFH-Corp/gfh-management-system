import { formatPhpCurrency } from './adminModel.ts'
import type { AdminFinancialSummary } from './adminReportsModel.ts'
import { buildComparisonMetricRow } from './periodComparison.ts'

type ProfitSummary = Pick<AdminFinancialSummary,
  'transactions' | 'fully_costed_sales' | 'gross_profit_available' |
  'gross_profit' | 'fully_costed_gross_profit' | 'estimated_gross_profit' | 'estimated_sales'
>

function profitForPeriod(summary: ProfitSummary) {
  const { transactions, fully_costed_sales: covered, gross_profit: total } = summary
  if (!transactions) return { amount: null, display: 'No sales' }

  if (summary.gross_profit_available && covered === transactions && total !== null) {
    return { amount: total, display: formatPhpCurrency(total) }
  }

  const estimate = summary.estimated_gross_profit
  const estimatedSales = summary.estimated_sales ?? 0
  if (estimate != null && estimatedSales > 0 && covered + estimatedSales === transactions) {
    return {
      amount: null,
      display: formatPhpCurrency(estimate),
      estimated: true,
      reason: `Demo costs used for ${estimatedSales.toLocaleString('en-PH')} of ${transactions.toLocaleString('en-PH')} ${transactions === 1 ? 'sale' : 'sales'}`,
    }
  }

  // A subset can be displayed with its coverage, but cannot stand in for total profit.
  const partial = summary.fully_costed_gross_profit
  if (covered > 0 && covered < transactions && partial !== null) {
    return {
      amount: null,
      display: formatPhpCurrency(partial),
      coverage: `${covered.toLocaleString('en-PH')} of ${transactions.toLocaleString('en-PH')} sales with complete costs`,
    }
  }
  return { amount: null, display: 'Unavailable', reason: 'Missing product costs' }
}

function comparisonDisplay(period: ReturnType<typeof profitForPeriod>) {
  if (period.estimated) return period.display + ' (estimated)'
  if (period.coverage) return period.display + ' (partial)'
  return period.display
}

export function dashboardProfit(summary: ProfitSummary, previous?: ProfitSummary) {
  const current = profitForPeriod(summary)
  const prior = previous && profitForPeriod(previous)
  const row = buildComparisonMetricRow({
    key: 'gross_profit',
    label: 'Gross Profit',
    format: 'currency',
    current: current.amount,
    previous: prior?.amount ?? null,
  })
  // Label each period separately and only compare verified totals.
  row.selectedDisplay = comparisonDisplay(current)
  if (prior) row.previousDisplay = comparisonDisplay(prior)

  // Percentage changes from a loss can give the opposite sign to the peso change.
  if (prior?.amount != null && prior.amount <= 0 && current.amount !== null) {
    row.noteDisplay = 'vs prior period'
    row.comparison = {
      ...row.comparison,
      percentChange: null,
      summaryText: row.deltaDisplay + ' vs prior period',
    }
  }

  return {
    label: current.estimated ? 'Estimated Gross Profit'
      : current.coverage ? 'Gross Profit (partial)' : row.label,
    value: current.display,
    mutedValue: current.amount === null && !current.coverage && !current.estimated,
    supportingText: current.coverage ?? current.reason,
    comparison: row.comparison.direction === 'unavailable' ? null : row.comparison,
    row,
  }
}
