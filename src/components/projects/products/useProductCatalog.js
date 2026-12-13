import { useCallback, useEffect, useRef, useState } from 'react'
import { loadAllVariants, loadPricingChoices, productPath, productVariantsPath } from '../../../api/projects'
import { readData } from '../../../services/workspace'

/**
 * What the catalog says about the products in a project: their sizes and colors and
 * their selling prices. Each product is read once and kept while the screen is open.
 *   entries[productId] = { product, variants, choices } | { error } | undefined while loading
 */
export function useProductCatalog(base, productIds, { prices }) {
  const [entries, setEntries] = useState({})
  const latest = useRef({})
  const started = useRef(new Set())

  const load = useCallback(async productId => {
    started.current.add(productId)
    let entry
    try {
      const [product, variants, choices] = await Promise.all([
        readData(productPath(base, productId)),
        loadAllVariants(productVariantsPath(base, productId)),
        prices ? loadPricingChoices(base, productId) : [],
      ])
      entry = { product, variants: variants.items, choices }
    } catch (error) {
      entry = { error }
    }
    latest.current = { ...latest.current, [productId]: entry }
    setEntries(latest.current)
    if (entry.error) throw entry.error
    return entry.product
  }, [base, prices])

  const key = [...new Set(productIds)].join()
  useEffect(() => {
    for (const productId of key ? key.split(',') : []) {
      // The card shows a failed load with a "Try again" button.
      if (!started.current.has(productId)) load(productId).catch(() => {})
    }
  }, [key, load])

  // Reads the newest answer, also in the middle of a save.
  const entryFor = useCallback(productId => latest.current[productId], [])
  return { entries, entryFor, reload: load }
}
