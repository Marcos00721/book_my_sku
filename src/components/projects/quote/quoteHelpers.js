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
// A quote for blank products (no logos) counts while there are still no logos.
export function draftUsesCurrentPrices(draft, goods, decoration) {
  const revision = draft?.revision
  const evidence = revision?.decorationEvidence
  const decorationMatches = evidence?.kind === 'none'
    ? !decoration?.latestRevisionId
    : Boolean(evidence?._id) && evidence._id === decoration?.latestRevisionId
  return Boolean(revision && revision.goodsEvidence?._id === goods.latestRevisionId && decorationMatches)
}

// ---------- Blank products (no logos) ----------
// The server needs this said out loud: `decoration: { kind: 'none' }` with no charges.

export const isBlankDraft = draft => draft?.revision?.decorationEvidence?.kind === 'none'

// Logos saved earlier: name the version the user saw before choosing none.
export function noLogosChoice(decoration) {
  return decoration?.latestRevisionId
    ? { kind: 'none', expectedDecorationRevision: decoration.decorationRevision }
    : { kind: 'none' }
}

// The decoration part of a quote draft request: the saved logos, or none for blank products.
export function draftDecoration(draft, decoration) {
  if (!decoration?.latestRevisionId && isBlankDraft(draft)) return noLogosChoice(decoration)
  return { revisionId: decoration.latestRevisionId, expectedDecorationRevision: decoration.decorationRevision }
}
