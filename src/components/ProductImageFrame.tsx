import { useMemo, useState } from 'react'
import { resolveStoragePublicUrl } from '../services/productImageService.ts'
import {
  advanceImageFallbackOnError,
  buildProductImageCandidateUrls,
  resolveActiveImageCandidate,
  type ProductImageFallbackState,
} from '../utils/productImageModel.ts'
import './ProductImageFrame.css'

export type ProductImageFrameVariant =
  | 'catalog'
  | 'details'
  | 'cart'
  | 'checkout'
  | 'pos'
  | 'admin-thumb'
  | 'admin-preview'

export function ProductImageFrame({
  variantImagePath,
  productImagePath,
  directSrc,
  alt,
  categoryName,
  placeholderText,
  variant = 'catalog',
  loading = 'lazy',
  className = '',
}: {
  variantImagePath?: string | null
  productImagePath?: string | null
  /** Optional direct object URL or resolved preview URL (e.g. local admin preview before upload). */
  directSrc?: string | null
  alt: string
  categoryName?: string
  placeholderText?: string
  variant?: ProductImageFrameVariant
  loading?: 'lazy' | 'eager'
  className?: string
}) {
  const candidates = useMemo(() => {
    const list: string[] = []
    const trimmedDirect =
      typeof directSrc === 'string' ? directSrc.trim() : ''
    if (trimmedDirect) {
      list.push(trimmedDirect)
    }
    for (const url of buildProductImageCandidateUrls(
      variantImagePath,
      productImagePath,
      resolveStoragePublicUrl
    )) {
      if (!list.includes(url)) {
        list.push(url)
      }
    }
    return list
  }, [directSrc, variantImagePath, productImagePath])

  const [fallbackState, setFallbackState] = useState<ProductImageFallbackState>(
    () => ({ candidateKey: candidates.join('|'), index: 0 })
  )

  const { activeUrl } = resolveActiveImageCandidate(candidates, fallbackState)
  const isCompact =
    variant === 'cart' ||
    variant === 'checkout' ||
    variant === 'admin-thumb' ||
    variant === 'admin-preview'

  const frameClass = [
    'gfh-img-frame',
    `gfh-img-frame--${variant}`,
    activeUrl ? 'has-photo' : 'is-placeholder',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={frameClass}>
      {activeUrl ? (
        <img
          className="gfh-img-frame-photo"
          src={activeUrl}
          alt={alt}
          width={800}
          height={800}
          loading={loading}
          decoding="async"
          onError={() =>
            setFallbackState((prev) =>
              advanceImageFallbackOnError(candidates, prev)
            )
          }
        />
      ) : (
        <div
          className={`gfh-img-placeholder ${isCompact ? 'compact' : ''}`}
          role="img"
          aria-label={alt}
        >
          <span className="gfh-img-placeholder-badge" aria-hidden="true">
            <svg
              width={isCompact ? 22 : 42}
              height={isCompact ? 22 : 42}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 8L12 3L3 8V16L12 21L21 16V8Z" />
              <path d="M3 8L12 13L21 8" />
              <path d="M12 13V21" />
            </svg>
          </span>
          {(placeholderText || categoryName) && variant !== 'admin-thumb' && variant !== 'checkout' && variant !== 'cart' && (
            <span className="gfh-img-placeholder-label">
              {placeholderText || categoryName}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export default ProductImageFrame
