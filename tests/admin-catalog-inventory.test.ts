import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  classifyRoleLookupError,
  isCurrentAdminRequest,
  sanitizeAdminDestination,
  shouldPreserveIdentityOnTransientError,
} from '../src/utils/adminAuth.ts'
import {
  classifyAdminCatalogInventoryError,
  createFrozenCatalogSubmission,
  describeProductVisibilityState,
  parseAdminCatalogDetailResponse,
  parseAdminCatalogListResponse,
  parseAdminCatalogOptionsResponse,
  parseAdminSaveCatalogResponse,
  validateBrandForm,
  validateCategoryForm,
  validateProductForm,
  validateSellingUnitForm,
  validateVariantForm,
} from '../src/utils/adminCatalogModel.ts'
import type { AdminSaveCatalogParams } from '../src/utils/adminCatalogModel.ts'
import {
  convertWholesaleToPieces,
  createFrozenStockSubmission,
  formatExpiryStatus,
  formatInventoryStockStatus,
  formatMovementActor,
  formatMovementTypeLabel,
  formatSignedQuantityDelta,
  parseAdminChangeStockResponse,
  parseAdminInventoryBatchesResponse,
  parseAdminInventoryListResponse,
  parseAdminStockMovementsResponse,
  validateBatchStockAdjustment,
  validateOpenBatchForm,
} from '../src/utils/adminInventoryModel.ts'
import type { AdminChangeStockParams } from '../src/utils/adminInventoryModel.ts'
import {
  MAX_PRODUCT_IMAGE_BYTES,
  buildProductImageObjectPath,
  isValidProductImagePath,
  resolveProductImagePublicUrl,
  resolveVariantOrProductImageUrl,
  validateProductImageFileMeta,
} from '../src/utils/productImageModel.ts'

const ADMIN_1 = '11111111-1111-4111-8111-111111111111'
const ADMIN_2 = '11111111-1111-4111-8111-111111111112'
const CAT_1 = '22222222-2222-4222-8222-222222222221'
const BRAND_1 = '33333333-3333-4333-8333-333333333331'
const PROD_1 = '44444444-4444-4444-8444-444444444441'
const VAR_1 = '55555555-5555-4555-8555-555555555551'
const UNIT_1 = '66666666-6666-4666-8666-666666666661'
const BATCH_1 = '77777777-7777-4777-8777-777777777771'
const MOV_1 = '88888888-8888-4888-8888-888888888881'
const REQ_1 = '99999999-9999-4999-8999-999999999991'
const IMG_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const IMG_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'

