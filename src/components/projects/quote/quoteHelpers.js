// Small shared helpers for the Quote steps (plain functions, no React).

// "Screen print · Front print · Print partner"
export function optionLabel(option) {
  return [option.name, option.method?.label, option.decorator?.name].filter(Boolean).join(' · ')
}

// Name of a decoration charge: run (colors/stitches), extra or setup.
export function chargeName(component) {
  if (component.type === 'run') {
    const unit = component.parameterUnit === 'stitch' ? 'stitches' : component.parameter === 1 ? 'color' : 'colors'
    return `Decoration run · ${Number(component.parameter).toLocaleString()} ${unit}`
  }
  if (component.type === 'extra') return 'Extra charge'
  if (component.type === 'setup') return 'Setup'
  return 'Not priced'
}

// The saved quote draft only counts if it was built from the prices saved right now.
export function draftUsesCurrentPrices(draft, goods, decoration) {
  const revision = draft?.revision
  return Boolean(revision
    && revision.goodsEvidence?._id === goods.latestRevisionId
    && revision.decorationEvidence?._id === decoration.latestRevisionId)
}
