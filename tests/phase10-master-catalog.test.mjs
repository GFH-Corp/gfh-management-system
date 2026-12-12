import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { loadMasterCatalog } from '../scripts/phase10-master-catalog.mjs'

const dir=new URL('../datasets/phase10-3/',import.meta.url)
const read=file=>readFileSync(new URL(file,dir),'utf8')
test('every sourced size maps to one parent, card and case, with source pricing provenance',async()=>{
  const master=await loadMasterCatalog()
  const preview=JSON.parse(read('catalog-preview.json'))
  const cards=preview.products.flatMap(parent=>parent.variants.map(v=>({parent,v})))
  const bySku=new Map(cards.map(c=>[c.v.sku,c]))
  assert.equal(cards.length,121)
  assert.equal(bySku.size,121)
  assert.equal(preview.products.length,61)
  assert.equal(preview.brands.length,45)
  assert.equal(preview.categories.length,7)
  assert.equal(master.digest,JSON.parse(read('manifest.json')).masterSha256)
  const parents=new Map()
  for(const r of master.rows) {
    const {parent,v}=bySku.get(r.sku)
    if(parents.has(r.parent_key)) assert.equal(parent.id,parents.get(r.parent_key))
    parents.set(r.parent_key,parent.id)
    assert.equal(parent.name,r.product_name)
    assert.equal(parent.brandName,r.brand)
    assert.equal(parent.categoryName,r.category)
    assert.equal(v.sizeLabel,r.size_label)
    assert.equal(v.imagePath,r.image_path)
    assert.equal(v.productId,parent.id)
    assert.equal(v.sellingUnits.length,1)
    const [u]=v.sellingUnits
    assert.equal(u.unitName,'case')
    assert.equal(u.piecesPerUnit,Number(r.pieces_per_case))
    assert.equal(Math.round(u.price*100),r.caseCents)
  }
})

test('every transaction line retains its master case configuration and documented simulated sale price',async()=>{
  const db=new PGlite()
  try {
    for(const name of ['selling_units','sale_items','order_items','purchase_order_items','product_variants']) {
      const csv=read(name+'.csv')
      const columns=csv.split('\n')[0].split(',')
      assert(columns.every(c=>/^[a-z_]+$/.test(c)))
      await db.exec('create table '+name+' ('+columns.map(c=>c+' text').join(',')+')')
      await db.query("copy "+name+" from '/dev/blob' with(format csv,header true)",[],{blob:new Blob([csv])})
    }
    for(const name of ['sale_items','order_items','purchase_order_items']) {
      const extra=name==='purchase_order_items'?'i.sku<>v.sku or i.unit_cost::numeric<=0':'i.unit_price::numeric<>u.price::numeric'
      const result=await db.query('select count(*)::int errors from '+name+' i left join selling_units u on u.id=i.selling_unit_id left join product_variants v on v.id=i.variant_id where u.id is null or v.id is null or i.variant_id<>u.variant_id or i.unit_name<>\'case\' or i.pieces_per_unit<>u.pieces_per_unit or i.size_label<>v.size_label or '+extra)
      assert.equal(result.rows[0].errors,0,name)
    }
  } finally {await db.close()}
})

