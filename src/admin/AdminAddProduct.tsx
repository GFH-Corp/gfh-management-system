import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getSupabaseClient } from '../lib/supabaseClient.ts'
import { fetchAdminCatalogOptions } from '../services/adminCatalogService.ts'
import { prepareNormalizedProductImage, uploadNormalizedProductImage } from '../services/productImageService.ts'
import { classifyAdminCatalogInventoryError, type AdminCatalogOptionsResponse } from '../utils/adminCatalogModel.ts'
import { validateProductImageFileMeta } from '../utils/productImageModel.ts'
import { buildProductRequest, newVariant, previewSku, type NewVariant } from '../utils/productCreation.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import './addProduct.css'

type Request = ReturnType<typeof buildProductRequest>

function Photo({ label, file, change }: {
  label: string
  file: File | null
  change: (file: File | null) => void
}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!file) { setUrl(''); return }
    const link = URL.createObjectURL(file)
    setUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [file])
  return <div className="new-photo">
    {url && <img src={url} alt={label + ' preview'} />}
    <label className="new-upload">
      {file ? 'Replace photo' : '+ Add photo'}
      <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={label}
        onChange={e => {
          const selected = e.target.files?.[0]
          e.target.value = ''
          if (!selected) return
          const valid = validateProductImageFileMeta(selected)
          if (!valid.ok) { setError(valid.message); return }
          setError('')
          change(selected)
        }}/>
    </label>
    {file && <button type="button" className="new-link" onClick={() => { change(null); setError('') }}>Clear</button>}
    {error && <span role="alert">{error}</span>}
  </div>
}

export default function AdminAddProduct() {
  const {admin} = useAdminOutletContext()
  return <CreateForm key={admin.id} />
}

