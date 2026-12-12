import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const adminReportsTsx = readFileSync(
  resolve(root, 'src/admin/AdminReports.tsx'),
  'utf8'
)
const periodComparisonTsx = readFileSync(
  resolve(root, 'src/admin/components/shared/PeriodComparisonCard.tsx'),
  'utf8'
)
const adminReportsCss = readFileSync(
  resolve(root, 'src/admin/styles/adminReports.css'),
  'utf8'
)

const printSectionStart = adminReportsCss.indexOf('@media print {')
const printCss =
  printSectionStart >= 0 ? adminReportsCss.slice(printSectionStart) : ''

describe('Phase 7.2 — Sales & Financial Report Print Layout Regressions', () => {
  it('keeps Sales Report Revenue Trend chart and Channel Breakdown intact while allowing multi-page Best Sellers tables', () => {
    assert.ok(adminReportsTsx.includes('onClick={() => window.print()}'))
    assert.ok(
      adminReportsTsx.includes('admin-two-col adm67-sales-analytics-row')
    )
    assert.ok(
      adminReportsTsx.includes(
        'admin-card adm67-print-keep-together adm67-sales-chart-card'
      )
    )
    assert.ok(
      adminReportsTsx.includes(
        'admin-card adm67-print-keep-together adm67-channel-breakdown-card'
      )
    )
    assert.ok(adminReportsTsx.includes('adm67-kv-list adm67-channel-kv-list'))
    assert.ok(adminReportsTsx.includes('admin-card adm67-bestsellers-card'))
    assert.ok(adminReportsTsx.includes('adm64-table adm67-bestsellers-table'))

    assert.ok(printCss.includes('.adm67-sales-analytics-row'))
    assert.ok(printCss.includes('.adm67-sales-chart-card'))
    assert.ok(printCss.includes('.adm67-channel-breakdown-card'))
    assert.ok(printCss.includes('.admin-chart-shell'))
    assert.ok(printCss.includes('.admin-chart-legend'))
    assert.ok(printCss.includes('break-after: avoid !important'))
    assert.ok(printCss.includes('display: table-header-group !important'))
    assert.ok(printCss.includes('.adm64-table tr'))
    assert.ok(printCss.includes('.adm67-bestsellers-card'))
  })

  it('arranges Financial summary cards into a balanced print grid with a full-width Net Profit row', () => {
    assert.ok(adminReportsTsx.includes('adm67-kpi-grid adm67-kpi-grid-financial'))
    assert.ok(adminReportsTsx.includes('Merchandise Revenue'))
    assert.ok(adminReportsTsx.includes('Cost Coverage'))
    assert.ok(adminReportsTsx.includes('Overall Gross Profit'))
    assert.ok(adminReportsTsx.includes('Fully Costed Subset GP'))
    assert.ok(adminReportsTsx.includes('adm67-kpi-card adm67-kpi-card-full-row'))
    assert.ok(
      adminReportsTsx.includes('Unavailable — operating expenses not tracked')
    )

    assert.ok(printCss.includes('.adm67-kpi-grid-financial'))
    assert.ok(
      printCss.includes('.adm67-kpi-grid-financial .adm67-kpi-card-full-row')
    )
    assert.ok(printCss.includes('grid-column: 1 / -1 !important'))
  })

  it('keeps Cost Coverage & Reconciliation Breakdown compact and binds every label with its value', () => {
    assert.ok(
      adminReportsTsx.includes(
        'admin-card adm67-print-keep-together adm67-reconciliation-card'
      )
    )
    assert.ok(
      adminReportsTsx.includes('adm67-kv-list adm67-reconciliation-list')
    )

    const requiredLabels = [
      'Fully Costed Sales',
      'Partially Costed Sales',
      'Unknown-Cost Sales',
      'Confirmed Payments',
      'Delivery Fees (Separate)',
      'Accounting Note',
    ]
    for (const label of requiredLabels) {
      assert.ok(
        adminReportsTsx.includes(`<dt>${label}</dt>`),
        `Expected reconciliation label: ${label}`
      )
    }

    assert.ok(adminReportsCss.includes('.adm67-kv-item {\n  display: contents;'))
    assert.ok(printCss.includes('.adm67-reconciliation-list'))
    assert.ok(printCss.includes('.adm67-reconciliation-metric'))
    assert.ok(printCss.includes('.adm67-reconciliation-amount'))
    assert.ok(printCss.includes('.adm67-reconciliation-note'))
  })

  it('preserves preferred print section order, staging banner, dark-theme reset, portrait fallback, and single bottom disclaimer', () => {
    assert.ok(periodComparisonTsx.includes('admin-card adm67-comparison-card'))
    assert.ok(printCss.includes('.adm67-comparison-card'))
    assert.ok(printCss.includes('.gfh-staging-banner'))
    assert.ok(
      printCss.includes(".admin-theme-scope[data-admin-theme='dark']")
    )
    assert.ok(adminReportsCss.includes('@media print and (orientation: portrait)'))

    const metaStart = adminReportsTsx.indexOf('<div className="adm67-print-meta">')
    const metaEnd = adminReportsTsx.indexOf('</div>', metaStart + 100)
    assert.ok(metaStart >= 0 && metaEnd > metaStart)
    const printMetaBlock = adminReportsTsx.slice(metaStart, metaEnd)
    assert.ok(printMetaBlock.includes('GFH Corp — Reports &amp; Analytics'))
    assert.ok(!printMetaBlock.includes('MANAGEMENT_REPORT_DISCLAIMER'))

    const financialKpiIdx = adminReportsTsx.indexOf('adm67-kpi-grid-financial')
    const financialCompIdx = adminReportsTsx.indexOf(
      'Financial Performance Period Comparison'
    )
    const reconciliationIdx = adminReportsTsx.indexOf(
      'Cost Coverage &amp; Reconciliation Breakdown'
    )
    const disclaimerIdx = adminReportsTsx.lastIndexOf(
      '<p className="adm67-disclaimer">{MANAGEMENT_REPORT_DISCLAIMER}</p>'
    )

    assert.ok(metaStart < financialKpiIdx)
    assert.ok(financialKpiIdx < financialCompIdx)
    assert.ok(financialCompIdx < reconciliationIdx)
    assert.ok(reconciliationIdx < disclaimerIdx)
  })
})
