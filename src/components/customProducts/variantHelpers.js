import { queryPath, readData } from '../../services/workspace'

/** Identity of a combination, independent of the order options were chosen in. */
export function tupleKey(selections = []) {
  return selections
    .map((selection) => `${selection.dimensionId}=${selection.valueId}`)
    .sort()
    .join('|')
}

/** Every page of a variant listing, for editors that need the whole set. */
export async function readAllVariants(path, options) {
  const items = []
  let after
  do {
    const page = await readData(queryPath(path, { limit: 50, after }), options)
    items.push(...(page.items || []))
    after = page.next || undefined
  } while (after)
  return { items }
}

export function variantName(variant) {
  const options = variant.selections
    ?.map((selection) => selection.valueLabel)
    .join(' / ')
  return [options || 'Standard variant', variant.partCode]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Variants are bought and sold one item at a time. Pricing can only become
 * current once every variant has confirmed packaging, so this is always sent.
 */
export const ITEM_UNITS = {
  baseUnit: 'item',
  salesUnit: 'item',
  procurementUnit: 'item',
  salesUnitsPerProcurementUnit: 1,
  procurementMinimum: 1,
  procurementMultiple: 1,
}

/**
 * Packaging to send for a saved variant that pricing would still treat as
 * unconfirmed, or null when it is already confirmed. Mirrors the backend rule.
 */
export function packagingFix(units) {
  if (!units) return ITEM_UNITS
  const explicit =
    units.baseUnit === 'item' ||
    (units.salesUnit === 'each' &&
      ['each', 'pack', 'carton'].includes(units.procurementUnit))
  // Another unit conversion cannot be confirmed without asking for packaging.
  if (!explicit || !units.salesUnitsPerProcurementUnit) return null
  if (units.procurementMinimum != null && units.procurementMultiple != null)
    return null
  return {
    ...(units.baseUnit ? { baseUnit: units.baseUnit } : {}),
    salesUnit: units.salesUnit,
    procurementUnit: units.procurementUnit,
    salesUnitsPerProcurementUnit: units.salesUnitsPerProcurementUnit,
    procurementMinimum: units.procurementMinimum ?? 1,
    procurementMultiple: units.procurementMultiple ?? 1,
  }
}

export function packagingDescription(units) {
  if (!units) return 'Packaging not confirmed'
  if (
    units.baseUnit !== 'item' &&
    !(
      units.salesUnit === 'each' &&
      ['each', 'pack', 'carton'].includes(units.procurementUnit)
    )
  ) {
    return `1 ${units.procurementUnit} = ${units.salesUnitsPerProcurementUnit} ${units.salesUnit} (item conversion unconfirmed)`
  }
  return `1 ${units.procurementUnit} = ${units.salesUnitsPerProcurementUnit} items`
}

export function optionKey(label, entries) {
  const base = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 26)
  const prefix = (
    /^[a-z]/.test(base) ? base : `option_${base || 'value'}`
  ).slice(0, 28)
  let key = prefix
  let suffix = 2
  while (entries.some((entry) => entry.id === key))
    key = `${prefix}_${suffix++}`
  return key
}
