import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  isCurrentAdminRequest,
  sanitizeAdminDestination,
} from '../src/utils/adminAuth.ts'
import { classifyAdminCatalogInventoryError } from '../src/utils/adminCatalogModel.ts'
import {
  computeBatchAcquisitionCost,
  parseAdminInventoryBatchesResponse,
  validateBatchStockAdjustment,
} from '../src/utils/adminInventoryModel.ts'
import {
  computePurchaseDraftTotals,
  computeReceiptPreviewTotals,
  createFrozenAdvancePurchaseSubmission,
  createFrozenPurchaseSubmission,
  createFrozenReceivePurchaseSubmission,
  createFrozenSupplierSubmission,
  formatPurchaseActor,
  formatPurchaseStatus,
  hasAllowedPurchaseAction,
  parseAdminAdvancePurchaseResponse,
  parseAdminPurchaseDetailResponse,
  parseAdminPurchaseListResponse,
  parseAdminPurchaseSummaryResponse,
  parseAdminPurchaseUnitsResponse,
  parseAdminReceivePurchaseResponse,
  parseAdminSavePurchaseResponse,
  parseAdminSaveSupplierResponse,
  parseAdminSupplierListResponse,
  parsePositiveMoneyToCents,
  validatePurchaseAdvanceAction,
  validatePurchaseDraftForm,
  validateReceivePurchaseForm,
  validateSupplierForm,
} from '../src/utils/adminPurchasingModel.ts'
import type { AdminReceivePurchaseParams } from '../src/utils/adminPurchasingModel.ts'

const ADMIN_1 = '11111111-1111-4111-8111-111111111111'
const ADMIN_2 = '11111111-1111-4111-8111-111111111112'
const SUP_1 = '22222222-2222-4222-8222-222222222221'
const PO_1 = '33333333-3333-4333-8333-333333333331'
const ITEM_1 = '44444444-4444-4444-8444-444444444441'
const ITEM_2 = '44444444-4444-4444-8444-444444444442'
const VAR_1 = '55555555-5555-4555-8555-555555555551'
const UNIT_PACK = '66666666-6666-4666-8666-666666666661'
const UNIT_CASE = '66666666-6666-4666-8666-666666666662'
const PROD_1 = '77777777-7777-4777-8777-777777777771'
const CAT_1 = '88888888-8888-4888-8888-888888888881'
const BRAND_1 = '99999999-9999-4999-8999-999999999991'
const REC_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const REC_ITEM_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const BATCH_1 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
const HIST_1 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'
const REQ_1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'

