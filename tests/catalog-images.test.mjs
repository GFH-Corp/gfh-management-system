import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { digest, imageModule, manifestPath, preparedDir, preparedName } from '../build/catalog-images.mjs'
import { normalizePhoto, run } from '../scripts/catalog-images.mjs'

test('image manifest covers the current master with exact SKU, brand, product and size', async()=>{
  await run('check')
  assert.equal(JSON.parse(readFileSync(manifestPath)).length,121)
})

test('authorized normalization retains proportions and transparent areas become white',async()=>{
  // Geometric QA fixture; never used as a catalog photograph.
  const input=await sharp({create:{width:1200,height:400,channels:4,background:'#dd1717'}}).png().toBuffer()
  const output=await normalizePhoto(input,'TEST.png')
  const {info,data}=await sharp(output).removeAlpha().raw().toBuffer({resolveWithObject:true})
  assert.equal(info.width,800); assert.equal(info.height,800)
  const pixel=(x,y)=>data.subarray((800*y+x)*3,(800*y+x)*3+3)
  const white=(x,y)=>pixel(x,y).every(c=>c>=248)
  const red=(x,y)=>pixel(x,y)[0]>180 && pixel(x,y)[1]<60
  assert(white(400,275)&&white(35,400)&&red(45,400)&&red(400,285))
  const transparent=await sharp({create:{width:100,height:80,channels:4,background:'#00000000'}}).png().toBuffer()
  const {data:flat}=await sharp(await normalizePhoto(transparent,'TEST.png')).raw().toBuffer({resolveWithObject:true})
  assert(flat.every(c=>c>=250))
  await assert.rejects(normalizePhoto(input,'TEST.jpg'),/format/)
})

test('only reviewed local bytes can enter the image module; denied or unverified rows fall back',()=>{
  const folder=mkdtempSync(join(tmpdir(),'catalog-images-test-'))
  const bytes=Buffer.from('hash test only')
  const row={sku:'TEST-SIZE',brand:'Test',product_name:'Test product',size_label:'100 g',image_filename:'TEST-SIZE.png',source_sha256:digest(bytes),prepared_sha256:digest(bytes),permission_status:'authorized',permission_record:'test only',source_description:'generated in test',reviewed_by:'test',verification_status:'verified'}
  try {
    mkdirSync(join(folder,preparedDir),{recursive:true})
    writeFileSync(join(folder,preparedDir,preparedName(row)),bytes)
    assert(imageModule([row],folder).includes('/'+preparedDir+'/'+preparedName(row)))
    for(const blocked of [{permission_status:'denied'},{verification_status:'unverified'}])
      assert(!imageModule([{...row,...blocked}],folder).includes('import '))
    assert.throws(()=>imageModule([{...row,prepared_sha256:'changed'}],folder))
    assert.throws(()=>imageModule([{...row,permission_record:''}],folder))
    assert.throws(()=>imageModule([{...row,image_filename:'../wrong.png'}],folder))
  } finally {rmSync(folder,{recursive:true,force:true})}
})

test('batch intake binds approval to the scanned file and reuses verified prepared images', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'catalog-intake-test-'))
  const cli = fileURLToPath(new URL('../scripts/catalog-images.mjs', import.meta.url))
  const runCli = command => execFileSync(process.execPath, [cli, command, folder], { cwd: folder, encoding: 'utf8' })
  const rows = JSON.parse(readFileSync(manifestPath))
  const manifest = join(folder, manifestPath)
  const row = rows[0]
  const filename = row.sku + '.png'
  const input = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'white' } }).png().toBuffer()
  try {
    mkdirSync(join(folder, 'datasets'))
    // Start with a missing row even after the real catalog has acquired photographs.
    for (const entry of rows) Object.assign(entry, {
      image_filename: '', permission_status: 'unknown', verification_status: 'missing',
      source_sha256: '', prepared_sha256: '', reviewed_by: '', permission_record: '',
    })
    writeFileSync(manifest, JSON.stringify(rows))
    writeFileSync(join(folder, filename), input)
    assert.match(runCli('scan'), /unverified 1/)
    const scanned = JSON.parse(readFileSync(manifest))
    assert.equal(scanned[0].source_sha256, digest(input))
    assert.equal(scanned[0].permission_status, 'unknown')
    Object.assign(scanned[0], {
      source_description: 'temporary QA geometry', permission_record: 'test only',
      reviewed_by: 'test', permission_status: 'authorized', verification_status: 'verified',
    })
    writeFileSync(manifest, JSON.stringify(scanned))
    assert.match(runCli('prepare'), /verified 1, unverified 0/)
    rmSync(join(folder, filename))
    assert.match(runCli('prepare'), /verified 1, unverified 0/)
    assert.match(runCli('check'), /verified 1, unverified 0/)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
