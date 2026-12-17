import { useEffect, useState } from 'react'
import { customProductPaths } from '../../services/customProductApi'
import { queryPath, readData } from '../../services/workspace'

// SAGE imports and updates are saved in a product's history as "sage_import" and "sage_refresh".
const fromSageAction = (event) => /^sage_/.test(event?.action || '')
const MAX_PAGES = 20

/**
 * Whether the product was imported from SAGE: true, false, or null while checking.
 * The product itself doesn't say, so this reads its history, newest first,
 * until it finds a SAGE import or update. Always false when `enabled` is off.
 */
export function useFromSage(base, productId, enabled) {
  const key = enabled ? `${base}/${productId}` : null
  const [result, setResult] = useState({ key: null, fromSage: false })
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    async function check() {
      let after
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const path = queryPath(customProductPaths.activity(base, productId), { limit: 50, after })
        const data = await readData(path, { signal: controller.signal })
        if (data.items?.some(fromSageAction)) return true
        after = data.next
        if (!after) return false
      }
      return false
    }
    check()
      .catch(() => false)
      .then((fromSage) => { if (!controller.signal.aborted) setResult({ key, fromSage }) })
    return () => controller.abort()
  }, [key, base, productId])
  if (!key) return false
  return result.key === key ? result.fromSage : null
}