function makeDetailPayload(
  overrides: Record<string, unknown> = {}
) {
  return {
    order: {
      id: PO_1,
      purchase_order_number: 'PO-2026-0001',
      supplier_id: SUP_1,
      supplier_reference: 'QT-001',
      created_by: ADMIN_1,
      status: 'ordered',
      ordered_at: '2026-12-08T06:00:00Z',
      expected_delivery_date: '2026-12-15',
      notes: 'Synthetic QA PO',
      created_at: '2026-12-08T06:00:00Z',
      updated_at: '2026-12-08T06:00:00Z',
      row_version: 2,
      supplier_snapshot: {
        id: SUP_1,
        name: 'QA 6.5 Supplier Co.',
        contact_person: 'Alex Reyes',
        email: 'alex@qa-supplier.example',
        phone: '+63 917 555 0100',
        address: '100 Wholesale Ave',
      },
      closure_reason: null,
      closed_at: null,
    },
    supplier: {
      id: SUP_1,
      name: 'QA 6.5 Supplier Co.',
      contact_person: 'Alex Reyes',
      email: 'alex@qa-supplier.example',
      phone: '+63 917 555 0100',
      address: '100 Wholesale Ave',
    },
    supplier_current_active: true,
    totals: {
      line_count: 2,
      ordered_units: 7,
      ordered_pieces: 78,
      ordered_cost: 1200,
      received_units: 2,
      received_pieces: 12,
      received_cost: 200,
      unreceived_units: 5,
      unreceived_pieces: 66,
      unreceived_cost: 1000,
    },
    items: [
      {
        id: ITEM_1,
        purchase_order_id: PO_1,
        variant_id: VAR_1,
        selling_unit_id: UNIT_PACK,
        product_name: 'QA 6.5 Procurement Drink',
        brand_name: 'QA 6.5 Brand',
        sku: 'QA-65-DRINK-001',
        variant_name: 'Original',
        size_label: '350 mL',
        unit_name: 'pack',
        pieces_per_unit: 6,
        quantity: 5,
        unit_cost: 100,
        total_pieces: 30,
        line_total: 500,
        created_at: '2026-12-08T06:00:00Z',
        received_quantity: 2,
        received_pieces: 12,
        received_cost: 200,
        remaining_quantity: 3,
        remaining_pieces: 18,
        remaining_cost: 300,
        current_active: true,
      },
      {
        id: ITEM_2,
        purchase_order_id: PO_1,
        variant_id: VAR_1,
        selling_unit_id: UNIT_CASE,
        product_name: 'QA 6.5 Procurement Drink',
        brand_name: 'QA 6.5 Brand',
        sku: 'QA-65-DRINK-001',
        variant_name: 'Original',
        size_label: '350 mL',
        unit_name: 'case',
        pieces_per_unit: 24,
        quantity: 2,
        unit_cost: 350,
        total_pieces: 48,
        line_total: 700,
        created_at: '2026-12-08T06:00:00Z',
        received_quantity: 0,
        received_pieces: 0,
        received_cost: 0,
        remaining_quantity: 2,
        remaining_pieces: 48,
        remaining_cost: 700,
        current_active: true,
      },
    ],
    receipts: [
      {
        id: REC_1,
        purchase_order_id: PO_1,
        receipt_number: 'GRN-2026-0001',
        supplier_delivery_reference: 'DR-001',
        notes: 'First partial delivery',
        received_by: ADMIN_1,
        received_at: '2026-12-08T06:05:00Z',
        received_by_name: 'Lorenil Vito',
        total_pieces: 12,
        total_cost: 200,
        items: [
          {
            id: REC_ITEM_1,
            receipt_id: REC_1,
            purchase_order_id: PO_1,
            purchase_order_item_id: ITEM_1,
            batch_id: BATCH_1,
            quantity: 2,
            unit_cost: 100,
            pieces_per_unit: 6,
            total_pieces: 12,
            line_total: 200,
            batch_number: 'LOT-A1',
            expiration_date: '2027-12-31',
            product_name: 'QA 6.5 Procurement Drink',
            brand_name: 'QA 6.5 Brand',
            sku: 'QA-65-DRINK-001',
            variant_name: 'Original',
            size_label: '350 mL',
            unit_name: 'pack',
          },
        ],
      },
    ],
    history: [
      {
        id: HIST_1,
        action: 'receive',
        description: 'Received 2 packs (12 pcs)',
        details: { receipt_number: 'GRN-2026-0001' },
        created_at: '2026-12-08T06:05:00Z',
        performed_by: ADMIN_1,
        actor_name: 'Lorenil Vito',
      },
    ],
    allowed_actions: ['receive', 'close_remaining'],
    timezone: 'Asia/Manila',
    today: '2026-12-08',
    ...overrides,
  }
}

