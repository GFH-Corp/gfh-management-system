import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import writeXlsxFileNode from 'write-excel-file/node'
import { unzipSync, strFromU8 } from 'fflate'
import {
  parseAdminPaymentLedgerResponse,
  parseAdminSalesDetailResponse,
  parseAdminSalesLedgerResponse,
} from '../src/utils/adminReportsModel.ts'
import {
  MANAGEMENT_REPORT_DISCLAIMER,
  buildSheetRows,
} from '../src/utils/reportExcelExport.ts'
import {
  classifyPosStaffError,
  createFrozenPosSaleSubmission,
} from '../src/utils/posStaffModel.ts'
import { classifyAdminCatalogInventoryError } from '../src/utils/adminCatalogModel.ts'

const SAMPLE_UUID = '11111111-2222-4333-8444-555555555555'

describe('Phase 7.1 & 7.2 — Final Integration, Export Integrity & Reliability Gates', () => {
  it('strictly distinguishes null (unknown) acquisition cost from explicit 0', () => {
    const baseSummary = {
      transactions: 2,
      merchandise_sales: 702,
      delivery_fees: 100,
      transaction_total: 802,
      confirmed_payments_for_sales: 802,
      pieces_sold: 30,
      known_cost_pieces: 0,
      unknown_cost_pieces: 30,
      cost_coverage_pct: 0,
      fully_costed_sales: 0,
      partially_costed_sales: 0,
      unknown_cost_sales: 2,
      review_required_sales: 0,
      fully_costed_merchandise: null,
      fully_costed_cogs: null,
      fully_costed_gross_profit: null,
      fully_costed_margin_pct: null,
      known_allocated_cost: null,
      gross_profit_available: false,
      cost_of_goods_sold: null,
      gross_profit: null,
      gross_margin_pct: null,
      online_sales: 702,
      walk_in_sales: 0,
    }

    const unknownLedger = parseAdminSalesLedgerResponse({
      start: '2026-12-08',
      end: '2026-12-08',
      channel: 'online',
      timezone: 'Asia/Manila',
      as_of: '2026-12-08T10:00:00Z',
      total_count: 1,
      limit: 25,
      offset: 0,
      summary: baseSummary,
      sales: [
        {
          id: SAMPLE_UUID,
          sale_number: 'SALE-ONLINE-1',
          order_id: SAMPLE_UUID,
          sales_channel: 'online_delivery',
          customer_name: 'Online Buyer',
          processed_by: null,
          subtotal: 150,
          delivery_fee: 100,
          total: 250,
          created_at: '2026-12-08T08:00:00Z',
          order_number: 'GFH-001',
          customer_id: SAMPLE_UUID,
          operator_name: null,
          operator_name_historical: false,
          line_count: 1,
          pieces: 6,
          confirmed_payment_amount: 250,
          review_required: false,
          financial_review_required: false,
          allocation_review_required: false,
          cost_status: 'unknown',
          known_cost_pieces: 0,
          unknown_cost_pieces: 6,
          known_allocated_cost: null,
          cost_of_goods_sold: null,
          gross_profit: null,
          gross_margin_pct: null,
        },
      ],
    })

    assert.ok(unknownLedger)
    assert.strictEqual(unknownLedger.summary.known_allocated_cost, null)
    assert.strictEqual(unknownLedger.summary.fully_costed_merchandise, null)
    assert.strictEqual(unknownLedger.sales[0].known_allocated_cost, null)

    const zeroCostDetail = parseAdminSalesDetailResponse({
      sale: {
        ...unknownLedger.sales[0],
        cost_status: 'known',
        known_cost_pieces: 6,
        unknown_cost_pieces: 0,
        known_allocated_cost: 0,
        cost_of_goods_sold: 0,
        gross_profit: 150,
        gross_margin_pct: 100,
      },
      items: [
        {
          id: SAMPLE_UUID,
          sale_id: SAMPLE_UUID,
          order_item_id: SAMPLE_UUID,
          variant_id: SAMPLE_UUID,
          selling_unit_id: SAMPLE_UUID,
          product_name: 'Promo Item',
          brand_name: 'GFH',
          variant_name: 'Std',
          size_label: null,
          unit_name: 'Pack',
          pieces_per_unit: 6,
          quantity: 1,
          unit_price: 150,
          total_pieces: 6,
          line_total: 150,
          created_at: '2026-12-08T08:00:00Z',
          allocated_pieces: 6,
          known_cost_pieces: 6,
          unknown_cost_pieces: 0,
          allocation_valid: true,
          known_allocated_cost: 0,
          cost_of_goods_sold: 0,
        },
      ],
      payments: [],
      cash_received: null,
      change_given: null,
      timezone: 'Asia/Manila',
    })

    assert.ok(zeroCostDetail)
    assert.strictEqual(zeroCostDetail.sale.known_allocated_cost, 0)
    assert.strictEqual(zeroCostDetail.items[0].known_allocated_cost, 0)
  })

  it('uses authoritative channel from admin_payment_ledger regardless of sale_channel', () => {
    const parsed = parseAdminPaymentLedgerResponse({
      timezone: 'Asia/Manila',
      start: '2026-12-08',
      end: '2026-12-08',
      channel: 'online',
      total_count: 1,
      limit: 25,
      offset: 0,
      confirmed_amount: 250,
      confirmed_count: 1,
      review_required_count: 0,
      payments: [
        {
          id: SAMPLE_UUID,
          order_id: SAMPLE_UUID,
          sale_id: null,
          transaction_id: SAMPLE_UUID,
          sale_channel: 'online_delivery',
          channel: 'online',
          payment_method: 'cash_on_delivery',
          amount: 250,
          payment_status: 'confirmed',
          reference_number: 'CASH-001',
          confirmed_at: '2026-12-08T08:00:00Z',
          created_at: '2026-12-08T08:00:00Z',
          effective_at: '2026-12-08T08:00:00Z',
          sale_number: 'SALE-001',
          order_number: 'GFH-001',
          customer_name: 'Buyer',
        },
      ],
    })
    assert.ok(parsed)
    assert.equal(parsed.payments[0].channel, 'online')
    assert.equal(parsed.payments[0].transaction_id, SAMPLE_UUID)
  })

  it('generates a valid OpenXML .xlsx workbook with metadata, disclaimer, and neutralized formulas', async () => {
    const rows = buildSheetRows({
      name: 'Sales Ledger',
      title: 'GFH Corp — Sales & Transactions Ledger',
      metadata: [
        { label: 'Date Range (Asia/Manila)', value: '2026-12-08 to 2026-12-08' },
        { label: 'Channel', value: 'Online' },
      ],
      columns: [
        { header: 'Customer', width: 24, value: (r) => r.customer },
        { header: 'Merchandise (PHP)', width: 18, format: '#,##0.00', value: (r) => r.amount },
      ],
      rows: [
        { customer: '=HYPERLINK("http://evil.example","Click")', amount: 150 },
        { customer: '+1+1', amount: 552 },
      ],
    })

    const buffer = await writeXlsxFileNode(rows, { sheet: 'Sales Ledger' }).toBuffer()
    assert.ok(buffer.length > 500)

    const entries = unzipSync(new Uint8Array(buffer))
    const sheetXmlKey = Object.keys(entries).find((k) =>
      k.startsWith('xl/worksheets/sheet')
    )
    assert.ok(sheetXmlKey, 'Workbook must contain worksheet XML')
    const sharedStringsXml = entries['xl/sharedStrings.xml']
      ? strFromU8(entries['xl/sharedStrings.xml'])
      : ''
    const sheetXml = strFromU8(entries[sheetXmlKey])
    const combinedXml = `${sheetXml}\n${sharedStringsXml}`

    assert.ok(combinedXml.includes('GFH Corp'))
    assert.ok(combinedXml.includes(MANAGEMENT_REPORT_DISCLAIMER))
    assert.ok(combinedXml.includes("'=HYPERLINK("))
    assert.ok(combinedXml.includes("'+1+1"))
    assert.ok(combinedXml.includes('150'))
    assert.ok(combinedXml.includes('552'))
  })

  it('enforces frozen POS idempotency keys and classifies concurrency/stale-version/expiry conflicts', () => {
    const submission = createFrozenPosSaleSubmission({
      ownerId: SAMPLE_UUID,
      customerName: 'Walk-in Buyer',
      cashReceivedPesos: 200,
      items: [
        {
          variant_id: SAMPLE_UUID,
          selling_unit_id: SAMPLE_UUID,
          product_name: 'Soda',
          variant_name: '500ml',
          size_label: null,
          sku: 'SKU-1',
          unit_name: 'case',
          pieces_per_unit: 6,
          unit_price: 150,
          quantity: 1,
          available_pieces: 12,
        },
      ],
    })

    assert.ok(submission.requestId.length >= 32)
    assert.equal(submission.payload.p_request_id, submission.requestId)
    assert.equal(submission.payload.p_data.cash_received, 200)
    assert.equal(submission.payload.p_data.items[0].expected_unit_price, 150)

    assert.equal(
      classifyPosStaffError({ message: 'GFH_INSUFFICIENT_STOCK' }).code,
      'GFH_INSUFFICIENT_STOCK'
    )
    assert.equal(
      classifyPosStaffError({ message: 'GFH_ADMIN_REQUEST_CONFLICT' }).isConflictStop,
      true
    )
    assert.equal(
      classifyPosStaffError({ message: 'GFH_ADMIN_VERSION_CHANGED' }).isVersionConflict,
      true
    )
    assert.equal(
      classifyAdminCatalogInventoryError({ message: 'GFH_ADMIN_VERSION_CHANGED' }).code,
      'GFH_ADMIN_VERSION_CHANGED'
    )
  })
})
