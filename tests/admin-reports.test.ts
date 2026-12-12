import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeAdminDestination } from '../src/utils/adminAuth.ts'
import { validateAnalyticsDateRange } from '../src/utils/businessDates.ts'
import {
  REPORT_EXPORT_MAX_ROWS,
  classifyAdminReportError,
  collectAllReportPages,
  formatCostStatusBadge,
  formatCustomerStatusBadge,
  formatNullablePercent,
  parseAdminActivityListResponse,
  parseAdminCustomerDetailResponse,
  parseAdminCustomerListResponse,
  parseAdminFinancialReportResponse,
  parseAdminInventoryCostReportResponse,
  parseAdminPaymentLedgerResponse,
  parseAdminReceivingReportResponse,
  parseAdminSalesDetailResponse,
  parseAdminSalesLedgerResponse,
  sanitizeSpreadsheetCellText,
} from '../src/utils/adminReportsModel.ts'

const SAMPLE_UUID = '11111111-2222-4333-8444-555555555555'

const SAMPLE_SUMMARY = {
  transactions: 4,
  merchandise_sales: 1522,
  delivery_fees: 100,
  transaction_total: 1622,
  confirmed_payments_for_sales: 1622,
  pieces_sold: 66,
  known_cost_pieces: 36,
  unknown_cost_pieces: 30,
  cost_coverage_pct: 54.55,
  fully_costed_sales: 2,
  partially_costed_sales: 0,
  unknown_cost_sales: 2,
  review_required_sales: 0,
  fully_costed_merchandise: 820,
  fully_costed_cogs: 575,
  fully_costed_gross_profit: 245,
  fully_costed_margin_pct: 29.88,
  known_allocated_cost: 575,
  gross_profit_available: false,
  cost_of_goods_sold: null,
  gross_profit: null,
  gross_margin_pct: null,
  online_sales: 702,
  walk_in_sales: 820,
}

const SAMPLE_SALE_ROW = {
  id: SAMPLE_UUID,
  sale_number: 'SALE-20261208-0001',
  order_id: null,
  sales_channel: 'walk_in',
  customer_name: 'Walk-in Customer',
  processed_by: SAMPLE_UUID,
  subtotal: 820,
  delivery_fee: 0,
  total: 820,
  created_at: '2026-12-08T08:00:00Z',
  order_number: null,
  customer_id: null,
  operator_name: 'Admin User',
  operator_name_historical: false,
  line_count: 1,
  pieces: 36,
  confirmed_payment_amount: 820,
  review_required: false,
  financial_review_required: false,
  allocation_review_required: false,
  cost_status: 'known',
  known_cost_pieces: 36,
  unknown_cost_pieces: 0,
  known_allocated_cost: 575,
  cost_of_goods_sold: 575,
  gross_profit: 245,
  gross_margin_pct: 29.88,
}