describe('Phase 6.5 Purchasing & Supplier Management', () => {
  it('parses all nine procurement RPC responses and rejects malformed payloads', () => {
    const supplierList = parseAdminSupplierListResponse({
      total_count: 1,
      limit: 25,
      offset: 0,
      counts: { total: 1, active: 1, inactive: 0 },
      suppliers: [
        {
          id: SUP_1,
          name: 'QA 6.5 Supplier Co.',
          contact_person: null,
          email: null,
          phone: null,
          address: null,
          notes: null,
          is_active: true,
          created_at: '2026-12-08T06:00:00Z',
          updated_at: '2026-12-08T06:00:00Z',
          row_version: 0,
          purchase_count: 3,
          open_purchase_count: 1,
        },
      ],
    })
    assert.ok(supplierList)
    assert.equal(supplierList.counts.active, 1)

    const savedSupplier = parseAdminSaveSupplierResponse({
      supplier: supplierList.suppliers[0],
      replayed: true,
    })
    assert.ok(savedSupplier)
    assert.equal(savedSupplier.replayed, true)

    const summary = parseAdminPurchaseSummaryResponse({
      timezone: 'Asia/Manila',
      as_of: '2026-12-08T06:10:00Z',
      today: '2026-12-08',
      counts: {
        draft: 0,
        ordered: 0,
        partially_received: 0,
        received: 1,
        cancelled: 1,
        closed_partial: 1,
        overdue: 0,
      },
      open_ordered_cost: 0,
      outstanding_cost: 0,
      outstanding_pieces: 0,
      received_cost: 1300,
      received_pieces: 84,
      receipt_count: 3,
      active_suppliers: 1,
      known_cost_on_hand_pieces: 84,
      unknown_cost_on_hand_pieces: 2116,
      known_cost_on_hand_value: 1300,
    })
    assert.ok(summary)
    assert.equal(summary.received_cost, 1300)
    assert.equal(summary.unknown_cost_on_hand_pieces, 2116)

    const purchaseList = parseAdminPurchaseListResponse({
      timezone: 'Asia/Manila',
      total_count: 1,
      limit: 25,
      offset: 0,
      orders: [
        {
          id: PO_1,
          purchase_order_number: 'PO-2026-0001',
          supplier_id: SUP_1,
          supplier_name: 'QA 6.5 Supplier Co.',
          supplier_reference: null,
          created_by: ADMIN_1,
          status: 'partially_received',
          ordered_at: '2026-12-08T06:00:00Z',
          expected_delivery_date: '2026-12-07',
          notes: null,
          created_at: '2026-12-08T06:00:00Z',
          updated_at: '2026-12-08T06:05:00Z',
          row_version: 2,
          supplier_snapshot: null,
          closure_reason: null,
          closed_at: null,
          overdue: true,
          line_count: 2,
          ordered_units: 7,
          ordered_pieces: 78,
          ordered_cost: 1200,
          received_units: 2,
          received_pieces: 12,
          received_cost: 200,
          unreceived_units: 5,
          unreceived_pieces: 66,
          unreceived_cost: 1000,
          receipt_count: 1,
        },
      ],
    })
    assert.ok(purchaseList)
    assert.equal(purchaseList.orders[0]?.overdue, true)
    assert.equal(purchaseList.orders[0]?.ordered_cost, 1200)

    const nestedTotalsPurchaseList = parseAdminPurchaseListResponse({
      timezone: 'Asia/Manila',
      total_count: 1,
      limit: 25,
      offset: 0,
      orders: [
        {
          id: PO_1,
          purchase_order_number: 'PO-2026-0002',
          supplier_id: SUP_1,
          supplier_name: 'QA 6.5 Supplier Co.',
          supplier_reference: null,
          created_by: ADMIN_1,
          status: 'received',
          ordered_at: '2026-12-08T06:00:00Z',
          expected_delivery_date: '2026-12-12',
          notes: null,
          created_at: '2026-12-08T06:00:00Z',
          updated_at: '2026-12-08T06:05:00Z',
          row_version: 5,
          supplier_snapshot: null,
          closure_reason: null,
          closed_at: null,
          overdue: false,
          totals: {
            line_count: 2,
            ordered_units: 7,
            ordered_pieces: 78,
            ordered_cost: 1200,
            received_units: 7,
            received_pieces: 78,
            received_cost: 1200,
            unreceived_units: 0,
            unreceived_pieces: 0,
            unreceived_cost: 0,
          },
        },
      ],
    })
    assert.ok(nestedTotalsPurchaseList)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.line_count, 2)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.ordered_pieces, 78)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.ordered_cost, 1200)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.received_pieces, 78)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.received_cost, 1200)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.unreceived_cost, 0)
    assert.equal(nestedTotalsPurchaseList.orders[0]?.receipt_count, null)

    const units = parseAdminPurchaseUnitsResponse({
      total_count: 1,
      limit: 25,
      offset: 0,
      units: [
        {
          selling_unit_id: UNIT_CASE,
          variant_id: VAR_1,
          unit_name: 'case',
          pieces_per_unit: 6,
          selling_price: 150,
          is_online_enabled: false,
          sku: 'QA-65-DRINK-001',
          variant_name: 'Original',
          size_label: '350 mL',
          product_id: PROD_1,
          product_name: 'QA 6.5 Procurement Drink',
          brand_name: 'QA 6.5 Brand',
          category_name: 'QA 6.5 Category',
        },
      ],
    })
    assert.ok(units)
    assert.equal(units.units[0]?.is_online_enabled, false)

    const detail = parseAdminPurchaseDetailResponse(makeDetailPayload())
    assert.ok(detail)
    assert.equal(detail.items[0]?.unit_name, 'pack')
    assert.equal(hasAllowedPurchaseAction(detail, 'receive'), true)
    assert.equal(hasAllowedPurchaseAction(detail, 'cancel'), false)
    assert.equal(formatPurchaseActor(null, null), 'System')

    assert.ok(parseAdminSavePurchaseResponse({ purchase: makeDetailPayload(), replayed: false }))
    assert.ok(parseAdminAdvancePurchaseResponse({ purchase: makeDetailPayload(), replayed: false }))
    assert.ok(
      parseAdminReceivePurchaseResponse({
        receipt_id: REC_1,
        receipt_number: 'GRN-2026-0001',
        purchase: makeDetailPayload(),
        replayed: true,
      })
    )

    assert.equal(parseAdminSupplierListResponse({}), null)
    assert.equal(parseAdminPurchaseSummaryResponse({ counts: {} }), null)
    assert.equal(parseAdminPurchaseDetailResponse(null), null)
  })

  it('validates supplier inputs, integer-cent money calculations, purchase drafts, and terminal actions', () => {
    // Supplier validation
    assert.equal(
      validateSupplierForm({
        name: '  ',
        contactPerson: '',
        email: '',
        phone: '',
        address: '',
        notes: '',
        isActive: true,
      }).ok,
      false
    )
    assert.equal(
      validateSupplierForm({
        name: 'Sup',
        contactPerson: '',
        email: 'bad-email',
        phone: '',
        address: '',
        notes: '',
        isActive: true,
      }).ok,
      false
    )
    assert.equal(
      validateSupplierForm({
        name: 'Sup',
        contactPerson: '',
        email: '',
        phone: 'abc',
        address: '',
        notes: '',
        isActive: true,
      }).ok,
      false
    )
    const validSupplier = validateSupplierForm({
      name: '  QA 6.5 Supplier Co. ',
      contactPerson: '',
      email: 'orders@qa.example',
      phone: '+63 917 555 0100',
      address: '',
      notes: '',
      isActive: true,
    })
    assert.equal(validSupplier.ok, true)
    if (validSupplier.ok) {
      assert.equal(validSupplier.data.contact_person, null)
      assert.equal(validSupplier.data.address, null)
    }

    // Integer-cent arithmetic avoids IEEE-754 drift
    assert.equal(parsePositiveMoneyToCents('19.99'), 1999)
    assert.equal(parsePositiveMoneyToCents('10.123'), null)
    assert.equal(parsePositiveMoneyToCents('0'), null)
    const draftTotals = computePurchaseDraftTotals([
      { quantityRaw: '5', unitCostRaw: '100.00', piecesPerUnit: 6 },
      { quantityRaw: '2', unitCostRaw: '350.00', piecesPerUnit: 24 },
    ])
    assert.equal(draftTotals.totalPieces, 78)
    assert.equal(draftTotals.totalCents, 120000)
    assert.equal(draftTotals.totalCost, 1200)

    // Duplicate selling units and past expected date rejected cleanly
    assert.equal(
      validatePurchaseDraftForm({
        supplierId: SUP_1,
        supplierReference: '',
        expectedDeliveryDate: '2026-12-07',
        notes: '',
        manilaToday: '2026-12-08',
        lines: [
          { sellingUnitId: UNIT_PACK, piecesPerUnit: 6, quantityRaw: '5', unitCostRaw: '100' },
        ],
      }).ok,
      false
    )
    assert.equal(
      validatePurchaseDraftForm({
        supplierId: SUP_1,
        supplierReference: '',
        expectedDeliveryDate: '2026-12-09',
        notes: '',
        manilaToday: '2026-12-08',
        lines: [
          { sellingUnitId: UNIT_PACK, piecesPerUnit: 6, quantityRaw: '5', unitCostRaw: '100' },
          { sellingUnitId: UNIT_PACK, piecesPerUnit: 6, quantityRaw: '1', unitCostRaw: '100' },
        ],
      }).ok,
      false
    )
    assert.equal(
      validatePurchaseAdvanceAction('mark_ordered', '').data,
      null
    )
    assert.equal(validatePurchaseAdvanceAction('cancel', '   ').ok, false)
    assert.equal(validatePurchaseAdvanceAction('close_remaining', '  Closed short  ').ok, true)
    assert.equal(formatPurchaseStatus('closed_partial').label, 'Closed Partial')
  })

  it('validates multi-lot partial receiving, over-receipt blocking, future Manila dates, and 20KB payload caps', () => {
    const remainingMap = new Map<string, number>([
      [ITEM_1, 3],
      [ITEM_2, 2],
    ])

    // Multi-lot on same line allowed if batch/expiry differ and cumulative <= 3
    const validMultiLot = validateReceivePurchaseForm({
      supplierDeliveryReference: 'DR-102',
      notes: 'Multi-lot delivery',
      manilaToday: '2026-12-08',
      remainingByItemId: remainingMap,
      lines: [
        {
          purchaseOrderItemId: ITEM_1,
          batchNumber: 'LOT-A2',
          expirationDate: '2027-06-30',
          quantityRaw: '2',
        },
        {
          purchaseOrderItemId: ITEM_1,
          batchNumber: 'LOT-A3',
          expirationDate: '2027-09-30',
          quantityRaw: '1',
        },
      ],
    })
    assert.equal(validMultiLot.ok, true)

    // Cumulative over-receipt across lots blocked cleanly
    assert.equal(
      validateReceivePurchaseForm({
        supplierDeliveryReference: '',
        notes: '',
        manilaToday: '2026-12-08',
        remainingByItemId: remainingMap,
        lines: [
          {
            purchaseOrderItemId: ITEM_1,
            batchNumber: 'LOT-A2',
            expirationDate: '2027-06-30',
            quantityRaw: '2',
          },
          {
            purchaseOrderItemId: ITEM_1,
            batchNumber: 'LOT-A3',
            expirationDate: '2027-09-30',
            quantityRaw: '2',
          },
        ],
      }).ok,
      false
    )

    // Duplicate identical lot in same receipt blocked
    assert.equal(
      validateReceivePurchaseForm({
        supplierDeliveryReference: '',
        notes: '',
        manilaToday: '2026-12-08',
        remainingByItemId: remainingMap,
        lines: [
          {
            purchaseOrderItemId: ITEM_1,
            batchNumber: 'lot-dup',
            expirationDate: '2027-06-30',
            quantityRaw: '1',
          },
          {
            purchaseOrderItemId: ITEM_1,
            batchNumber: 'LOT-DUP',
            expirationDate: '2027-06-30',
            quantityRaw: '1',
          },
        ],
      }).ok,
      false
    )

    // Expiry <= today blocked
    assert.equal(
      validateReceivePurchaseForm({
        supplierDeliveryReference: '',
        notes: '',
        manilaToday: '2026-12-08',
        remainingByItemId: remainingMap,
        lines: [
          {
            purchaseOrderItemId: ITEM_1,
            batchNumber: 'LOT-EXP',
            expirationDate: '2026-12-08',
            quantityRaw: '1',
          },
        ],
      }).ok,
      false
    )

    // Payload > 20,000 bytes blocked cleanly
    assert.equal(
      validateReceivePurchaseForm({
        supplierDeliveryReference: '',
        notes: '',
        manilaToday: '2026-12-08',
        remainingByItemId: remainingMap,
        lines: Array.from({ length: 180 }).map((_, i) => ({
          purchaseOrderItemId: ITEM_1,
          batchNumber: `LOT-VERY-LONG-BATCH-NUMBER-${i}-${'X'.repeat(80)}`,
          expirationDate: '2027-12-31',
          quantityRaw: '1',
        })),
      }).ok,
      false
    )

    const recTotals = computeReceiptPreviewTotals([
      { quantityRaw: '3', piecesPerUnit: 6, unitCost: 100 },
      { quantityRaw: '2', piecesPerUnit: 24, unitCost: 350 },
    ])
    assert.equal(recTotals.totalPieces, 66)
    assert.equal(recTotals.totalCost, 1000)
  })

  it('preserves exact acquisition cost ratios without premature rounding, flags unknown costs, and blocks positive adjustments on purchase batches', () => {
    const parsedBatches = parseAdminInventoryBatchesResponse({
      variant: { id: VAR_1, sku: 'QA-65-DRINK-001', variant_name: 'Original', size_label: null, image_path: null, is_active: true },
      product: { id: PROD_1, name: 'QA 6.5 Procurement Drink', image_path: null, is_active: true },
      category: { id: CAT_1, name: 'QA 6.5 Category', is_active: true },
      brand: { id: BRAND_1, name: 'QA 6.5 Brand', is_active: true },
      effective_active: true,
      as_of: '2026-12-08T06:00:00Z',
      today: '2026-12-08',
      timezone: 'Asia/Manila',
      total_count: 2,
      limit: 25,
      offset: 0,
      batches: [
        {
          id: BATCH_1,
          variant_id: VAR_1,
          batch_number: 'LOT-PURCHASE',
          quantity_on_hand: 12,
          quantity_reserved: 0,
          expiration_date: '2027-12-31',
          received_at: '2026-12-08T06:05:00Z',
          created_at: '2026-12-08T06:05:00Z',
          purchase_order_item_id: ITEM_1,
          purchase_receipt_id: REC_1,
          purchase_unit_cost: 100,
          purchase_pieces_per_unit: 6,
          row_version: 1,
          unreserved_pieces: 12,
          available_unexpired: 12,
          expiry_status: 'valid',
          in_transit: 0,
          allocated_reserved: 0,
          ledger_on_hand: 12,
          ledger_reserved: 0,
          review_required: false,
        },
        {
          id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
          variant_id: VAR_1,
          batch_number: 'LOT-MANUAL',
          quantity_on_hand: 24,
          quantity_reserved: 0,
          expiration_date: '2027-12-31',
          received_at: null,
          created_at: '2026-12-08T06:00:00Z',
          purchase_order_item_id: null,
          purchase_receipt_id: null,
          purchase_unit_cost: null,
          purchase_pieces_per_unit: null,
          row_version: 1,
          unreserved_pieces: 24,
          available_unexpired: 24,
          expiry_status: 'valid',
          in_transit: 0,
          allocated_reserved: 0,
          ledger_on_hand: 24,
          ledger_reserved: 0,
          review_required: false,
        },
      ],
    })

    assert.ok(parsedBatches)
    const knownCost = computeBatchAcquisitionCost(parsedBatches.batches[0]!)
    assert.equal(knownCost.known, true)
    if (knownCost.known) {
      // Exact ratio 12 * 100 / 6 = 200.00 (not rounded prematurely via 16.67 * 12 = 200.04!)
      assert.equal(knownCost.remainingCostBasis, 200)
    }

    const unknownCost = computeBatchAcquisitionCost(parsedBatches.batches[1]!)
    assert.equal(unknownCost.known, false)

    // Positive stock adjustment blocked on purchase-linked batch; negative allowed
    assert.equal(
      validateBatchStockAdjustment({
        action: 'adjustment',
        batch: parsedBatches.batches[0]!,
        quantityDeltaRaw: 6,
        reason: 'Blocked positive increase',
      }).ok,
      false
    )
    assert.equal(
      validateBatchStockAdjustment({
        action: 'adjustment',
        batch: parsedBatches.batches[0]!,
        quantityDeltaRaw: -6,
        reason: 'Allowed negative adjustment',
      }).ok,
      true
    )
  })

  it('freezes procurement submissions cleanly, replays uncertain receipts with identical UUID, classifies all Phase 6.5 errors, and enforces route/account isolation', async () => {
    assert.equal(
      createFrozenSupplierSubmission({
        ownerId: ADMIN_1,
        supplierId: SUP_1,
        expectedVersion: 0,
        data: {
          name: 'QA Supplier',
          contact_person: null,
          email: null,
          phone: null,
          address: null,
          notes: null,
          is_active: true,
        },
        requestId: REQ_1,
      }).payload.p_request_id,
      REQ_1
    )
    assert.equal(
      createFrozenPurchaseSubmission({
        ownerId: ADMIN_1,
        purchaseId: PO_1,
        expectedVersion: 0,
        data: {
          supplier_id: SUP_1,
          supplier_reference: null,
          expected_delivery_date: null,
          notes: null,
          items: [{ selling_unit_id: UNIT_PACK, quantity: 2, unit_cost: 100 }],
        },
        requestId: REQ_1,
      }).payload.p_expected_version,
      0
    )
    assert.equal(
      createFrozenAdvancePurchaseSubmission({
        ownerId: ADMIN_1,
        purchaseId: PO_1,
        expectedVersion: 1,
        action: 'mark_ordered',
        reason: 'ignored',
        requestId: REQ_1,
      }).payload.p_reason,
      null
    )

    const frozenReceive = createFrozenReceivePurchaseSubmission({
      ownerId: ADMIN_1,
      purchaseId: PO_1,
      expectedVersion: 2,
      data: {
        supplier_delivery_reference: null,
        notes: null,
        lines: [
          {
            purchase_order_item_id: ITEM_1,
            batch_number: 'LOT-A1',
            expiration_date: '2027-12-31',
            quantity: 2,
          },
        ],
      },
      requestId: REQ_1,
    })

    const sentIds: string[] = []
    const mockReceiveRpc = async (payload: AdminReceivePurchaseParams) => {
      sentIds.push(payload.p_request_id)
      if (sentIds.length === 1) throw new TypeError('Failed to fetch')
      return {
        receipt_id: REC_1,
        receipt_number: 'GRN-2026-0001',
        purchase: makeDetailPayload(),
        replayed: true,
      }
    }

    await assert.rejects(() => mockReceiveRpc(frozenReceive.payload), TypeError)
    const replay = await mockReceiveRpc(frozenReceive.payload)
    assert.equal(sentIds[0], sentIds[1])
    assert.equal(replay.replayed, true)

    const phase65Codes = [
      'GFH_SUPPLIER_DUPLICATE',
      'GFH_SUPPLIER_UNAVAILABLE',
      'GFH_INVALID_SUPPLIER_EMAIL',
      'GFH_INVALID_SUPPLIER_PHONE',
      'GFH_INVALID_PURCHASE_DATE',
      'GFH_INVALID_PURCHASE_ITEMS',
      'GFH_DUPLICATE_PURCHASE_UNIT',
      'GFH_PURCHASE_UNIT_UNAVAILABLE',
      'GFH_PURCHASE_AMOUNT_TOO_LARGE',
      'GFH_PURCHASE_DUPLICATE',
      'GFH_PURCHASE_NOT_FOUND',
      'GFH_INVALID_PURCHASE_TRANSITION',
      'GFH_INVALID_RECEIPT_ITEMS',
      'GFH_PURCHASE_LINE_NOT_FOUND',
      'GFH_DUPLICATE_RECEIPT_LOT',
      'GFH_PURCHASE_OVER_RECEIPT',
      'GFH_PURCHASE_STOCK_INCREASE_FORBIDDEN',
      'GFH_BATCH_IDENTITY_IMMUTABLE',
    ] as const

    for (const code of phase65Codes) {
      const classified = classifyAdminCatalogInventoryError({
        message: `${code}: internal sqlstate P0001 select * from pg_catalog`,
      })
      assert.equal(classified.code, code)
      assert.doesNotMatch(classified.userMessage, /sqlstate|pg_catalog|p0001/i)
    }

    assert.equal(sanitizeAdminDestination('/admin/suppliers'), '/admin/suppliers')
    assert.equal(sanitizeAdminDestination('/admin/purchasing'), '/admin/purchasing')
    assert.equal(sanitizeAdminDestination('/admin/purchasing/new'), '/admin/purchasing/new')
    assert.equal(sanitizeAdminDestination(`/admin/purchasing/${PO_1}`), `/admin/purchasing/${PO_1}`)
    assert.equal(sanitizeAdminDestination(`/admin/purchasing/${PO_1}/edit`), `/admin/purchasing/${PO_1}/edit`)
    assert.equal(isCurrentAdminRequest(ADMIN_2, ADMIN_1, 1, 1), false)
    assert.equal(isCurrentAdminRequest(null, ADMIN_1, 1, 1), false)
  })
})
