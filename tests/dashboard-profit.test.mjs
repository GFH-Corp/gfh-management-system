import assert from 'node:assert/strict'
import test from 'node:test'
import { dashboardProfit } from '../src/utils/dashboardProfit.ts'

function sales(profit, covered = 3, transactions = 3) {
  return {
    transactions,
    fully_costed_sales: covered,
    gross_profit_available: transactions > 0 && covered === transactions,
    gross_profit: transactions > 0 && covered === transactions ? profit : null,
    fully_costed_gross_profit: covered ? profit : null,
  }
}

test('gross profit uses the financial report amount and compares complete periods', () => {
  const card = dashboardProfit(sales(125), sales(100))
  assert.equal(card.label, 'Gross Profit')
  assert.equal(card.value, '₱125.00')
  assert.equal(card.comparison.percentChange, 25)
  assert.equal(card.row.deltaDisplay, '+₱25.00')
})

test('incomplete costs label the subset and suppress changes for either period', () => {
  const partial = sales(40, 2)
  const card = dashboardProfit(partial, sales(100))
  assert.match(card.label, /partial/)
  assert.equal(card.value, '₱40.00')
  assert.match(card.supportingText, /2 of 3/)
  assert.equal(card.comparison, null)
  assert.equal(card.row.deltaDisplay, '—')
  const prior = dashboardProfit(sales(120), partial)
  assert.match(prior.row.previousDisplay, /partial/)
  assert.equal(prior.comparison, null)
})

test('zero profit is distinct from missing costs and empty periods', () => {
  assert.equal(dashboardProfit(sales(0)).value, '₱0.00')
  assert.equal(dashboardProfit(sales(null, 0)).value, 'Unavailable')
  assert.equal(dashboardProfit(sales(null, 0, 0)).value, 'No sales')
  assert.equal(dashboardProfit(sales(50)).comparison, null)
})

test('zero and loss baselines use peso changes', () => {
  const improved = dashboardProfit(sales(-5), sales(-20))
  assert.equal(improved.comparison.percentChange, null)
  assert.match(improved.comparison.summaryText, /^\+₱15.00/)
  assert.equal(dashboardProfit(sales(-10), sales(0)).row.deltaDisplay, '-₱10.00')
})

test('demo costs label estimates separately in the card and each comparison period', () => {
  const estimated = { ...sales(40, 2), estimated_sales: 1, estimated_gross_profit: 65 }
  const card = dashboardProfit(estimated, sales(50))
  assert.equal(card.label, 'Estimated Gross Profit')
  assert.equal(card.value, '₱65.00')
  assert.match(card.supportingText, /Demo costs used for 1 of 3 sales/)
  assert.equal(card.mutedValue, false)
  assert.equal(card.comparison, null)
  assert.equal(card.row.selectedDisplay, '₱65.00 (estimated)')
  assert.equal(card.row.deltaDisplay, '—')
  const prior = dashboardProfit(sales(100), estimated)
  assert.equal(prior.label, 'Gross Profit')
  assert.equal(prior.row.previousDisplay, '₱65.00 (estimated)')
  assert.equal(prior.comparison, null)
})

test('estimated profit requires full coverage and accepts zero or negative amounts', () => {
  const incomplete = { ...sales(40, 1), estimated_sales: 1, estimated_gross_profit: 55 }
  assert.equal(dashboardProfit(incomplete).label, 'Gross Profit (partial)')
  const demo = { ...sales(null, 0), estimated_sales: 3, estimated_gross_profit: 0 }
  assert.equal(dashboardProfit(demo).value, '₱0.00')
  assert.equal(dashboardProfit({ ...demo, estimated_gross_profit: -20 }).label, 'Estimated Gross Profit')
  assert.equal(dashboardProfit({ ...demo, estimated_gross_profit: null }).value, 'Unavailable')
  assert.equal(dashboardProfit({ ...sales(30), estimated_gross_profit: 50 }).value, '₱30.00')
})
