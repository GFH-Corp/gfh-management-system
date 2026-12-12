import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DEFAULT_PRODUCT_IMAGE_TRIM,
  MAX_PROCESSED_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGE_BYTES,
  NORMALIZED_IMAGE_BACKGROUND,
  NORMALIZED_IMAGE_SIZE,
  advanceImageFallbackOnError,
  buildProductImageCandidateUrls,
  computeNormalizedImageLayout,
  drawNormalizedImageToContext,
  isValidProductImagePathForEntity,
  resolveActiveImageCandidate,
  validateDecodedImageDimensions,
  validateProcessedProductImageSize,
  validateProductImageFileMeta,
  validateProductImageTrim,
  type Canvas2DDrawSurface,
} from '../src/utils/productImageModel.ts'
import {
  validateProductForm,
  validateVariantForm,
  type AdminCatalogDetailResponse,
  type AdminCatalogVariant,
  type AdminSaveCatalogParams,
  type CatalogEntityType,
} from '../src/utils/adminCatalogModel.ts'
import {
  applyPersistedProductImageToDetail,
  applyPersistedVariantImageToDetail,
  buildPersistedProductImageUpdate,
  buildPersistedVariantImageUpdate,
  executePersistedImageSubmission,
  filterRecoverableStorageObjects,
  mergeProductDetailIntoDraft,
  type AdminCatalogProductRecord,
} from '../src/utils/productImagePersistence.ts'

const PROD_ID = '11111111-2222-4333-8444-555555555555'
const VAR_ID = '22222222-3333-4444-8555-666666666666'
const VAR_2_ID = '33333333-4444-4555-8666-777777777777'
const IMG_A = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const IMG_B = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'
const IMG_C = 'cccccccc-dddd-4eee-8fff-111111111111'

const fakeResolver = (p: string) =>
  `https://lgixsxwtvzoqfnkyqbgd.supabase.co/storage/v1/object/public/gfh-product-images/${p}`

