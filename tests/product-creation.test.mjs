import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildProductRequest, newVariant, previewSku } from '../src/utils/productCreation.ts'

const id = crypto.randomUUID()
const info = {name:'Coffee', brandId:crypto.randomUUID(), categoryId:crypto.randomUUID(), description:''}
const row = {...newVariant(), size:'20 g', pieces:'24', price:'900.50'}
const create = (rows, publish = true, online = true) => buildProductRequest(id, info, rows, publish, online)

test('a product-only draft is inactive and publishing requires case details', () => {
  const draft = create([newVariant()], false)
  assert.equal(draft.p_product.is_active, false)
  assert.deepEqual(draft.p_variants, [])
  assert.throws(() => create([]))
  assert.throws(() => create([newVariant()]))
})

test('each variant gets a stable SKU, case price and no stock entry', () => {
  const second = {...row, id:crypto.randomUUID(), size:'30 g'}
  const request = create([row, second], true, false)
  assert.equal(request.p_online, false)
  assert.equal(request.p_product.is_active, true)
  assert.equal(request.p_variants.length, 2)
  assert.deepEqual(request.p_variants[0], {
    id:row.id, variant_name:'Standard', size_label:'20 g', image_path:null, pieces_per_unit:24, price:900.5,
  })
  assert.equal(previewSku('123abc45-6789-4000-8000-999999999999'),'GFH-123ABC456789')
  assert.notEqual(previewSku(row.id), previewSku(second.id))
})

test('invalid, duplicate or incomplete rows block submission', () => {
  for (const patch of [{pieces:'1'}, {pieces:'1.5'}, {price:'0'}, {price:'1.345'}, {name:''}]) {
    assert.throws(() => create([{...row,...patch}]))
  }
  assert.throws(() => create([row,{...row,id:crypto.randomUUID(),name:' standard ',size:'20 G'}]), /different/)
})
