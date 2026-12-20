import { useEffect, useMemo, useRef, useState } from 'react'
import { Package } from 'lucide-react'
import { CustomProductThumbnail } from '../../customProducts/CustomProductThumbnail'

/**
 * A product's photo. It is only fetched once the product is on screen, because a photo takes two
 * requests unless the product list sent a ready `thumbnail`.
 */
export function ProductPhoto({ id, name, revision = 0, thumbnail = null, className = '' }) {
  const frame = useRef(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  // The thumbnail loads again when it gets a new object, so keep the same one while typing.
  const url = thumbnail?.url
  const product = useMemo(() => ({ id, name, revision, thumbnail: url ? { url } : null }), [id, name, revision, url])

  useEffect(() => {
    if (visible || !frame.current) return undefined
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true)
    }, { rootMargin: '160px' })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [visible])

  return <span ref={frame} className={`product-photo ${className}`} aria-hidden="true">
    {visible && id ? <CustomProductThumbnail product={product} /> : <Package size={20} />}
  </span>
}
