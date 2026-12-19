// What the "New product" form holds, checks and sends. Plain functions (no React, no requests).

import { ITEM_UNITS, optionKey } from '../../customProducts/variantHelpers.js'
import { priceTableValues } from '../../../utils/priceTable.js'

const MAX_LABEL = 80

export function emptyPrice(from = '1') {
  return { key: crypto.randomUUID(), from, cost: '', driver: 'price', value: '' }
}

export function emptyProduct(name = '') {
  return { name, supplierId: '', itemCode: '', colors: '', sizes: '', prices: [emptyPrice()] }
}

// "Red, Navy" → ['Red', 'Navy'], without empty or repeated ones.
export function splitValues(text) {
  const result = []
  for (const part of text.split(/[,;\n]/)) {
    const label = part.trim().replace(/\s+/g, ' ').normalize('NFC')
    if (label && !result.some(item => item.toLowerCase() === label.toLowerCase())) result.push(label)
  }
  return result
}

/** Every color in every size, or one standard option when neither is filled in. */
export function buildCatalog({ colors, sizes, itemCode }) {
  const dimensions = [['color', 'Color', colors], ['size', 'Size', sizes]].flatMap(([id, label, text]) => {
    const values = []
    for (const name of splitValues(text)) values.push({ id: optionKey(name, values), label: name })
    return values.length ? [{ id, label, values }] : []
  })
  const combinations = dimensions.reduce((rows, dimension) => rows.flatMap(row => dimension.values
    .map(value => [...row, { dimensionId: dimension.id, valueId: value.id }])), [[]])
  return {
    configuration: {
      mode: dimensions.length ? 'variants' : 'single',
      dimensions,
      // A product needs the supplier's number, or a word on why there is none.
      customIdentification: itemCode.trim() ? null : 'No supplier item number',
    },
    specifications: combinations.map(selections => ({ action: 'add', selections, units: ITEM_UNITS })),
  }
}

/**
 * What still has to be filled in: { field: message }, empty when the form can be saved.
 * A SAGE product needs no supplier: the server sets it from SAGE.
 */
export function checkProduct(values, { fromSage = false } = {}) {
  const errors = {}
  if (!values.name.trim()) errors.name = 'Enter a name.'
  if (!fromSage && !values.supplierId) errors.supplierId = 'Choose who you buy it from.'
  for (const field of ['colors', 'sizes']) {
    if (splitValues(values[field]).some(label => label.length > MAX_LABEL)) errors[field] = 'Put a comma between each one.'
  }
  let previous = 0
  values.prices.forEach((row, index) => {
    const from = Number(row.from)
    if (!(from >= 1)) errors[`from-${index}`] = 'Enter a number.'
    else if (from <= previous) errors[`from-${index}`] = `Must be more than ${previous}.`
    previous = Math.max(previous, from || 0)
    if (!row.cost || priceTableValues({ ...row, value: '' }).error) errors[`cost-${index}`] = 'Enter an amount, e.g. 4.50.'
    if (!row.value || priceTableValues({ ...row, cost: '' }).error) errors[`value-${index}`] = 'Enter an amount, e.g. 4.50.'
  })
  return errors
}

// "3.500000" → "3.50", and "1.255000" stays "1.255".
function tidyPrice(value) {
  if (!value) return ''
  const [whole, fraction = ''] = String(value).split('.')
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`
}

/**
 * A SAGE product as a filled-in form. Prices are only taken over when SAGE gives them
 * for one piece; `pricesMissing` says that the user has to type them.
 */
export function productFromSage(candidate) {
  const choices = pattern => candidate.specifications?.configuration?.dimensions?.find(item => pattern.test(item.label))?.values.map(value => value.label).join(', ') || ''
  const commercial = candidate.commercial
  const tiers = (commercial?.tiers || []).filter(tier => tier.quantity > 0)
  const perPiece = commercial?.currency === 'USD' && tiers.length > 0 && tiers.every(tier => tier.piecesPerUnit === 1)
  return {
    values: {
      name: candidate.profile.name,
      supplierId: '',
      itemCode: candidate.profile.supplierItemCode || '',
      colors: choices(/^colou?rs?$/i) || splitValues(candidate.sourceColors || '').join(', '),
      sizes: choices(/^sizes?$/i),
      prices: perPiece
        ? tiers.map(tier => ({ ...emptyPrice(String(tier.quantity)), cost: tidyPrice(tier.netCost), value: tidyPrice(tier.catalogPrice) }))
        : [emptyPrice(tiers[0] ? String(tiers[0].quantity) : '1')],
    },
    pricesMissing: !perPiece,
  }
}
