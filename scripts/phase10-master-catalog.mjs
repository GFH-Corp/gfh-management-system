import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'

// Read the supplied CSV with the same PostgreSQL CSV semantics used for the release.
export async function loadMasterCatalog() {
  const bytes=readFileSync(new URL('../datasets/GFH_product_master_catalog.csv',import.meta.url))
  const columns=bytes.toString('utf8').split(/\r?\n/,1)[0].replace(/^\uFEFF/,'').split(',')
  assert(columns.every(k=>/^[a-z_]+$/.test(k)))
  const db=new PGlite()
  try {
    await db.exec('create table master ('+columns.map(k=>k+' text').join(',')+', position serial)')
    await db.query("copy master ("+columns.join(',')+") from '/dev/blob' with(format csv,header true)",[],{blob:new Blob([bytes])})
    const {rows}=await db.query('select * from master order by position')
    assert.equal(new Set(rows.map(r=>r.sku.toUpperCase())).size,rows.length)
    assert.equal(rows.length,121)
    assert.equal(new Set(rows.map(r=>r.parent_key)).size,61)
    assert.equal(new Set(rows.map(r=>r.brand)).size,45)
    const assumptions={'SNK-PIA-CHS-40G':14,'BIS-SKY-ORG-850G':180,'BIS-HANSEL-MILK-31G':8,'BIS-REB-CREAM-30G':8}
    for(const r of rows) {
      assert(r.source_url && r.source_check_date && r.selling_unit==='Case')
      const pieces=Number(r.pieces_per_case)
      assert(Number.isInteger(pieces)&&pieces>1)
      assert.equal(r.activate_online,'false')
      assert.equal(r.live_stock_confirmed,'false')
      r.priceBasis=r.reference_case_price_php?'academic_reference_based':'academic_assumed_per_piece'
      r.caseCents=r.reference_case_price_php?Math.round(Number(r.reference_case_price_php)*100):assumptions[r.sku]*pieces*100
      assert(Number.isSafeInteger(r.caseCents)&&r.caseCents>0,r.sku)
    }
    return {rows,digest:createHash('sha256').update(bytes).digest('hex')}
  } finally {await db.close()}
}

