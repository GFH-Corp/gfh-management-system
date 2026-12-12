import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const manifestPath = 'datasets/catalog-image-manifest.json'
export const preparedDir = 'catalog-assets/prepared'
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')

export function imageStatus(row) {
  assert(/^[A-Z0-9_-]+$/.test(row.sku), 'Invalid variant SKU')
  assert(['unknown','authorized','denied'].includes(row.permission_status), row.sku)
  assert(['missing','unverified','verified'].includes(row.verification_status), row.sku)
  if (!row.image_filename) {
    assert.equal(row.verification_status,'missing',row.sku)
    return 'missing'
  }
  assert.notEqual(row.verification_status,'missing',row.sku)
  if (row.verification_status !== 'verified' || row.permission_status !== 'authorized') return 'unverified'
  assert(['jpg','jpeg','png','webp'].some(ext => row.image_filename === row.sku+'.'+ext),row.sku+' filename mismatch')
  assert(/^[0-9a-f]{64}$/.test(row.source_sha256),row.sku+' needs reviewed original SHA-256')
  assert(row.permission_record?.trim() && row.reviewed_by?.trim(),row.sku+' needs permission evidence and reviewer')
  assert((row.source_url && /^https?:\/\//i.test(row.source_url)) || row.source_description?.trim(),row.sku+' needs source provenance')
  return 'verified'
}

export function preparedName(row) {
  return row.sku+'-'+row.source_sha256+'.webp'
}

// Only approved assets enter the Vite import graph. Review evidence stays on disk.
export function imageModule(rows, root) {
  const imports = [], entries = [], skus = new Set()
  for (const row of rows) {
    assert(!skus.has(row.sku),'Duplicate SKU '+row.sku)
    skus.add(row.sku)
    if (imageStatus(row) !== 'verified') continue
    const path = preparedDir+'/'+preparedName(row)
    assert.equal(digest(readFileSync(join(root,path))), row.prepared_sha256, row.sku+' needs preparation')
    const variable='asset'+imports.length
    imports.push('import '+variable+' from '+JSON.stringify('/'+path+'?url')+';')
    entries.push('['+JSON.stringify(row.sku)+',{identity:'+JSON.stringify([row.brand,row.product_name,row.size_label])+',url:'+variable+'}]')
  }
  return imports.join('\n')+'\nexport default new Map(['+entries.join(',')+']);'
}

