import { useEffect, useState } from 'react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { customProductPaths } from '../../services/customProductApi'
import { readData } from '../../services/workspace'
import { Avatar } from '../ui/Avatar'

function safeImageUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

/**
 * The product's cover. Product lists and the picker send a small ready picture
 * (`thumbnail.url`); without one (older images, or an expired link) the cover
 * is read on its own, which takes two requests.
 */
export function CustomProductThumbnail({ product }) {
  const { base } = useWorkspace()
  const path = customProductPaths.detail(base, product.id)
  const imageKey = `${path}:${product.revision}`
  const listed = safeImageUrl(product.thumbnail?.url)
  const [brokenListed, setBrokenListed] = useState(null)
  const useListed = Boolean(listed) && brokenListed !== listed
  const [image, setImage] = useState(null)

  useEffect(() => {
    if (useListed) return undefined
    const controller = new AbortController()
    let refreshTimer

    async function load() {
      try {
        const media = await readData(`${path}/media`, { signal: controller.signal })
        const assetId = media.effectiveAssetId || media.items?.find((asset) => asset.state === 'ready')?.id
        if (!assetId) {
          if (!controller.signal.aborted) setImage(null)
          return
        }
        const access = await readData(`${path}/media/${encodeURIComponent(assetId)}/access`, {
          signal: controller.signal,
        })
        const src = safeImageUrl(access.url)
        if (!src) throw new Error('Invalid product image URL')
        if (controller.signal.aborted) return
        setImage({ key: imageKey, src })
        // Private URLs expire. Refresh while the row is mounted, keeping URLs
        // in component memory rather than persisting them with product data.
        const ttl = Math.min(300, Number(access.expiresInSeconds) || 300)
        refreshTimer = setTimeout(load, Math.max(1000, (ttl - 5) * 1000))
      } catch {
        if (!controller.signal.aborted) setImage(null)
      }
    }

    void load()
    return () => {
      controller.abort()
      clearTimeout(refreshTimer)
    }
  }, [path, imageKey, product, useListed])

  return (
    <Avatar
      name={product.name?.trim().replace(/\s+/g, ' ') || ''}
      src={useListed ? listed : image?.key === imageKey ? image.src : undefined}
      className="product-list-thumbnail"
      aria-hidden="true"
      // A picture's error doesn't bubble, so catch it on the way down. Listed
      // links expire after 5 minutes and the product list is kept in memory.
      onErrorCapture={() => (useListed ? setBrokenListed(listed) : setImage(null))}
    />
  )
}
