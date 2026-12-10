import { useResource } from '../../hooks/useResource'
import { readData } from '../../services/workspace'

function safeUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}

// Ready images with short-lived access URLs; the cover image comes first.
async function loadLibrary(mediaPath, { signal } = {}) {
  const media = await readData(mediaPath, { signal })
  const ready = (media.items || []).filter((asset) => asset.state === 'ready')
  const items = await Promise.all(ready.map(async (asset) => {
    try {
      const access = await readData(`${mediaPath}/${asset.id}/access`, { signal })
      const url = safeUrl(access.url)
      return url ? { id: asset.id, name: asset.filename || `Image ${asset.id.slice(-6)}`, url } : null
    } catch {
      return null // One unreadable image should not hide the rest.
    }
  }))
  return {
    items: items
      .filter(Boolean)
      .sort((a, b) => Number(b.id === media.effectiveAssetId) - Number(a.id === media.effectiveAssetId)),
  }
}

/** Photos in a product's image library, for use as a mockup background. */
export function useProductImages(productPath) {
  return useResource(productPath ? `${productPath}/media` : null, { load: loadLibrary })
}