describe('Phase 6.7 — Admin Reports, Analytics, Customers & Activity Logs', () => {
  it('parses admin_sales_ledger preserving nullable monetary/percent values', () => {
    const parsed = parseAdminSalesLedgerResponse({
      start: '2026-12-08',
      end: '2026-12-08',
      channel: null,
      timezone: 'Asia/Manila',
      as_of: '2026-12-08T10:00:00Z',
      total_count: 1,
      limit: 25,
      offset: 0,
      summary: SAMPLE_SUMMARY,
      sales: [SAMPLE_SALE_ROW],
    })

    assert.ok(parsed)
    assert.equal(parsed.summary.gross_profit_available, false)
    assert.equal(parsed.summary.cost_of_goods_sold, null)
    assert.equal(parsed.summary.gross_profit, null)
    assert.equal(parsed.summary.gross_margin_pct, null)
    assert.equal(parsed.summary.fully_costed_gross_profit, 245)
    assert.equal(parsed.sales[0].gross_profit, 245)
    assert.equal(formatNullablePercent(null), 'Unavailable')
    assert.equal(formatNullablePercent(29.88), '29.88%')

    // Unknown-cost online sale with null known_allocated_cost and online_delivery channel
    const unknownOnline = parseAdminSalesLedgerResponse({
      start: '2026-12-08',
      end: '2026-12-08',
      channel: 'online',
      timezone: 'Asia/Manila',
      as_of: '2026-12-08T10:00:00Z',
      total_count: 1,
      limit: 25,
      offset: 0,
      summary: {
        ...SAMPLE_SUMMARY,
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
        fully_costed_merchandise: null,
        fully_costed_cogs: null,
        fully_costed_gross_profit: null,
        fully_costed_margin_pct: null,
        known_allocated_cost: null,
        walk_in_sales: 0,
      },
      sales: [
        {
          ...SAMPLE_SALE_ROW,
          sales_channel: 'online_delivery',
          cost_status: 'unknown',
          known_cost_pieces: 0,
          unknown_cost_pieces: 12,
          known_allocated_cost: null,
          cost_of_goods_sold: null,
          gross_profit: null,
          gross_margin_pct: null,
        },
      ],
    })
    assert.ok(unknownOnline)
    assert.equal(unknownOnline.sales[0].known_allocated_cost, null)
    assert.equal(unknownOnline.summary.known_allocated_cost, null)
    assert.equal(unknownOnline.summary.fully_costed_merchandise, null)
    assert.equal(unknownOnline.sales[0].gross_profit, null)
  })

  it('parses admin_sales_detail with authoritative sale costs and line items', () => {
    const parsed = parseAdminSalesDetailResponse({
      sale: SAMPLE_SALE_ROW,
      items: [
        {
          id: SAMPLE_UUID,
          sale_id: SAMPLE_UUID,
          order_item_id: null,
          variant_id: SAMPLE_UUID,
          selling_unit_id: SAMPLE_UUID,
          product_name: 'Test Biscuit',
          brand_name: 'Test Brand',
          variant_name: 'Regular',
          size_label: '100g',
          unit_name: 'Box',
          pieces_per_unit: 18,
          quantity: 2,
          unit_price: 410,
          total_pieces: 36,
          line_total: 820,
          created_at: '2026-12-08T08:00:00Z',
          allocated_pieces: 36,
          known_cost_pieces: 36,
          unknown_cost_pieces: 0,
          allocation_valid: true,
          known_allocated_cost: 575,
          cost_of_goods_sold: 575,
        },
      ],
      payments: [
        {
          id: SAMPLE_UUID,
          order_id: null,
          sale_id: SAMPLE_UUID,
          sale_channel: 'walk_in',
          payment_method: 'cash_in_store',
          amount: 820,
          payment_status: 'confirmed',
          reference_number: 'POS-001',
          confirmed_at: '2026-12-08T08:00:00Z',
          created_at: '2026-12-08T08:00:00Z',
        },
      ],
      cash_received: 1000,
      change_given: 180,
      timezone: 'Asia/Manila',
    })

    assert.ok(parsed)
    assert.equal(parsed.items[0]?.unit_name, 'Box')
    assert.equal(parsed.cash_received, 1000)
    assert.equal(parsed.change_given, 180)
    assert.equal(parsed.items.length, 1)
    assert.equal(parsed.payments.length, 1)
  })

  it('parses payment ledger, financial report, customer list/detail, inventory cost, receiving, and activity logs', () => {
    assert.ok(
      parseAdminPaymentLedgerResponse({
        timezone: 'Asia/Manila',
        start: '2026-12-08',
        end: '2026-12-08',
        channel: null,
        total_count: 4,
        limit: 25,
        offset: 0,
        confirmed_amount: 1622,
        confirmed_count: 4,
        review_required_count: 0,
        payments: [],
      })
    )

    const fin = parseAdminFinancialReportResponse({
      start: '2026-12-08',
      end: '2026-12-08',
      channel: 'walk_in',
      timezone: 'Asia/Manila',
      as_of: '2026-12-08T10:00:00Z',
      granularity: 'day',
      merchandise_sales: 820,
      delivery_fees: 0,
      completed_transactions: 2,
      confirmed_payments: 820,
      online_sales: 0,
      walk_in_sales: 820,
      series: [{ period_start: '2026-12-08', online: 0, walk_in: 820 }],
      top_by_revenue: [],
      top_by_pieces: [],
      summary: {
        ...SAMPLE_SUMMARY,
        transactions: 2,
        merchandise_sales: 820,
        delivery_fees: 0,
        transaction_total: 820,
        confirmed_payments_for_sales: 820,
        pieces_sold: 36,
        known_cost_pieces: 36,
        unknown_cost_pieces: 0,
        cost_coverage_pct: 100,
        unknown_cost_sales: 0,
        gross_profit_available: true,
        cost_of_goods_sold: 575,
        gross_profit: 245,
        gross_margin_pct: 29.88,
        online_sales: 0,
      },
      gross_profit: 245,
      gross_profit_available: true,
      cost_of_goods_sold: 575,
      gross_margin_pct: 29.88,
      net_profit: null,
      net_profit_available: false,
      cost_rounding: 'sale_level_authoritative',
      payment_period_basis: 'confirmed_at',
      sale_period_basis: 'created_at',
    })
    assert.ok(fin)
    assert.equal(fin.summary.gross_profit_available, true)
    assert.equal(fin.summary.gross_profit, 245)
    assert.equal(fin.net_profit, null)
    assert.equal(fin.net_profit_available, false)

    assert.ok(
      parseAdminCustomerListResponse({
        total_count: 1,
        limit: 25,
        offset: 0,
        customers: [
          {
            id: SAMPLE_UUID,
            first_name: 'Test',
            last_name: 'Buyer',
            email: 'buyer@example.com',
            phone: '09171234567',
            created_at: '2026-12-01T00:00:00Z',
            status: 'verified',
            profile_complete: true,
            order_count: 2,
            completed_order_count: 2,
            cancelled_order_count: 0,
            lifetime_merchandise: 702,
            last_order_at: '2026-12-08T07:00:00Z',
          },
        ],
      })
    )

    assert.ok(
      parseAdminCustomerDetailResponse({
        customer: {
          id: SAMPLE_UUID,
          first_name: 'Test',
          last_name: 'Buyer',
          email: 'buyer@example.com',
          phone: null,
          created_at: '2026-12-01T00:00:00Z',
          status: 'verified',
          profile_complete: true,
          order_count: 1,
          completed_order_count: 1,
          cancelled_order_count: 0,
          lifetime_merchandise: 350,
          last_order_at: '2026-12-08T07:00:00Z',
        },
        orders: [],
        total_count: 0,
        limit: 25,
        offset: 0,
        timezone: 'Asia/Manila',
      })
    )

    assert.ok(
      parseAdminInventoryCostReportResponse({
        timezone: 'Asia/Manila',
        as_of: '2026-12-08T10:00:00Z',
        today: '2026-12-08',
        total_count: 0,
        limit: 25,
        offset: 0,
        summary: {
          on_hand: 2116,
          reserved: 0,
          available_unexpired: 2092,
          expired_pieces: 24,
          known_cost_pieces: 0,
          unknown_cost_pieces: 2116,
          known_cost_basis: 0,
        },
        batches: [],
      })
    )

    assert.ok(
      parseAdminReceivingReportResponse({
        timezone: 'Asia/Manila',
        start: '2026-12-08',
        end: '2026-12-08',
        total_count: 4,
        limit: 25,
        offset: 0,
        summary: {
          receipt_count: 4,
          received_pieces: 156,
          received_cost: 2400,
        },
        receipts: [],
      })
    )

    assert.ok(
      parseAdminActivityListResponse({
        timezone: 'Asia/Manila',
        total_count: 1,
        limit: 25,
        offset: 0,
        entity_types: ['sale'],
        actions: ['pos_sale_completed'],
        logs: [
          {
            id: SAMPLE_UUID,
            performed_by: SAMPLE_UUID,
            action: 'pos_sale_completed',
            entity_type: 'sale',
            entity_id: SAMPLE_UUID,
            description: 'Walk-in POS sale recorded',
            created_at: '2026-12-08T08:00:00Z',
            actor_name: 'Admin User',
            summary: { sale_number: 'SALE-1', total: 410 },
          },
        ],
      })
    )
  })

  it('neutralizes spreadsheet formula prefixes including leading whitespace', () => {
    assert.equal(sanitizeSpreadsheetCellText('=SUM(A1:A5)'), "'=SUM(A1:A5)")
    assert.equal(sanitizeSpreadsheetCellText('+1+1'), "'+1+1")
    assert.equal(sanitizeSpreadsheetCellText('-100'), "'-100")
    assert.equal(sanitizeSpreadsheetCellText('@cmd'), "'@cmd")
    assert.equal(
      sanitizeSpreadsheetCellText('   =HYPERLINK("x")'),
      "'   =HYPERLINK(\"x\")"
    )
    assert.equal(sanitizeSpreadsheetCellText('\t=1'), "'\t=1")
    assert.equal(
      sanitizeSpreadsheetCellText('Regular Customer'),
      'Regular Customer'
    )
  })

  it('collects multi-page exports and refuses silent truncation past maxRows', async () => {
    const pages = [
      { rows: [1, 2], total_count: 3 },
      { rows: [3], total_count: 3 },
    ]
    let calls = 0
    const okRes = await collectAllReportPages({
      pageSize: 2,
      maxRows: 10,
      fetchPage: async () => pages[calls++],
    })
    assert.equal(okRes.ok, true)
    if (okRes.ok) {
      assert.deepEqual(okRes.rows, [1, 2, 3])
    }

    const overflowRes = await collectAllReportPages({
      pageSize: 100,
      maxRows: REPORT_EXPORT_MAX_ROWS,
      fetchPage: async () => ({
        rows: [1],
        total_count: REPORT_EXPORT_MAX_ROWS + 1,
      }),
    })
    assert.equal(overflowRes.ok, false)
    if (!overflowRes.ok) {
      assert.equal(overflowRes.reason, 'limit_exceeded')
    }
  })

  it('classifies all Phase 6.7 GFH error codes and validates routes & date spans', () => {
    assert.equal(
      classifyAdminReportError({ message: 'GFH_AUTH_REQUIRED' })
        .requiresAuthRecheck,
      true
    )
    assert.equal(
      classifyAdminReportError({ message: 'GFH_ADMIN_REQUIRED' }).code,
      'GFH_ADMIN_REQUIRED'
    )
    assert.equal(
      classifyAdminReportError({ message: 'GFH_INVALID_REPORT_FILTER' }).code,
      'GFH_INVALID_REPORT_FILTER'
    )
    assert.equal(
      classifyAdminReportError({ message: 'GFH_INVALID_ADMIN_FILTER' }).code,
      'GFH_INVALID_ADMIN_FILTER'
    )
    assert.equal(
      classifyAdminReportError({ message: 'GFH_REPORT_SALE_NOT_FOUND' }).code,
      'GFH_REPORT_SALE_NOT_FOUND'
    )
    assert.equal(
      classifyAdminReportError({ message: 'GFH_REPORT_CUSTOMER_NOT_FOUND' })
        .code,
      'GFH_REPORT_CUSTOMER_NOT_FOUND'
    )

    assert.equal(
      sanitizeAdminDestination(`/admin/sales/${SAMPLE_UUID}`),
      `/admin/sales/${SAMPLE_UUID}`
    )
    assert.equal(
      sanitizeAdminDestination(`/admin/customers/${SAMPLE_UUID}`),
      `/admin/customers/${SAMPLE_UUID}`
    )

    assert.equal(
      validateAnalyticsDateRange('2026-12-09', '2026-12-08', '2026-12-08').ok,
      false
    )
    assert.equal(
      validateAnalyticsDateRange('2016-01-01', '2026-12-08', '2026-12-08').ok,
      false
    )
    assert.equal(formatCostStatusBadge('review_required').tone, 'danger')
    assert.equal(formatCustomerStatusBadge('disabled').label, 'Disabled')
  })
})