function CreateForm() {
  const navigate = useNavigate()
  const [id] = useState(() => crypto.randomUUID())
  const [options, setOptions] = useState<AdminCatalogOptionsResponse | null>(null)
  const [reload, setReload] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const [product, setProduct] = useState({name:'', brandId:'', categoryId:'', description:''})
  const [photo, setPhoto] = useState<File | null>(null)
  const [rows, setRows] = useState(() => [newVariant()])
  const [online, setOnline] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState<Request | null>(null)
  const uploads = useRef(new Map<string, {file: File; path: string}>())
  const active = useRef(false)
  const submitting = useRef(false)
  useEffect(() => {
    active.current = true
    let cancelled = false
    setLoadError(false)
    fetchAdminCatalogOptions().then(data => {
      if (!cancelled) setOptions(data)
    }).catch(() => { if (!cancelled) setLoadError(true) })
    return () => { active.current = false; cancelled = true }
  }, [reload])

  function update(row: NewVariant, patch: Partial<NewVariant>) {
    setRows(prev => prev.map(item => item.id === row.id ? {...item, ...patch} : item))
  }

  async function upload(file: File | null, target: string) {
    if (!file) return null
    const cached = uploads.current.get(target)
    if (cached?.file === file) return cached.path
    const image = await prepareNormalizedProductImage(file)
    if (!active.current) throw new Error('Form closed.')
    const result = await uploadNormalizedProductImage(image, target === id ? 'products' : 'variants', target)
    uploads.current.set(target, {file, path: result.objectPath})
    return result.objectPath
  }

  async function save(publish: boolean) {
    if (submitting.current || !options) return
    submitting.current = true
    setBusy(true)
    setError('')
    let pending: Request | null = null
    try {
      const request = retry ?? buildProductRequest(id, product, rows, publish, online)
      if (!retry) {
        request.p_product.image_path = await upload(photo, id)
        for (const [index, variant] of request.p_variants.entries()) {
          variant.image_path = await upload(rows[index].photo, variant.id)
        }
      }
      if (!active.current) return
      const client = getSupabaseClient()
      pending = request
      const { data, error: failure } = await client.rpc('admin_create_product_with_cases', request)
      if (!active.current) return
      if (failure) {
        if (failure.code === '22023' || failure.code === '42501' || failure.code === 'P0001') {
          pending = null
          setRetry(null)
          if (failure.message.includes('GFH_INACTIVE_PARENT')) throw new Error('Choose an active category and brand.')
          if (failure.message.includes('GFH_DUPLICATE_VARIANT')) throw new Error('Each variant needs a unique name and size combination.')
          throw new Error(classifyAdminCatalogInventoryError(failure).userMessage)
        }
        throw failure
      }
      if (data?.product_id !== id) throw new Error('Unexpected response')
      navigate('/admin/products/' + id, {replace: true})
    } catch (err) {
      if (!active.current) return
      setRetry(pending)
      setError(pending ? 'Save status unknown. Retry this same save to check it safely.' :
        err instanceof Error ? err.message : 'Could not save the product. Please try again.')
    } finally {
      submitting.current = false
      if (active.current) setBusy(false)
    }
  }

  if (loadError) return <section className="admin-card" role="alert">
    Could not load brands and categories. <button className="admin-btn" onClick={() => setReload(n => n + 1)}>Retry</button>
  </section>
  if (!options) return <p role="status">Loading product options…</p>
  const brands = options.brands.filter(b => b.is_active)
  const categories = options.categories.filter(c => c.is_active)
  const locked = busy || !!retry
  return <div className="admin-container new-product">
    <h1>Add Product</h1>
    <fieldset disabled={locked} onChange={() => setError('')}>
      <section className="admin-card">
        <h2>Product information</h2>
        <div className="new-grid">
          <label>Product name<input className="admin-input" required maxLength={180} placeholder="e.g. 3-in-1 Coffee"
            value={product.name} onChange={e => setProduct({...product, name:e.target.value})}/></label>
          <label>Category<select required className="admin-select" value={product.categoryId}
            onChange={e => setProduct({...product, categoryId:e.target.value})}>
            <option value="">Choose category</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label>Brand<select required className="admin-select" value={product.brandId}
            onChange={e => setProduct({...product, brandId:e.target.value})}>
            <option value="">Choose brand</option>
            {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
        </div>
        {(!categories.length || !brands.length) && <p role="alert">Create an active category and brand in Products first.</p>}
        <div className="new-extras">
          <label>Description (optional)<textarea className="admin-input" rows={2} maxLength={3000}
            value={product.description} onChange={e => setProduct({...product, description:e.target.value})}/></label>
          <div>Product photo (optional)<Photo label="Product photo" file={photo} change={setPhoto}/></div>
        </div>
      </section>
      <section className="admin-card">
        <h2>Variants and pricing</h2>
        <p>Enter the selling price for one full case. Each variant gets its own SKU.</p>
        {rows.map((row,i) => <div className="new-variant" key={row.id} role="group" aria-label={'Variant '+(i+1)}>
          <div className="new-between">
            <strong>Variant {i+1} <code>{previewSku(row.id)}</code></strong>
            {rows.length > 1 && <button type="button" className="new-link" onClick={() => {
              setRows(items => items.filter(r => r.id !== row.id))
              setError('')
            }}>Remove variant</button>}
          </div>
          <div className="new-grid">
            <label>Variant name<input className="admin-input" maxLength={150} value={row.name}
              onChange={e => update(row,{name:e.target.value})}/></label>
            <label>Size (optional)<input className="admin-input" maxLength={100} placeholder="e.g. 20 g" value={row.size}
              onChange={e => update(row,{size:e.target.value})}/></label>
            <label>Pieces per case<input className="admin-input" type="number" min="2" step="1" placeholder="24" value={row.pieces}
              onChange={e => update(row,{pieces:e.target.value})}/></label>
            <label>Price per case (₱)<input className="admin-input" inputMode="decimal" placeholder="0.00" value={row.price}
              onChange={e => update(row,{price:e.target.value})}/></label>
            <Photo label={'Variant '+(i+1)+' photo'} file={row.photo} change={photo => update(row,{photo})}/>
          </div>
        </div>)}
        <button type="button" className="admin-btn" onClick={() => { setRows(items => [...items,newVariant()]); setError('') }}>+ Add another variant</button>
      </section>
      <section className="admin-card">
        <h2>Availability</h2>
        <label className="new-online"><input type="checkbox" checked={online} onChange={e => setOnline(e.target.checked)}/>Available online when published</label>
        <p>New products start with zero stock. Receive goods in Purchasing or record opening stock for items already on hand.</p>
      </section>
    </fieldset>
    <div className="admin-card new-footer">
      {error && <p role="alert">{error}</p>}
      <div className="new-between">
        {busy ? <span role="status">Saving product…</span> : <Link to="/admin/products">Cancel</Link>}
        {retry ? <button className="admin-btn admin-btn-primary" disabled={busy} onClick={() => void save(retry.p_product.is_active)}>Retry save</button> :
          <div className="new-actions">
            <button type="button" className="admin-btn" disabled={busy} onClick={() => void save(false)}>Save Draft</button>
            <button type="button" className="admin-btn admin-btn-primary" disabled={busy} onClick={() => void save(true)}>Save &amp; Publish</button>
          </div>}
      </div>
    </div>
  </div>
}
