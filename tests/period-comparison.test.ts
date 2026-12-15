import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  resolveComparisonPeriod,
  resolveReportingPeriod,
} from '../src/utils/businessDates.ts'
import {
  buildComparisonMetricRow,
  buildComparisonRows,
} from '../src/utils/periodComparison.ts'

describe('Period Comparison Checkbox & Calculation Regressions', () => {
  it('resolves Yesterday (Dec 9, 2026) against prior day (Dec 8, 2026) and supports checkbox toggling', () => {
    let compareEnabled = false
    const onToggleCompare = (checked: boolean) => {
      compareEnabled = checked
    }

    const activePeriod = resolveReportingPeriod('yesterday', '2026-12-10')
    const comparisonPeriod = resolveComparisonPeriod(
      'yesterday',
      activePeriod.start,
      activePeriod.end
    )

    assert.equal(activePeriod.start, '2026-12-09')
    assert.equal(activePeriod.end, '2026-12-09')
    assert.equal(comparisonPeriod.start, '2026-12-08')
    assert.equal(comparisonPeriod.end, '2026-12-08')
    assert.equal(comparisonPeriod.label, 'Prior day')

    // Simulate checking and unchecking the controlled checkbox
    assert.equal(compareEnabled, false)
    onToggleCompare(true)
    assert.equal(compareEnabled, true)
    onToggleCompare(false)
    assert.equal(compareEnabled, false)
  })

  it('handles zero previous-period baseline cleanly without Infinity, NaN, or misleading percentages', () => {
    const salesRow = buildComparisonMetricRow({
      key: 'merchandise_sales',
      label: 'Merchandise Sales',
      current: 970,
      previous: 0,
      format: 'currency',
    })

    assert.equal(salesRow.selectedDisplay, '₱970.00')
    assert.equal(salesRow.previousDisplay, '₱0.00')
    assert.equal(salesRow.deltaDisplay, '+₱970.00')
    assert.equal(salesRow.comparison.percentChange, null)
    assert.equal(
      salesRow.noteDisplay,
      'No prior-period baseline (previous was 0)'
    )
    assert.ok(!salesRow.noteDisplay.includes('Infinity'))
    assert.ok(!salesRow.noteDisplay.includes('NaN'))
    assert.ok(!salesRow.noteDisplay.includes('%'))

    const zeroBothRow = buildComparisonMetricRow({
      key: 'delivery_fees',
      label: 'Delivery Fees',
      current: 0,
      previous: 0,
      format: 'currency',
    })
    assert.equal(zeroBothRow.deltaDisplay, '₱0.00')
    assert.equal(zeroBothRow.comparison.percentChange, null)
    assert.equal(zeroBothRow.noteDisplay, 'No activity in either period')
  })

  it('computes positive and negative absolute and percentage changes accurately', () => {
    const rows = buildComparisonRows([
      {
        key: 'up',
        label: 'Merchandise Sales',
        current: 1200,
        previous: 1000,
        format: 'currency',
      },
      {
        key: 'down',
        label: 'Transactions',
        current: 3,
        previous: 4,
        format: 'integer',
      },
    ])

    assert.equal(rows[0].selectedDisplay, '₱1,200.00')
    assert.equal(rows[0].previousDisplay, '₱1,000.00')
    assert.equal(rows[0].deltaDisplay, '+₱200.00')
    assert.equal(rows[0].noteDisplay, '+20.0% vs prior period')

    assert.equal(rows[1].selectedDisplay, '3')
    assert.equal(rows[1].previousDisplay, '4')
    assert.equal(rows[1].deltaDisplay, '-1')
    assert.equal(rows[1].noteDisplay, '-25.0% vs prior period')
  })

  it('preserves unavailable gross profit when acquisition costs are incomplete in either period', () => {
    const currentUnavailable = buildComparisonMetricRow({
      key: 'gross_profit',
      label: 'Gross Profit',
      current: null,
      previous: 320,
      format: 'currency',
      unavailableLabel: 'Unavailable — incomplete cost records',
    })
    assert.equal(
      currentUnavailable.selectedDisplay,
      'Unavailable — incomplete cost records'
    )
    assert.equal(currentUnavailable.previousDisplay, '₱320.00')
    assert.equal(currentUnavailable.deltaDisplay, '—')
    assert.equal(currentUnavailable.noteDisplay, 'Comparison unavailable')

    const prevUnavailable = buildComparisonMetricRow({
      key: 'gross_profit',
      label: 'Gross Profit',
      current: 410,
      previous: null,
      format: 'currency',
      unavailableLabel: 'Unavailable — incomplete cost records',
    })
    assert.equal(prevUnavailable.selectedDisplay, '₱410.00')
    assert.equal(
      prevUnavailable.previousDisplay,
      'Unavailable — incomplete cost records'
    )
    assert.equal(prevUnavailable.deltaDisplay, '—')
    assert.equal(prevUnavailable.noteDisplay, 'Comparison unavailable')
  })

  it('wires DateRangeFilter comparison checkbox properly across AdminSales, AdminReports, and AdminActivityLogs', () => {
    const root = process.cwd()
    const filterSrc = readFileSync(
      resolve(root, 'src/admin/components/DateRangeFilter.tsx'),
      'utf8'
    )
    const salesSrc = readFileSync(
      resolve(root, 'src/admin/AdminSales.tsx'),
      'utf8'
    )
    const reportsSrc = readFileSync(
      resolve(root, 'src/admin/AdminReports.tsx'),
      'utf8'
    )
    const logsSrc = readFileSync(
      resolve(root, 'src/admin/AdminActivityLogs.tsx'),
      'utf8'
    )

    // DateRangeFilter supports showCompare toggle and controlled checkbox binding
    assert.ok(filterSrc.includes('showCompare = true'))
    assert.ok(filterSrc.includes('checked={compareEnabled}'))
    assert.ok(filterSrc.includes('onChange={(e) => onToggleCompare(e.target.checked)}'))

    // AdminSales binds real compareEnabled state (no hardcoded false or no-op handler)
    assert.ok(salesSrc.includes('compareEnabled={compareEnabled}'))
    assert.ok(salesSrc.includes('onToggleCompare={setCompareEnabled}'))
    assert.ok(!salesSrc.includes('onToggleCompare={() => undefined}'))
    assert.ok(salesSrc.includes('Sales & Transaction Period Comparison'))
    assert.ok(salesSrc.includes('Payment History Period Comparison'))

    // AdminReports binds real compareEnabled across sales, financial, and purchasing tabs
    assert.ok(reportsSrc.includes('compareEnabled={compareEnabled}'))
    assert.ok(reportsSrc.includes('onToggleCompare={setCompareEnabled}'))
    assert.ok(
      !reportsSrc.includes("compareEnabled={activeTab === 'sales' ? compareEnabled : false}")
    )
    assert.ok(reportsSrc.includes('Sales Performance Period Comparison'))
    assert.ok(reportsSrc.includes('Financial Performance Period Comparison'))
    assert.ok(reportsSrc.includes('Purchasing & Receiving Period Comparison'))

    // AdminActivityLogs hides the comparison checkbox where comparison is unsupported
    assert.ok(logsSrc.includes('showCompare={false}'))
  })
})