describe('Phase 7.2 — Product Image Normalization Geometry & Validation', () => {
  it('normalizes portrait (tall bottle), landscape (wide box), and square sources onto an exact 800×800 white canvas preserving aspect ratio and centering', () => {
    // Tall bottle (portrait 600×1800, 1:3 aspect ratio)
    const portrait = computeNormalizedImageLayout(600, 1800)
    assert.equal(portrait.ok, true)
    if (portrait.ok) {
      const { layout } = portrait
      assert.equal(layout.canvasSize, NORMALIZED_IMAGE_SIZE)
      assert.equal(layout.backgroundColor, '#FFFFFF')
      assert.equal(layout.paddingPx, 40)
      assert.equal(layout.draw.dw, 240)
      assert.equal(layout.draw.dh, 720)
      assert.equal(layout.draw.dx, 280)
      assert.equal(layout.draw.dy, 40)
      assert.equal(layout.wasUpscaled, false)
      assert.ok(Math.abs(layout.draw.dw / layout.draw.dh - 600 / 1800) < 0.005)
    }

    // Wide wholesale box/case (landscape 1800×900, 2:1 aspect ratio)
    const landscape = computeNormalizedImageLayout(1800, 900)
    assert.equal(landscape.ok, true)
    if (landscape.ok) {
      const { layout } = landscape
      assert.equal(layout.canvasSize, 800)
      assert.equal(layout.draw.dw, 720)
      assert.equal(layout.draw.dh, 360)
      assert.equal(layout.draw.dx, 40)
      assert.equal(layout.draw.dy, 220)
      assert.equal(layout.wasUpscaled, false)
      assert.ok(Math.abs(layout.draw.dw / layout.draw.dh - 2) < 0.005)
    }

    // Standard square photo (1200×1200)
    const square = computeNormalizedImageLayout(1200, 1200)
    assert.equal(square.ok, true)
    if (square.ok) {
      const { layout } = square
      assert.equal(layout.canvasSize, 800)
      assert.equal(layout.draw.dw, 720)
      assert.equal(layout.draw.dh, 720)
      assert.equal(layout.draw.dx, 40)
      assert.equal(layout.draw.dy, 40)
      assert.equal(layout.wasUpscaled, false)
    }

    // Small/low-resolution source (320×240) must NOT be upscaled
    const small = computeNormalizedImageLayout(320, 240)
    assert.equal(small.ok, true)
    if (small.ok) {
      const { layout } = small
      assert.equal(layout.canvasSize, 800)
      assert.equal(layout.draw.dw, 320)
      assert.equal(layout.draw.dh, 240)
      assert.equal(layout.draw.dx, 240)
      assert.equal(layout.draw.dy, 280)
      assert.equal(layout.wasUpscaled, false)
    }
  })

  it('paints solid pure white (#FFFFFF) over the full 800×800 canvas strictly before drawing the image (prevents black transparent/JPEG backgrounds)', () => {
    const layoutRes = computeNormalizedImageLayout(1000, 500, {
      top: 10,
      bottom: 10,
      left: 5,
      right: 5,
    })
    assert.equal(layoutRes.ok, true)
    if (!layoutRes.ok) return

    const calls: Array<{ op: string; args: unknown[] }> = []
    let currentFillStyle: string | CanvasGradient | CanvasPattern = ''
    const mockCtx: Canvas2DDrawSurface = {
      get fillStyle() {
        return currentFillStyle
      },
      set fillStyle(val) {
        currentFillStyle = val
        calls.push({ op: 'fillStyle', args: [val] })
      },
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      fillRect(x, y, w, h) {
        calls.push({ op: 'fillRect', args: [x, y, w, h, currentFillStyle] })
      },
      drawImage(_img, sx, sy, sw, sh, dx, dy, dw, dh) {
        calls.push({
          op: 'drawImage',
          args: [sx, sy, sw, sh, dx, dy, dw, dh],
        })
      },
    }

    drawNormalizedImageToContext(
      mockCtx,
      {} as CanvasImageSource,
      layoutRes.layout
    )

    assert.equal(calls[0].op, 'fillStyle')
    assert.equal(calls[0].args[0], NORMALIZED_IMAGE_BACKGROUND)
    assert.equal(calls[1].op, 'fillRect')
    assert.deepEqual(calls[1].args, [0, 0, 800, 800, '#FFFFFF'])
    assert.equal(calls[2].op, 'drawImage')
    assert.deepEqual(calls[2].args, [
      50,
      50,
      900,
      400,
      layoutRes.layout.draw.dx,
      layoutRes.layout.draw.dy,
      layoutRes.layout.draw.dw,
      layoutRes.layout.draw.dh,
    ])
  })

  it('validates manual trim bounds, decoded dimensions, file metadata, and 2 MiB processed output cap', () => {
    // Default trim is 0% (no cropping)
    assert.deepEqual(DEFAULT_PRODUCT_IMAGE_TRIM, {
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    })
    assert.equal(validateProductImageTrim({ top: 10, bottom: 10, left: 5, right: 5 }).ok, true)
    assert.equal(validateProductImageTrim({ top: -1 }).ok, false)
    assert.equal(validateProductImageTrim({ left: 46 }).ok, false)
    assert.equal(validateProductImageTrim({ top: 45, bottom: 45 }).ok, true)
    assert.equal(validateProductImageTrim({ top: Number.NaN }).ok, false)

    // Tiny remaining crop area rejected
    const overTrimmed = computeNormalizedImageLayout(40, 40, {
      top: 40,
      bottom: 40,
      left: 0,
      right: 0,
    })
    assert.equal(overTrimmed.ok, false)

    // Decoded dimension & decompression bomb safety checks
    assert.equal(validateDecodedImageDimensions(0, 500).ok, false)
    assert.equal(validateDecodedImageDimensions(-10, 500).ok, false)
    assert.equal(validateDecodedImageDimensions(12000, 1000).ok, false)
    assert.equal(validateDecodedImageDimensions(8000, 8000).ok, false) // 64 MP > 40 MP
    assert.equal(validateDecodedImageDimensions(2000, 2000).ok, true)

    // Source file metadata validation (5 MiB source cap, JPEG/PNG/WebP only)
    assert.equal(
      validateProductImageFileMeta({ name: 'empty.png', type: 'image/png', size: 0 }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({ name: 'vector.svg', type: 'image/svg+xml', size: 512 }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({ name: 'doc.pdf', type: 'application/pdf', size: 1024 }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({
        name: 'oversized.jpg',
        type: 'image/jpeg',
        size: MAX_PRODUCT_IMAGE_BYTES + 1,
      }).ok,
      false
    )
    assert.equal(
      validateProductImageFileMeta({ name: 'bottle.webp', type: 'image/webp', size: 250_000 }).ok,
      true
    )

    // Processed normalized output validation (2 MiB ceiling)
    assert.equal(validateProcessedProductImageSize(0).ok, false)
    assert.equal(
      validateProcessedProductImageSize(MAX_PROCESSED_PRODUCT_IMAGE_BYTES).ok,
      true
    )
    assert.equal(
      validateProcessedProductImageSize(MAX_PROCESSED_PRODUCT_IMAGE_BYTES + 1).ok,
      false
    )
  })

  it('enforces variant -> product -> placeholder fallback order, resets on variant change, and prevents infinite error loops', () => {
    const productPath = `products/${PROD_ID}/${IMG_A}.webp`
    const variantPath = `variants/${VAR_ID}/${IMG_B}.webp`
    const variant2Path = `variants/${VAR_2_ID}/${IMG_C}.webp`

    const candidates = buildProductImageCandidateUrls(
      variantPath,
      productPath,
      fakeResolver
    )
    assert.equal(candidates.length, 2)
    assert.ok(candidates[0].endsWith(variantPath))
    assert.ok(candidates[1].endsWith(productPath))

    // Starts on selected variant image
    let state = { candidateKey: candidates.join('|'), index: 0 }
    assert.equal(
      resolveActiveImageCandidate(candidates, state).activeUrl,
      candidates[0]
    )

    // Variant image fails -> falls back to main product image
    state = advanceImageFallbackOnError(candidates, state)
    assert.equal(
      resolveActiveImageCandidate(candidates, state).activeUrl,
      candidates[1]
    )

    // Main product image fails -> falls back to null (standard placeholder)
    state = advanceImageFallbackOnError(candidates, state)
    assert.equal(resolveActiveImageCandidate(candidates, state).activeUrl, null)

    // Repeated error calls never loop or exceed candidates.length
    const bounded = advanceImageFallbackOnError(candidates, state)
    assert.equal(bounded.index, candidates.length)
    assert.equal(resolveActiveImageCandidate(candidates, bounded).activeUrl, null)

    // Switching to another variant automatically resets fallback index to 0
    const nextCandidates = buildProductImageCandidateUrls(
      variant2Path,
      productPath,
      fakeResolver
    )
    const afterSwitch = resolveActiveImageCandidate(nextCandidates, bounded)
    assert.equal(afterSwitch.activeIndex, 0)
    assert.equal(afterSwitch.activeUrl, nextCandidates[0])

    // Missing both variant and product images resolves cleanly to placeholder ([])
    assert.deepEqual(
      buildProductImageCandidateUrls(null, null, fakeResolver),
      []
    )
  })
})

describe('Phase 7.2 — Product Card, Checkout, POS & Admin Presentation Regressions (Static Source)', () => {
  const root = process.cwd()
  const frameCss = readFileSync(
    resolve(root, 'src/components/ProductImageFrame.css'),
    'utf8'
  )
  const catalogTsx = readFileSync(
    resolve(root, 'src/customer/ProductCatalog.tsx'),
    'utf8'
  )
  const catalogCss = readFileSync(
    resolve(root, 'src/customer/ProductCatalog.css'),
    'utf8'
  )
  const detailsTsx = readFileSync(
    resolve(root, 'src/customer/ProductDetails.tsx'),
    'utf8'
  )
  const cartTsx = readFileSync(
    resolve(root, 'src/customer/ShoppingCart.tsx'),
    'utf8'
  )
  const checkoutTsx = readFileSync(
    resolve(root, 'src/customer/Checkout.tsx'),
    'utf8'
  )
  const posTsx = readFileSync(
    resolve(root, 'src/pos/PosWorkspace.tsx'),
    'utf8'
  )
  const posCss = readFileSync(
    resolve(root, 'src/staff/staffPos.css'),
    'utf8'
  )
  const uploadFieldTsx = readFileSync(
    resolve(root, 'src/admin/components/shared/ProductImageUploadField.tsx'),
    'utf8'
  )
  const imageServiceTs = readFileSync(
    resolve(root, 'src/services/productImageService.ts'),
    'utf8'
  )

  it('enforces white image backgrounds, object-fit: contain, no decorative curves, and preserves existing catalog grid columns', () => {
    assert.ok(frameCss.includes('background-color: #ffffff;'))
    assert.ok(frameCss.includes('object-fit: contain;'))
    assert.ok(catalogTsx.includes('<ProductImageFrame'))
    assert.ok(!catalogTsx.includes('catalog-curve'))
    assert.ok(catalogCss.includes('grid-template-columns: repeat(3, minmax(0, 1fr));'))
    assert.ok(catalogCss.includes('height: 100%;'))

    assert.ok(detailsTsx.includes('<ProductImageFrame'))
    assert.ok(!detailsTsx.includes('details-curve'))

    assert.ok(cartTsx.includes('<ProductImageFrame'))
    assert.ok(checkoutTsx.includes('<ProductImageFrame'))
    assert.ok(!checkoutTsx.includes('<div className="checkout-product-image">📦</div>'))

    assert.ok(posTsx.includes('<ProductImageFrame'))
    assert.ok(!posCss.includes('object-fit: cover;'))
    assert.ok(posCss.includes('object-fit: contain;'))
  })

  it('preserves safe immutable uploads (upsert: false), pre-upload preview workflow, object URL cleanup, and no storage delete calls', () => {
    assert.ok(imageServiceTs.includes('upsert: false'))
    assert.ok(!imageServiceTs.includes('.remove('))
    assert.ok(uploadFieldTsx.includes('Confirm, Upload & Save Photo'))
    assert.ok(uploadFieldTsx.includes('Confirm & Upload to Draft'))
    assert.ok(uploadFieldTsx.includes('Retry Saving Photo Reference'))
    assert.ok(uploadFieldTsx.includes('Attach Existing Photo'))
    assert.ok(uploadFieldTsx.includes('Confirm Remove Photo'))
    assert.ok(uploadFieldTsx.includes('Reset Adjustments'))
    assert.ok(uploadFieldTsx.includes('Customer Product Card Preview'))
    assert.ok(uploadFieldTsx.includes('URL.revokeObjectURL'))
    assert.ok(uploadFieldTsx.includes('inFlightRef.current'))
    // Draft/saved image path is only updated after uploadNormalizedProductImage succeeds
    const uploadIdx = uploadFieldTsx.indexOf('await uploadNormalizedProductImage(')
    const persistIdx = uploadFieldTsx.indexOf('await runImmediatePersist(')
    assert.ok(uploadIdx > 0 && persistIdx > uploadIdx)
  })
})

describe('Phase 7.2 — Product & Variant Image Persistence, Retry, Conflict, Recovery & Draft Preservation', () => {
  const ADMIN_ID = '99999999-aaaa-4bbb-8ccc-dddddddddddd'
  const CAT_ID = '44444444-5555-4666-8777-888888888888'
  const BRAND_ID = '55555555-6666-4777-8888-999999999999'
  const PROD_V5_ID = '12345678-1234-5678-9abc-def012345678'
  const OTHER_PROD_ID = '87654321-4321-4876-8cba-0987654321fe'

  const sampleProduct: AdminCatalogProductRecord = {
    id: PROD_V5_ID,
    category_id: CAT_ID,
    brand_id: BRAND_ID,
    name: 'Sample Coffee Mix',
    description: 'Persisted product description.',
    image_path: null,
    is_active: true,
    created_at: '2026-12-08T00:00:00Z',
    row_version: 3,
  }

  const sampleVariant: AdminCatalogVariant = {
    id: VAR_ID,
    product_id: PROD_V5_ID,
    sku: 'COF-001',
    variant_name: 'Original Roast',
    size_label: '20 g Sachet',
    image_path: null,
    is_active: true,
    identity_locked: true,
    effective_active: true,
    created_at: '2026-12-08T00:00:00Z',
    row_version: 5,
    selling_units: [],
  }

  const sampleDetail: AdminCatalogDetailResponse = {
    product: sampleProduct,
    category: {
      id: CAT_ID,
      name: 'Coffee & Dairy',
      sort_order: 1,
      is_active: true,
      created_at: '2026-12-08T00:00:00Z',
      row_version: 1,
    },
    brand: {
      id: BRAND_ID,
      name: 'Sample Roasters',
      is_active: true,
      created_at: '2026-12-08T00:00:00Z',
      row_version: 1,
    },
    effective_active: true,
    variants: [sampleVariant],
  }

  it('persists existing product photo using persisted DB fields, exact row_version, and updates local state without saving unrelated drafts', async () => {
    const uploadedPath = `products/${PROD_V5_ID}/${IMG_A}.webp`
    const built = buildPersistedProductImageUpdate({
      ownerId: ADMIN_ID,
      product: sampleProduct,
      nextImagePath: uploadedPath,
    })
    assert.equal(built.ok, true)
    if (!built.ok) return

    assert.equal(built.submission.payload.p_entity, 'product')
    assert.equal(built.submission.payload.p_id, PROD_V5_ID)
    assert.equal(built.submission.payload.p_expected_version, 3)
    assert.equal(built.submission.payload.p_data.name, 'Sample Coffee Mix')
    assert.equal(
      built.submission.payload.p_data.description,
      'Persisted product description.'
    )
    assert.equal(built.submission.payload.p_data.image_path, uploadedPath)

    let receivedPayload: AdminSaveCatalogParams<CatalogEntityType> | null = null
    const outcome = await executePersistedImageSubmission({
      submission: built.submission,
      saveEntity: async (payload) => {
        receivedPayload = payload
        return {
          entity: 'product',
          row: {
            ...sampleProduct,
            image_path: uploadedPath,
            row_version: 4,
          },
          replayed: false,
        }
      },
    })

    assert.ok(receivedPayload)
    assert.equal(outcome.ok, true)
    if (outcome.ok) {
      assert.equal(outcome.persistedPath, uploadedPath)
      assert.equal(outcome.nextRowVersion, 4)
      const updatedDetail = applyPersistedProductImageToDetail(
        sampleDetail,
        outcome.persistedPath,
        outcome.nextRowVersion
      )
      assert.equal(updatedDetail.product.image_path, uploadedPath)
      assert.equal(updatedDetail.product.row_version, 4)
      // Variant image remains completely separate
      assert.equal(updatedDetail.variants[0].image_path, null)
    }
  })

  it('persists existing variant photo preserving locked identity fields and row_version without affecting parent product image', async () => {
    const variantPath = `variants/${VAR_ID}/${IMG_B}.webp`
    const built = buildPersistedVariantImageUpdate({
      ownerId: ADMIN_ID,
      variant: sampleVariant,
      nextImagePath: variantPath,
    })
    assert.equal(built.ok, true)
    if (!built.ok) return

    assert.equal(built.submission.payload.p_entity, 'variant')
    assert.equal(built.submission.payload.p_id, VAR_ID)
    assert.equal(built.submission.payload.p_expected_version, 5)
    assert.equal(built.submission.payload.p_data.sku, 'COF-001')
    assert.equal(built.submission.payload.p_data.variant_name, 'Original Roast')
    assert.equal(built.submission.payload.p_data.size_label, '20 g Sachet')
    assert.equal(built.submission.payload.p_data.image_path, variantPath)

    const outcome = await executePersistedImageSubmission({
      submission: built.submission,
      saveEntity: async () => ({
        entity: 'variant',
        row: {
          ...sampleVariant,
          image_path: variantPath,
          row_version: 6,
        },
        replayed: false,
      }),
    })

    assert.equal(outcome.ok, true)
    if (outcome.ok) {
      assert.equal(outcome.persistedPath, variantPath)
      assert.equal(outcome.nextRowVersion, 6)
      const updatedDetail = applyPersistedVariantImageToDetail(
        sampleDetail,
        VAR_ID,
        outcome.persistedPath,
        outcome.nextRowVersion
      )
      assert.equal(updatedDetail.variants[0].image_path, variantPath)
      assert.equal(updatedDetail.variants[0].row_version, 6)
      assert.equal(updatedDetail.product.image_path, null)
    }
  })

  it('handles network-uncertain save failure with exact idempotency-key retry (zero duplicate upload) and stops on concurrent version conflict', async () => {
    const uploadedPath = `products/${PROD_V5_ID}/${IMG_A}.webp`
    const built = buildPersistedProductImageUpdate({
      ownerId: ADMIN_ID,
      product: sampleProduct,
      nextImagePath: uploadedPath,
    })
    assert.equal(built.ok, true)
    if (!built.ok) return

    // 1. Network timeout / uncertain failure preserves exact frozen submission + p_request_id
    const firstAttempt = await executePersistedImageSubmission({
      submission: built.submission,
      saveEntity: async () => {
        throw new Error('Failed to fetch')
      },
    })
    assert.equal(firstAttempt.ok, false)
    if (!firstAttempt.ok) {
      assert.equal(firstAttempt.isUncertain, true)
      assert.equal(firstAttempt.retryable, true)
      assert.equal(firstAttempt.isConflict, false)
      assert.ok(firstAttempt.frozenRetrySubmission)
      assert.equal(
        firstAttempt.frozenRetrySubmission.requestId,
        built.submission.requestId
      )

      // Retry submits the EXACT same requestId and image_path without re-uploading
      let retryRequestId = ''
      let retryPath: string | null = null
      const retryAttempt = await executePersistedImageSubmission({
        submission: firstAttempt.frozenRetrySubmission,
        saveEntity: async (payload) => {
          retryRequestId = payload.p_request_id
          retryPath =
            'image_path' in payload.p_data
              ? (payload.p_data.image_path ?? null)
              : null
          return {
            entity: 'product',
            row: { ...sampleProduct, image_path: uploadedPath, row_version: 4 },
            replayed: true,
          }
        },
      })
      assert.equal(retryAttempt.ok, true)
      assert.equal(retryRequestId, built.submission.requestId)
      assert.equal(retryPath, uploadedPath)
      if (retryAttempt.ok) {
        assert.equal(retryAttempt.replayed, true)
      }
    }

    // 2. Concurrent version conflict MUST NOT blindly retry against stale row_version
    const conflictAttempt = await executePersistedImageSubmission({
      submission: built.submission,
      saveEntity: async () => {
        throw new Error('GFH_ADMIN_VERSION_CHANGED')
      },
    })
    assert.equal(conflictAttempt.ok, false)
    if (!conflictAttempt.ok) {
      assert.equal(conflictAttempt.isConflict, true)
      assert.equal(conflictAttempt.retryable, false)
      assert.equal(conflictAttempt.frozenRetrySubmission, null)
    }
  })

  it('recovers valid previously uploaded Storage objects and strictly rejects mismatched entity IDs, scopes, folders, and invalid extensions', () => {
    const validPath = `products/${PROD_V5_ID}/${IMG_A}.webp`
    assert.equal(
      isValidProductImagePathForEntity(validPath, 'products', PROD_V5_ID),
      true
    )
    assert.equal(
      isValidProductImagePathForEntity(validPath, 'variants', PROD_V5_ID),
      false
    )
    assert.equal(
      isValidProductImagePathForEntity(validPath, 'products', OTHER_PROD_ID),
      false
    )

    // Product image builder also rejects cross-entity or wrong-scope paths
    const wrongEntity = buildPersistedProductImageUpdate({
      ownerId: ADMIN_ID,
      product: sampleProduct,
      nextImagePath: `products/${OTHER_PROD_ID}/${IMG_A}.webp`,
    })
    assert.equal(wrongEntity.ok, false)

    const wrongScope = buildPersistedVariantImageUpdate({
      ownerId: ADMIN_ID,
      variant: sampleVariant,
      nextImagePath: `products/${VAR_ID}/${IMG_A}.webp`,
    })
    assert.equal(wrongScope.ok, false)

    // Storage list discovery filters strictly and sorts newest first
    const discovered = filterRecoverableStorageObjects(
      [
        {
          name: `${IMG_A}.webp`,
          updated_at: '2026-12-11T05:00:00Z',
          metadata: { size: 33832, mimetype: 'image/webp' },
        },
        {
          name: `${IMG_B}.png`,
          updated_at: '2026-12-11T06:00:00Z',
          metadata: { size: 42100, mimetype: 'image/png' },
        },
        { name: `${IMG_C}.svg`, metadata: { size: 1200 } }, // invalid extension
        { name: 'subfolder', metadata: null }, // folder placeholder
        { name: '../escape.webp', metadata: { size: 500 } }, // traversal
        { name: 'not-a-uuid.webp', metadata: { size: 500 } }, // non-UUID filename
      ],
      'products',
      PROD_V5_ID
    )

    assert.equal(discovered.length, 2)
    assert.equal(discovered[0].objectPath, `products/${PROD_V5_ID}/${IMG_B}.png`)
    assert.equal(discovered[1].objectPath, `products/${PROD_V5_ID}/${IMG_A}.webp`)
    assert.equal(discovered[1].sizeBytes, 33832)
  })

  it('preserves dirty form fields and pending uploaded image references on variant/background reloads, and resets cleanly when navigating to another product', () => {
    const pendingPath = `products/${PROD_V5_ID}/${IMG_A}.webp`
    const dirtyDraft = {
      name: 'Sample Coffee Mix (Edited Draft)',
      categoryId: CAT_ID,
      brandId: BRAND_ID,
      description: 'Unsaved description edit',
      imagePath: pendingPath,
      isActive: true,
    }

    // Reloading same product (e.g., after variant save): dirty fields & pending image preserved
    const reloadedSameProduct: AdminCatalogDetailResponse = {
      ...sampleDetail,
      product: { ...sampleProduct, row_version: 4 },
    }
    const preserved = mergeProductDetailIntoDraft({
      previousDetail: sampleDetail,
      nextDetail: reloadedSameProduct,
      currentDraft: dirtyDraft,
      preserveDirtyFields: true,
    })
    assert.equal(preserved.name, 'Sample Coffee Mix (Edited Draft)')
    assert.equal(preserved.description, 'Unsaved description edit')
    assert.equal(preserved.imagePath, pendingPath)

    // Navigating to a different product resets drafts completely to the new product
    const otherDetail: AdminCatalogDetailResponse = {
      ...sampleDetail,
      product: {
        ...sampleProduct,
        id: OTHER_PROD_ID,
        name: 'Different Product',
        description: 'Other description',
        image_path: null,
        row_version: 1,
      },
    }
    const navigated = mergeProductDetailIntoDraft({
      previousDetail: sampleDetail,
      nextDetail: otherDetail,
      currentDraft: dirtyDraft,
      preserveDirtyFields: true,
    })
    assert.equal(navigated.name, 'Different Product')
    assert.equal(navigated.description, 'Other description')
    assert.equal(navigated.imagePath, null)
  })

  it('supports safe image removal (null image_path), refuses direct auto-save on unsaved draft records, and keeps new draft creation payloads intact', async () => {
    // Unsaved draft product (row_version 0) cannot use direct immediate photo save
    const draftProduct: AdminCatalogProductRecord = {
      ...sampleProduct,
      row_version: 0,
    }
    assert.equal(
      buildPersistedProductImageUpdate({
        ownerId: ADMIN_ID,
        product: draftProduct,
        nextImagePath: `products/${PROD_V5_ID}/${IMG_A}.webp`,
      }).ok,
      false
    )

    // New product & variant creation forms include uploaded draft image_path cleanly
    const prodForm = validateProductForm({
      name: 'New Draft Drink',
      categoryId: CAT_ID,
      brandId: BRAND_ID,
      description: 'Draft note',
      imagePath: `products/${PROD_V5_ID}/${IMG_A}.webp`,
      isActive: false,
    })
    assert.equal(prodForm.ok, true)
    if (prodForm.ok) {
      assert.equal(
        prodForm.data.image_path,
        `products/${PROD_V5_ID}/${IMG_A}.webp`
      )
    }

    const varForm = validateVariantForm({
      productId: PROD_V5_ID,
      sku: 'NEW-VAR-1',
      variantName: 'Classic',
      sizeLabel: '250 mL',
      imagePath: `variants/${VAR_ID}/${IMG_B}.webp`,
      isActive: true,
    })
    assert.equal(varForm.ok, true)
    if (varForm.ok) {
      assert.equal(varForm.data.image_path, `variants/${VAR_ID}/${IMG_B}.webp`)
    }

    // Safe removal on an existing product sends image_path: null and retains saved photo if DB fails
    const withPhoto: AdminCatalogProductRecord = {
      ...sampleProduct,
      image_path: `products/${PROD_V5_ID}/${IMG_A}.webp`,
      row_version: 4,
    }
    const removal = buildPersistedProductImageUpdate({
      ownerId: ADMIN_ID,
      product: withPhoto,
      nextImagePath: null,
    })
    assert.equal(removal.ok, true)
    if (!removal.ok) return
    assert.equal(removal.submission.payload.p_data.image_path, null)

    const failedRemoval = await executePersistedImageSubmission({
      submission: removal.submission,
      saveEntity: async () => {
        throw new Error('GFH_ADMIN_VERSION_CHANGED')
      },
    })
    assert.equal(failedRemoval.ok, false)
    // Original persisted product object remains unchanged
    assert.equal(withPhoto.image_path, `products/${PROD_V5_ID}/${IMG_A}.webp`)

    // Stabilized AdminProductEditor auth-callback ref prevents auth rerenders from re-running loadData
    const editorSrc = readFileSync(
      resolve(process.cwd(), 'src/admin/AdminProductEditor.tsx'),
      'utf8'
    )
    assert.ok(editorSrc.includes('onAuthErrorRecheckRef.current'))
    assert.ok(editorSrc.includes('[admin.id, isCreateMode, productId]'))
    assert.ok(editorSrc.includes('beforeunload'))
  })
})
