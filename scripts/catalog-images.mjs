import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync, renameSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { loadMasterCatalog } from './phase10-master-catalog.mjs'
import { digest, imageModule, imageStatus, manifestPath, preparedDir, preparedName } from '../build/catalog-images.mjs'
import { computeNormalizedImageLayout, validateProductImageFileMeta, validateProcessedProductImageSize, MAX_DECODED_IMAGE_PIXELS, MAX_PRODUCT_IMAGE_BYTES } from '../src/utils/productImageModel.ts'

export async function normalizePhoto(bytes, filename) {
  const meta=validateProductImageFileMeta({name:filename,size:bytes.length})
  assert(meta.ok, meta.message)
  const source=sharp(bytes,{limitInputPixels:MAX_DECODED_IMAGE_PIXELS})
  const info=await source.metadata()
  assert.equal(meta.mimeType,'image/'+info.format,'Source format must match the filename')
  assert((info.pages??1)===1,'Use a single product photograph')
  const dimensions=info.autoOrient??info
  const result=computeNormalizedImageLayout(dimensions.width,dimensions.height)
  assert(result.ok,result.message)
  const {canvasSize,backgroundColor,draw}=result.layout
  const output=await source.autoOrient().toColourspace('srgb').flatten({background:backgroundColor})
    .resize(draw.dw,draw.dh,{fit:'fill'})
    .extend({top:draw.dy,left:draw.dx,bottom:canvasSize-draw.dy-draw.dh,right:canvasSize-draw.dx-draw.dw,background:backgroundColor})
    .webp({quality:90,smartSubsample:true,effort:5}).toBuffer()
  const checked=validateProcessedProductImageSize(output.length)
  assert(checked.ok,checked.message)
  return output
}

function readOriginal(directory, filename) {
  const original = realpathSync(join(directory, filename))
  assert.equal(dirname(original), realpathSync(directory), 'Original must be in the supplied folder')
  assert(statSync(original).size <= MAX_PRODUCT_IMAGE_BYTES, filename + ' exceeds source limit')
  return readFileSync(original)
}

export async function run(command, originals=join('catalog-assets','originals')) {
  const master=await loadMasterCatalog()
  const identity=r=>({sku:r.sku,brand:r.brand,product_name:r.product_name,size_label:r.size_label,catalog_reference_url:r.source_url})
  if(command==='init') {
    const rows=master.rows.map(r=>({...identity(r),image_filename:'',source_url:'',source_description:'',permission_status:'unknown',permission_record:'',verification_status:'missing',reviewed_by:'',source_sha256:'',prepared_sha256:''}))
    writeFileSync(manifestPath,JSON.stringify(rows,null,2)+'\n',{flag:'wx'})
  }
  const rows=JSON.parse(readFileSync(manifestPath,'utf8'))
  const bySku=new Map(rows.map(r=>[r.sku,r]))
  assert.equal(rows.length,master.rows.length)
  const groups = { verified: [], unverified: [], missing: [] }
  const incoming = command === 'scan'
    ? new Set(readdirSync(originals, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name))
    : null

  for (const product of master.rows) {
    const row = bySku.get(product.sku)
    assert(row, 'Missing manifest row ' + product.sku)
    for (const [field, value] of Object.entries(identity(product))) {
      assert.equal(row[field], value, product.sku + ' ' + field)
    }

    if (incoming && !row.image_filename) {
      const matches = ['jpg', 'jpeg', 'png', 'webp'].map(ext => row.sku + '.' + ext).filter(name => incoming.has(name))
      assert(matches.length <= 1, row.sku + ' has multiple candidate files')
      if (matches.length === 1) {
        const filename = matches[0]
        row.source_sha256 = digest(readOriginal(originals, filename))
        row.image_filename = filename
        row.verification_status = 'unverified'
      }
    }

    const status = imageStatus(row)
    groups[status].push(row.sku)
    if (command !== 'prepare' || status !== 'verified') continue

    const outputPath = join(preparedDir, preparedName(row))
    if (!existsSync(join(originals, row.image_filename)) && row.prepared_sha256 && existsSync(outputPath)) {
      assert.equal(digest(readFileSync(outputPath)), row.prepared_sha256, row.sku + ' prepared file changed')
      continue
    }
    const bytes = readOriginal(originals, row.image_filename)
    assert.equal(digest(bytes), row.source_sha256, row.sku + ' original changed since review')
    const output = await normalizePhoto(bytes, row.image_filename)
    const outputHash = digest(output)
    mkdirSync(preparedDir, { recursive: true })
    if (!existsSync(outputPath) || digest(readFileSync(outputPath)) !== outputHash) writeFileSync(outputPath, output)
    row.prepared_sha256 = outputHash
  }
  if (command === 'prepare') imageModule(rows, process.cwd())
  if (command === 'scan' || command === 'prepare') {
    writeFileSync(manifestPath + '.tmp', JSON.stringify(rows, null, 2) + '\n')
    renameSync(manifestPath + '.tmp', manifestPath)
  }
  if(command==='check') imageModule(rows,process.cwd())
  console.log(Object.entries(groups).map(([k,v])=>k+' '+v.length).join(', '))
  if(command==='report') console.log(JSON.stringify(groups,null,2))
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const command=process.argv[2]??'report'
  assert(['init','scan','prepare','check','report'].includes(command),'Use init, scan, prepare, check or report')
  await run(command,process.argv[3])
}

