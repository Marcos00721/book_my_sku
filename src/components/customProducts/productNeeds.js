// What still stops a product from being used, in plain words (no React here).

// Keyed by the server's codes. `tab` opens that tab; without it the button opens the edit window.
const needs = {
  IDENTIFICATION_REQUIRED: { label: 'Identification', help: 'Add the item code your supplier uses.', button: 'Add item code' },
  CONFIGURATION_REQUIRED: {
    label: 'Configuration', help: 'Add the colors and sizes, or save without any if there is only one version.', button: 'Set up variants', tab: 'configuration',
  },
  SELECTABLE_VARIANT_REQUIRED: { label: 'Selectable variant', help: 'Save at least one version clients can order.', button: 'Open variants', tab: 'configuration' },
  SUPPLIER_NOT_SELECTABLE: { label: 'Supplier', help: 'The supplier must be active and supply products.', button: 'Change supplier' },
  CATEGORY_NOT_SELECTABLE: { label: 'Category', help: 'The category must be active.', button: 'Change category' },
}

// Saving a draft with nothing missing makes it active (a server rule), for everyone who can edit.
const TURNS_ACTIVE = 'The product turns active by itself once these are saved.'

function describe(code) {
  const text = String(code).replaceAll('_', ' ').toLowerCase()
  return { code, ...(needs[code] || { label: text.charAt(0).toUpperCase() + text.slice(1), help: '' }) }
}

/**
 * `{ title, items, note?, tone? }`, or null when there is nothing to say. Only one list ever applies:
 * a draft can be activated, an active product picked, an archived one restored.
 * `canActivate` is false for users who can't press Activate, so a finished draft that wasn't saved
 * since it became ready still tells them what's next.
 */
export function productNeeds(product, { canActivate = true } = {}) {
  const { activationBlockers = [], restoreBlockers = [] } = product.readiness || {}
  if (product.status === 'archived') {
    if (!restoreBlockers.length) return null
    // An archived product can't be edited, so there is nothing to click here.
    return { title: 'Restoring this product needs', items: restoreBlockers.map(({ code }) => ({ ...describe(code), button: null })) }
  }
  const items = activationBlockers.map(describe)
  if (product.status === 'active') {
    return product.catalogSelectable === false ? { title: 'This product can’t be picked right now. It needs', items } : null
  }
  if (!items.length) {
    return canActivate ? null : {
      title: 'Ready to activate', items: [], tone: 'ready', note: 'Ask the workspace owner to activate it so it can be added to quotes.',
    }
  }
  // Saving the variants does both, so one button is enough.
  if (activationBlockers.includes('CONFIGURATION_REQUIRED')) {
    for (const item of items) {
      if (item.code === 'SELECTABLE_VARIANT_REQUIRED') Object.assign(item, { help: 'Made for you when you save the variants.', button: null })
    }
  }
  return { title: 'Catalog activation needs', items, note: TURNS_ACTIVE }
}
