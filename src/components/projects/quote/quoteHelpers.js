// Small shared helpers for the Quote steps (plain functions, no React).

// Plain name of a logo charge: printing (colors), embroidery (stitches), extra or setup.
export function chargeName(component) {
  if (component.type === 'run') {
    const count = Number(component.parameter).toLocaleString()
    if (component.parameterUnit === 'stitch') return `Embroidery · ${count} stitches`
    return `Printing · ${count} ${component.parameter === 1 ? 'color' : 'colors'}`
  }
  if (component.type === 'extra') return 'Extra charge'
  if (component.type === 'setup') return 'Setup fee'
  return 'Not priced'
}

// The saved quote draft only counts if it was built from the prices saved right now.
export function draftUsesCurrentPrices(draft, goods, decoration) {
  const revision = draft?.revision
  return Boolean(revision
    && revision.goodsEvidence?._id === goods.latestRevisionId
    && revision.decorationEvidence?._id === decoration.latestRevisionId)
}
