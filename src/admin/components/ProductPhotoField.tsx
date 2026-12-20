import { useEffect, useId, useRef, useState } from 'react'
import { MAX_PRODUCT_IMAGE_BYTES, validateDecodedImageDimensions, validateProductImageFileMeta } from '../../utils/productImageModel.ts'

type Props = {
  file: File | null
  variant?: number
  onChange: (file: File | null) => void
}

function PhotoIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-8" />
    <circle cx="8.5" cy="9.5" r="1.5" />
    <path d="m3 17 4-4 4 4 5-5 4 4M19 2v6m-3-3h6" />
  </svg>
}

export function ProductPhotoField({ file, variant, onChange }: Props) {
  const label = variant ? 'Variant ' + variant + ' photo' : 'Product photo'
  const target = variant ? 'variant ' + variant : 'product'
  const input = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLButtonElement>(null)
  const lastValid = useRef<File | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const hintId = useId()
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const formats = 'JPG, PNG or WebP · ' + MAX_PRODUCT_IMAGE_BYTES / 1024 / 1024 + ' MB max'

  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function select(files: FileList | null) {
    if (!files?.length || input.current?.matches(':disabled')) return
    if (files.length !== 1) { setError('Choose one photo at a time.'); return }
    const selected = files[0]
    const check = validateProductImageFileMeta(selected)
    if (!check.ok) { setError(check.message); return }
    setError('')
    onChange(selected)
  }

  function rejectImage(message: string) {
    setError(message)
    onChange(lastValid.current === file ? null : lastValid.current)
  }

  function remove() {
    lastValid.current = null
    setError('')
    onChange(null)
    picker.current?.focus()
  }

  return <div className="product-photo-field">
    <span>{variant ? 'Photo' : 'Product photo'} <span className="photo-optional">(optional)</span></span>
    <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label={label}
      onChange={e => {
        select(e.currentTarget.files)
        e.currentTarget.value = ''
      }} />
    <div className={'photo-slot' + (file ? ' has-photo' : '') + (dragging ? ' is-dragging' : '')}
      onDragOver={e => {
        e.preventDefault()
        if (!input.current?.matches(':disabled') && e.dataTransfer.types.includes('Files')) {
          e.dataTransfer.dropEffect = 'copy'
          setDragging(true)
        }
      }}
      onDragLeave={e => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false)
      }}
      onDrop={e => {
        e.preventDefault()
        setDragging(false)
        select(e.dataTransfer.files)
      }}>
      {file && preview && <button type="button" className="photo-thumb" title="View photo"
        aria-label={'Preview photo for ' + target} onClick={() => dialog.current?.showModal()}>
        <img key={preview} src={preview} alt="" onError={() => rejectImage('Unable to open this photo. Choose another image.')}
          onLoad={e => {
            const { naturalWidth, naturalHeight } = e.currentTarget
            const check = validateDecodedImageDimensions(naturalWidth, naturalHeight)
            if (!check.ok) rejectImage(check.message)
            else lastValid.current = file
          }} />
      </button>}
      <button type="button" className="photo-pick" ref={picker}
        aria-label={(file ? 'Replace photo for ' : 'Add photo for ') + target} aria-describedby={hintId}
        onClick={() => input.current?.click()}>
        {!file && <span className="photo-icon"><PhotoIcon /></span>}
        <span className="photo-copy">
          {file && <span className="photo-filename" title={file.name}>{file.name}</span>}
          <span>{file ? 'Replace' : dragging ? 'Drop photo' : 'Add photo'}
            {!file && !dragging && <span className="photo-drop-hint"> or drop it here</span>}
          </span>
          <span id={hintId} className="photo-formats">{formats}</span>
        </span>
      </button>
      {file && <button type="button" className="photo-remove" aria-label={'Remove photo for ' + target}
        title="Remove photo" onClick={remove}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
        </svg>
      </button>}
    </div>
    {error && <span role="alert">{error}</span>}
    {file && preview && <dialog className="photo-preview" ref={dialog} aria-label={label + ' preview'}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close() }}>
      <div>
        <div className="new-between">
          <strong>{label}</strong>
          <button type="button" className="admin-btn" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <img src={preview} alt={label} />
        <span>{file.name}</span>
      </div>
    </dialog>}
  </div>
}