describe('Phase 6.4 Admin Catalog & Inventory Management', () => {
  it('parses all four catalog RPC responses and rejects empty or malformed payloads', () => {
    const options = parseAdminCatalogOptionsResponse({
      categories: [
        {
          id: CAT_1,
          name: 'Beverages',
          sort_order: 10,
          is_active: true,
          created_at: '2026-12-08T00:00:00Z',
          row_version: 2,
        },
      ],
      brands: [
        {
          id: BRAND_1,
          name: 'GFH Harvest',
          is_active: true,
          created_at: '2026-12-08T00:00:00Z',
          row_version: 1,
        },
      ],
      counts: {
        products: 5,
        variants: 7,
        selling_units: 14,
        categories: 3,
        brands: 2,
        active_products: 4,
        online_products: 3,
      },
    })
    assert.ok(options)
    assert.equal(options.categories[0]?.row_version, 2)
    assert.equal(options.counts.online_products, 3)

    const list = parseAdminCatalogListResponse({
      total_count: 1,
      limit: 25,
      offset: 0,
      products: [
        {
          id: PROD_1,
          category_id: CAT_1,
          brand_id: BRAND_1,
          name: 'Sparkling Soda',
          description: null,
          image_path: `products/${PROD_1}/${IMG_1}.webp`,
          is_active: false,
          created_at: '2026-12-08T00:00:00Z',
          row_version: 1,
          category_name: 'Beverages',
          brand_name: 'GFH Harvest',
          effective_active: false,
          variant_count: 1,
          unit_count: 2,
          online_unit_count: 0,
        },
      ],
    })
    assert.ok(list)
    assert.equal(list.products[0]?.effective_active, false)

    const detail = parseAdminCatalogDetailResponse({
      product: {
        id: PROD_1,
        category_id: CAT_1,
        brand_id: BRAND_1,
        name: 'Sparkling Soda',
        description: null,
        image_path: null,
        is_active: true,
        created_at: '2026-12-08T00:00:00Z',
        row_version: 2,
      },
      category: {
        id: CAT_1,
        name: 'Beverages',
        sort_order: 10,
        is_active: true,
        created_at: '2026-12-08T00:00:00Z',
        row_version: 1,
      },
      brand: {
        id: BRAND_1,
        name: 'GFH Harvest',
        is_active: true,
        created_at: '2026-12-08T00:00:00Z',
        row_version: 1,
      },
      effective_active: true,
      variants: [
        {
          id: VAR_1,
          product_id: PROD_1,
          sku: 'GFH-SODA-330',
          variant_name: 'Lemon',
          size_label: '330 mL',
          image_path: `variants/${VAR_1}/${IMG_2}.webp`,
          is_active: true,
          identity_locked: true,
          effective_active: true,
          created_at: '2026-12-08T00:00:00Z',
          row_version: 3,
          selling_units: [
            {
              id: UNIT_1,
              variant_id: VAR_1,
              unit_name: 'case',
              pieces_per_unit: 6,
              price: 150,
              is_active: true,
              is_online_enabled: true,
              effective_online: true,
              created_at: '2026-12-08T00:00:00Z',
              row_version: 1,
            },
          ],
        },
      ],
    })
    assert.ok(detail)
    assert.equal(detail.variants[0]?.identity_locked, true)
    assert.equal(detail.variants[0]?.selling_units[0]?.effective_online, true)

    const saved = parseAdminSaveCatalogResponse({
      entity: 'product',
      row: { id: PROD_1, row_version: 3 },
      replayed: true,
    })
    assert.ok(saved)
    assert.equal(saved.replayed, true)

    assert.equal(parseAdminCatalogOptionsResponse({}), null)
    assert.equal(parseAdminCatalogListResponse({ products: [{}], total_count: 1, limit: 25, offset: 0 }), null)
    assert.equal(parseAdminCatalogDetailResponse(null), null)
    assert.equal(parseAdminSaveCatalogResponse({ entity: 'unknown', row: {}, replayed: false }), null)
  })

  it('validates category, brand, product, variant, and wholesale selling unit payloads strictly', () => {
    // Category rejects "All Products", control chars, and out-of-range sort_order
    assert.equal(validateCategoryForm({ name: 'All Products', sortOrderRaw: '0', isActive: true }).ok, false)
    assert.equal(validateCategoryForm({ name: '  ', sortOrderRaw: '0', isActive: true }).ok, false)
    assert.equal(validateCategoryForm({ name: 'Soda\nPop', sortOrderRaw: '0', isActive: true }).ok, false)
    assert.equal(validateCategoryForm({ name: 'Beverages', sortOrderRaw: '1000001', isActive: true }).ok, false)
    const validCat = validateCategoryForm({ name: '  QA Beverages ', sortOrderRaw: '10', isActive: true })
    assert.equal(validCat.ok, true)
    if (validCat.ok) {
      assert.equal(validCat.data.name, 'QA Beverages')
      assert.equal(validCat.data.sort_order, 10)
      assert.equal(typeof validCat.data.is_active, 'boolean')
    }

    // Brand validation
    assert.equal(validateBrandForm({ name: 'x'.repeat(121), isActive: true }).ok, false)
    assert.equal(validateBrandForm({ name: 'QA Brand', isActive: false }).ok, true)

    // Product validation preserves nullable description and image_path cleanly
    const validProd = validateProductForm({
      name: 'QA Citrus Drink',
      categoryId: CAT_1,
      brandId: BRAND_1,
      description: '   ',
      imagePath: null,
      isActive: false,
    })
    assert.equal(validProd.ok, true)
    if (validProd.ok) {
      assert.equal(validProd.data.description, null)
      assert.equal(validProd.data.image_path, null)
      assert.equal(validProd.data.is_active, false)
    }

    // Variant validation
    assert.equal(
      validateVariantForm({
        productId: PROD_1,
        sku: 'QA-SKU-01',
        variantName: 'Original',
        sizeLabel: '',
        imagePath: null,
        isActive: true,
      }).ok,
      true
    )

    // Selling unit rejects retail 1 piece, non-pack/box/case, invalid decimals, zero price, > price cap
    assert.equal(
      validateSellingUnitForm({
        variantId: VAR_1,
        unitName: 'case',
        piecesPerUnitRaw: '1',
        priceRaw: '50.00',
        isActive: true,
        isOnlineEnabled: true,
      }).ok,
      false
    )
    assert.equal(
      validateSellingUnitForm({
        variantId: VAR_1,
        unitName: 'piece',
        piecesPerUnitRaw: '6',
        priceRaw: '50.00',
        isActive: true,
        isOnlineEnabled: true,
      }).ok,
      false
    )
    assert.equal(
      validateSellingUnitForm({
        variantId: VAR_1,
        unitName: 'case',
        piecesPerUnitRaw: '12',
        priceRaw: '199.999',
        isActive: true,
        isOnlineEnabled: true,
      }).ok,
      false
    )
    for (const unitName of ['pack', 'box']) {
      assert.equal(validateSellingUnitForm({
        variantId: VAR_1, unitName, piecesPerUnitRaw: '12', priceRaw: '199.99',
        isActive: false, isOnlineEnabled: false,
      }).ok, false)
    }
    const validUnit = validateSellingUnitForm({
      variantId: VAR_1,
      unitName: 'CASE',
      piecesPerUnitRaw: '24',
      priceRaw: '440.50',
      isActive: true,
      isOnlineEnabled: false,
    })
    assert.equal(validUnit.ok, true)
    if (validUnit.ok) {
      assert.equal(validUnit.data.unit_name, 'case')
      assert.equal(validUnit.data.pieces_per_unit, 24)
      assert.equal(validUnit.data.price, 440.5)
      assert.equal(validUnit.data.is_online_enabled, false)
    }

    // Visibility explanation avoids conflating active with stocked
    const vis = describeProductVisibilityState({
      productActive: true,
      categoryActive: true,
      brandActive: true,
      effectiveActive: true,
      onlineUnitCount: 1,
      totalUnitCount: 2,
    })
    assert.equal(vis.badgeLabel, 'Storefront Eligible')
    assert.match(vis.summary, /unexpired stock/i)
  })

  it('validates product image paths, file metadata, Storage URLs, and variant-to-product fallback', () => {
    const objPath = buildProductImageObjectPath('products', PROD_1, 'webp', IMG_1)
    assert.equal(objPath, `products/${PROD_1}/${IMG_1}.webp`)
    assert.equal(isValidProductImagePath(objPath), true)
    assert.equal(isValidProductImagePath(`variants/${VAR_1}/${IMG_2}.jpeg`), true)

    // Reject traversal, leading slash, SVG, HTML, query params
    assert.equal(isValidProductImagePath(`../products/${PROD_1}/${IMG_1}.webp`), false)
    assert.equal(isValidProductImagePath(`/products/${PROD_1}/${IMG_1}.webp`), false)
    assert.equal(isValidProductImagePath(`products/${PROD_1}/${IMG_1}.svg`), false)
    assert.equal(isValidProductImagePath(`products/${PROD_1}/${IMG_1}.webp?x=1`), false)

    // File meta validation
    assert.equal(
      validateProductImageFileMeta({ name: 'evil.svg', type: 'image/svg+xml', size: 1024 }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({ name: 'doc.html', type: 'text/html', size: 1024 }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({
        name: 'huge.png',
        type: 'image/png',
        size: MAX_PRODUCT_IMAGE_BYTES + 1,
      }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({ name: 'photo.png', type: 'image/png', size: 2048 }).ok,
      true
    )

    const fakeResolver = (p: string) => `https://cdn.example.com/storage/v1/object/public/gfh-product-images/${p}`
    assert.equal(
      resolveProductImagePublicUrl(objPath, fakeResolver),
      `https://cdn.example.com/storage/v1/object/public/gfh-product-images/${objPath}`
    )
    assert.equal(
      resolveProductImagePublicUrl('data:image/svg+xml;base64,PHN2Zz4=', fakeResolver),
      null
    )
    // Variant falls back cleanly to parent product image when variant image is absent or invalid
    assert.equal(
      resolveVariantOrProductImageUrl(null, objPath, fakeResolver),
      `https://cdn.example.com/storage/v1/object/public/gfh-product-images/${objPath}`
    )
  })

  it('parses all four inventory RPC responses accurately and validates FEFO batches & movement formatting', () => {
    const invList = parseAdminInventoryListResponse({
      as_of: '2026-12-08T04:00:00Z',
      today: '2026-12-08',
      timezone: 'Asia/Manila',
      total_count: 1,
      limit: 25,
      offset: 0,
      variants: [
        {
          variant_id: VAR_1,
          sku: 'GFH-SODA-330',
          variant_name: 'Lemon',
          size_label: '330 mL',
          variant_image_path: null,
          product_id: PROD_1,
          product_name: 'Sparkling Soda',
          product_image_path: null,
          category_id: CAT_1,
          category_name: 'Beverages',
          brand_id: BRAND_1,
          brand_name: 'GFH Harvest',
          effective_active: false,
          on_hand: 60,
          reserved: 6,
          available_unexpired: 54,
          expired_on_hand: 0,
          expiring_pieces: 0,
          expiring_batches: 0,
          unknown_expiry_pieces: 0,
          batch_count: 1,
          in_transit: 12,
          expired_in_transit: 0,
          smallest_unit_pieces: 6,
          stock_status: 'in_stock',
        },
      ],
    })
    assert.ok(invList)
    assert.equal(invList.variants[0]?.in_transit, 12)
    assert.equal(formatInventoryStockStatus('low_stock').label, 'Low stock')

    const batchesRes = parseAdminInventoryBatchesResponse({
      variant: {
        id: VAR_1,
        sku: 'GFH-SODA-330',
        variant_name: 'Lemon',
        size_label: '330 mL',
        image_path: null,
        is_active: true,
      },
      product: { id: PROD_1, name: 'Sparkling Soda', image_path: null, is_active: true },
      category: { id: CAT_1, name: 'Beverages', is_active: true },
      brand: { id: BRAND_1, name: 'GFH Harvest', is_active: true },
      effective_active: true,
      as_of: '2026-12-08T04:00:00Z',
      today: '2026-12-08',
      timezone: 'Asia/Manila',
      total_count: 1,
      limit: 25,
      offset: 0,
      batches: [
        {
          id: BATCH_1,
          variant_id: VAR_1,
          batch_number: 'QA-64-B001',
          quantity_on_hand: 60,
          quantity_reserved: 6,
          expiration_date: '2027-12-31',
          received_at: '2026-12-08T04:00:00Z',
          created_at: '2026-12-08T04:00:00Z',
          purchase_order_item_id: null,
          row_version: 2,
          unreserved_pieces: 54,
          available_unexpired: 54,
          expiry_status: 'valid',
          in_transit: 0,
          allocated_reserved: 6,
          ledger_on_hand: 60,
          ledger_reserved: 6,
          review_required: false,
        },
      ],
    })
    assert.ok(batchesRes)
    assert.equal(batchesRes.batches[0]?.unreserved_pieces, 54)
    assert.equal(formatExpiryStatus('expired').tone, 'danger')

    const changeRes = parseAdminChangeStockResponse({
      action: 'adjustment',
      batch: { id: BATCH_1, row_version: 3 },
      movement_id: MOV_1,
      quantity_delta: 6,
      replayed: false,
    })
    assert.ok(changeRes)
    assert.equal(changeRes.quantity_delta, 6)

    const movementsRes = parseAdminStockMovementsResponse({
      timezone: 'Asia/Manila',
      total_count: 1,
      limit: 25,
      offset: 0,
      movements: [
        {
          id: MOV_1,
          batch_id: BATCH_1,
          movement_type: 'reservation',
          quantity_change: 0,
          reserved_change: 6,
          remarks: 'Reserved for QA pickup order',
          performed_by: null,
          created_at: '2026-12-08T04:10:00Z',
          order_id: null,
          workflow_event_id: null,
          variant_id: VAR_1,
          batch_number: 'QA-64-B001',
          expiration_date: '2027-12-31',
          sku: 'GFH-SODA-330',
          variant_name: 'Lemon',
          size_label: '330 mL',
          product_id: PROD_1,
          product_name: 'Sparkling Soda',
          brand_name: 'GFH Harvest',
          order_number: null,
          actor_name: null,
        },
      ],
    })
    assert.ok(movementsRes)
    assert.equal(formatSignedQuantityDelta(6), '+6')
    assert.equal(formatSignedQuantityDelta(-6), '-6')
    assert.equal(formatMovementTypeLabel('reservation'), 'Order Reservation')
    assert.equal(formatMovementActor(null, null), 'System / Historical')

    assert.equal(parseAdminInventoryListResponse({}), null)
    assert.equal(parseAdminStockMovementsResponse({ movements: [] }), null)
  })

  it('enforces wholesale-to-pieces conversion, Manila expiry rules, reserved-stock protection, and expired/review locks', () => {
    const conv = convertWholesaleToPieces(3, 6)
    assert.equal(conv.ok, true)
    if (conv.ok) {
      assert.equal(conv.pieces, 18)
    }
    assert.equal(convertWholesaleToPieces(0, 6).ok, false)

    // Opening stock rejects today or past expiration (Manila calendar cutoff)
    assert.equal(
      validateOpenBatchForm({
        variantId: VAR_1,
        batchNumber: 'B-01',
        expirationDate: '2026-12-08',
        quantityPiecesRaw: '60',
        reason: 'Opening count',
        manilaToday: '2026-12-08',
      }).ok,
      false
    )
    assert.equal(
      validateOpenBatchForm({
        variantId: VAR_1,
        batchNumber: 'B-01',
        expirationDate: '2026-12-09',
        quantityPiecesRaw: '60',
        reason: 'Opening count',
        manilaToday: '2026-12-08',
        existingBatchNumbers: ['b-01'],
      }).ok,
      false
    )
    assert.equal(
      validateOpenBatchForm({
        variantId: VAR_1,
        batchNumber: 'B-02',
        expirationDate: '2026-12-09',
        quantityPiecesRaw: '60',
        reason: 'Opening count',
        manilaToday: '2026-12-08',
        existingBatchNumbers: ['b-01'],
      }).ok,
      true
    )

    // Reserved stock protection: 60 on-hand with 6 reserved -> max deduct is 54
    assert.equal(
      validateBatchStockAdjustment({
        action: 'adjustment',
        batch: {
          quantity_on_hand: 60,
          quantity_reserved: 6,
          unreserved_pieces: 54,
          expiry_status: 'valid',
          review_required: false,
        },
        quantityDeltaRaw: -60,
        reason: 'Should fail into reserved',
      }).ok,
      false
    )

    // Premature expired-stock disposal blocked on valid batch
    assert.equal(
      validateBatchStockAdjustment({
        action: 'expired',
        batch: {
          quantity_on_hand: 60,
          quantity_reserved: 0,
          unreserved_pieces: 60,
          expiry_status: 'valid',
          review_required: false,
        },
        quantityDeltaRaw: -10,
        reason: 'Should fail because unexpired',
      }).ok,
      false
    )

    // Cannot increase stock on expired or unknown-expiry batch
    assert.equal(
      validateBatchStockAdjustment({
        action: 'adjustment',
        batch: {
          quantity_on_hand: 24,
          quantity_reserved: 0,
          unreserved_pieces: 24,
          expiry_status: 'expired',
          review_required: false,
        },
        quantityDeltaRaw: 6,
        reason: 'Cannot increase expired',
      }).ok,
      false
    )
    assert.equal(
      validateBatchStockAdjustment({
        action: 'adjustment',
        batch: {
          quantity_on_hand: 24,
          quantity_reserved: 0,
          unreserved_pieces: 24,
          expiry_status: 'unknown',
          review_required: false,
        },
        quantityDeltaRaw: 6,
        reason: 'Cannot increase unknown expiry',
      }).ok,
      false
    )

    // Review-required lock blocks adjustments
    assert.equal(
      validateBatchStockAdjustment({
        action: 'adjustment',
        batch: {
          quantity_on_hand: 24,
          quantity_reserved: 0,
          unreserved_pieces: 24,
          expiry_status: 'valid',
          review_required: true,
        },
        quantityDeltaRaw: 6,
        reason: 'Blocked by review_required',
      }).ok,
      false
    )
  })

  it('freezes mutations with stable requestId on uncertain retries, handles all 22 GFH_* errors, and enforces account-switch guards', async () => {
    const frozenCatalog = createFrozenCatalogSubmission({
      ownerId: ADMIN_1,
      entity: 'category',
      entityId: CAT_1,
      expectedVersion: 0,
      data: { name: 'QA Cat', sort_order: 5, is_active: true },
      requestId: REQ_1,
    })

    const sentCatalogIds: string[] = []
    const mockCatalogRpc = async (
      payload: AdminSaveCatalogParams<'category'>
    ) => {
      sentCatalogIds.push(payload.p_request_id)
      if (sentCatalogIds.length === 1) throw new TypeError('Failed to fetch')
      return { entity: 'category', row: { id: CAT_1, row_version: 1 }, replayed: true }
    }

    await assert.rejects(() => mockCatalogRpc(frozenCatalog.payload), TypeError)
    const replay = await mockCatalogRpc(frozenCatalog.payload)
    assert.equal(sentCatalogIds[0], sentCatalogIds[1])
    assert.equal(replay.replayed, true)

    const frozenStock = createFrozenStockSubmission({
      ownerId: ADMIN_1,
      action: 'adjustment',
      batchId: BATCH_1,
      expectedVersion: 2,
      data: { quantity_delta: 6, reason: 'Cycle count +6' },
      requestId: REQ_1,
    })
    const sentStockIds: string[] = []
    const mockStockRpc = async (payload: AdminChangeStockParams) => {
      sentStockIds.push(payload.p_request_id)
      return { action: 'adjustment', batch: { id: BATCH_1 }, movement_id: MOV_1, quantity_delta: 6, replayed: false }
    }
    await mockStockRpc(frozenStock.payload)
    assert.equal(sentStockIds[0], REQ_1)

    const allCodes = [
      'GFH_AUTH_REQUIRED',
      'GFH_ADMIN_REQUIRED',
      'GFH_WORKFLOW_ACCESS_DENIED',
      'GFH_INVALID_ADMIN_REQUEST',
      'GFH_INVALID_ADMIN_DATA',
      'GFH_ADMIN_REQUEST_CONFLICT',
      'GFH_ADMIN_VERSION_CHANGED',
      'GFH_CATALOG_DUPLICATE',
      'GFH_CATALOG_PARENT_NOT_FOUND',
      'GFH_CATALOG_IDENTITY_IMMUTABLE',
      'GFH_CATALOG_NOT_FOUND',
      'GFH_INVALID_WHOLESALE_UNIT',
      'GFH_INVALID_PRODUCT_IMAGE',
      'GFH_INVALID_ADMIN_FILTER',
      'GFH_BATCH_DUPLICATE',
      'GFH_BATCH_NOT_FOUND',
      'GFH_INVALID_EXPIRATION_DATE',
      'GFH_INVALID_STOCK_DELTA',
      'GFH_BATCH_NOT_EXPIRED',
      'GFH_STOCK_RESERVED_OR_INSUFFICIENT',
      'GFH_STOCK_LIMIT',
      'GFH_INVENTORY_INCONSISTENT',
    ] as const

    for (const code of allCodes) {
      const classified = classifyAdminCatalogInventoryError({
        message: `${code}: sqlstate P0001 select * from pg_tables`,
      })
      assert.equal(classified.code, code)
      assert.ok(classified.userMessage.length > 0)
      assert.doesNotMatch(classified.userMessage, /sqlstate|pg_tables|p0001/i)
    }

    assert.equal(
      classifyAdminCatalogInventoryError({ message: 'GFH_ADMIN_VERSION_CHANGED' })
        .isVersionConflict,
      true
    )
    assert.equal(
      classifyAdminCatalogInventoryError({ message: 'GFH_ADMIN_REQUEST_CONFLICT' })
        .isConflictStop,
      true
    )

    // Account switch or logout invalidates in-flight admin responses
    assert.equal(isCurrentAdminRequest(ADMIN_1, ADMIN_1, 2, 2), true)
    assert.equal(isCurrentAdminRequest(ADMIN_2, ADMIN_1, 2, 2), false)
    assert.equal(isCurrentAdminRequest(null, ADMIN_1, 2, 2), false)
    assert.equal(isCurrentAdminRequest(ADMIN_1, ADMIN_1, 3, 2), false)
  })

  it('distinguishes invalid auth from transient errors during admin/customer session checks and sanitizes Phase 6.4 routes', () => {
    assert.equal(
      classifyRoleLookupError({ status: 401, message: 'JWT expired' }),
      'auth_invalid'
    )
    assert.equal(
      classifyRoleLookupError({ code: 'PGRST301', message: 'invalid token' }),
      'auth_invalid'
    )
    assert.equal(
      classifyRoleLookupError({ status: 503, message: 'Failed to fetch' }),
      'transient'
    )
    assert.equal(classifyRoleLookupError(new TypeError('network timeout')), 'transient')

    assert.equal(shouldPreserveIdentityOnTransientError(ADMIN_1, ADMIN_1), true)
    assert.equal(shouldPreserveIdentityOnTransientError(null, ADMIN_1), false)
    assert.equal(shouldPreserveIdentityOnTransientError(ADMIN_1, null), false)
    assert.equal(shouldPreserveIdentityOnTransientError(ADMIN_1, ADMIN_2), false)

    assert.equal(sanitizeAdminDestination('/admin/products/new'), '/admin/products/new')
    assert.equal(
      sanitizeAdminDestination(`/admin/products/${PROD_1}?tab=variants`),
      `/admin/products/${PROD_1}?tab=variants`
    )
    assert.equal(
      sanitizeAdminDestination(`/admin/inventory/${VAR_1}`),
      `/admin/inventory/${VAR_1}`
    )
    assert.equal(sanitizeAdminDestination('/admin/products/not-a-uuid'), '/admin/dashboard')
  })
})
