// Saves the Products screen to the server, one small function per thing that is saved:
// quantities → product prices → logo prices → the subtotal the quote is made from.
// Every function returns the fresh server data and throws a QuoteProblem when the
// user has to do something first.

import { mutate, readData } from '../../../services/workspace'
import {
  decorationLocationsPath, decorationPricingPaths, editLineRequest, goodsPricingPaths, linesRouteMissing, loadAllLines, loadDecorationOptions,
  projectLinesPath, quoteDraftPaths, reviewDecorationPricing, reviewGoodsPricing, reviewQuoteDraft, saveDecorationPricingRequest,
  saveGoodsPricingRequest, saveLinesRequest, saveQuoteDraftRequest, savesLinesTogether, updateLineFromCatalog,
} from '../../../api/projects'
import { blockerMessage } from '../quote/money'
import { draftUsesCurrentPrices, noLogosChoice } from '../quote/quoteHelpers'
import { buildLogosRequest, chargeChoices } from './logoHelpers'
import { buildLineEdit } from './productHelpers'

// Something only the user can fix. `lineId` says on which product to show it.
export class QuoteProblem extends Error {
  constructor(message, lineId = null) {
    super(message)
    this.name = 'QuoteProblem'
    this.lineId = lineId
  }
}

// Friendlier words for "someone else saved at the same time".
const changedElsewhere = new Set([
  'PROJECT_CHANGED', 'LINE_SET_CHANGED', 'LINE_CHANGED', 'PROJECT_GOODS_CHANGED', 'PROJECT_GOODS_PRICING_CHANGED', 'PROJECT_GOODS_REVIEW_CHANGED',
  'PROJECT_DECORATION_PRICING_CHANGED', 'PROJECT_DECORATION_REVIEW_CHANGED', 'DECORATION_SOURCE_CHANGED',
  'QUOTE_DRAFT_CHANGED', 'QUOTE_DRAFT_SOURCE_CHANGED', 'QUOTE_DRAFT_REVIEW_CHANGED',
])

export function friendlyError(error) {
  if (error instanceof QuoteProblem) return error
  if (changedElsewhere.has(error?.code)) {
    return new QuoteProblem('This project was changed somewhere else. We loaded the latest version. Check it and try again.')
  }
  return error
}

// The saved logo prices come from a price list that was changed since.
export const logoPricesOutdated = error => ['DECORATION_SOURCE_CHANGED', 'DECORATION_VERSION_UNAVAILABLE'].includes(error?.code)

/**
 * Save what the user typed. When a product changed in the catalog since it was added,
 * it is brought up to date first and the save is tried again.
 * `updated` collects the names of those products, to tell the user.
 */
export async function saveQuantities({ base, reference, lines, edits, productFor, reloadProduct, updated }) {
  const path = projectLinesPath(base, reference)
  if (await saveTogether({ base, reference, lines, edits, productFor })) return loadAllLines(path)
  let setRevision = lines.setRevision
  let changed = false
  for (const line of lines.items) {
    const edit = edits[line._id]
    let request = buildLineEdit({ line, setRevision, edit, product: productFor(line.productId) })
    if (typeof request === 'string') throw new QuoteProblem(request, line._id)
    if (!request) continue
    let receipt
    try {
      receipt = await mutate(...editLineRequest(base, reference, line._id, request))
    } catch (error) {
      if (error.code !== 'LINE_SOURCE_CHANGED') throw error
      const product = await reloadProduct(line.productId)
      const refreshed = await bringUpToDate({ base, reference, line, setRevision, product })
      updated?.add(line.catalog.productName)
      setRevision = refreshed.setRevision
      const fresh = (await loadAllLines(path)).items.find(item => item._id === line._id)
      request = buildLineEdit({ line: fresh, setRevision, edit, product })
      if (typeof request === 'string') throw new QuoteProblem(request, line._id)
      receipt = request ? await mutate(...editLineRequest(base, reference, line._id, request)) : refreshed
    }
    setRevision = receipt.setRevision
    changed = true
  }
  return changed ? loadAllLines(path) : lines
}

// Several changed products go in one request. Says whether that saved them; anything it
// can't settle by itself (an older server, a product that changed in the catalog) is left
// to the one-by-one saves, which bring products up to date and name the one with a problem.
async function saveTogether({ base, reference, lines, edits, productFor }) {
  if (!savesLinesTogether(base)) return false
  const rows = []
  for (const line of lines.items) {
    const request = buildLineEdit({ line, setRevision: lines.setRevision, edit: edits[line._id], product: productFor(line.productId) })
    if (typeof request === 'string') return false
    if (!request) continue
    const { expectedSetRevision, ...fields } = request
    void expectedSetRevision
    rows.push({ action: 'edit', lineId: line._id, ...fields })
  }
  if (rows.length < 2) return false
  try {
    await mutate(...saveLinesRequest(base, reference, lines.setRevision, rows))
    return true
  } catch (error) {
    if (linesRouteMissing(base, error) || error.code === 'PROJECT_LINES_NOT_SAVED') return false
    throw error
  }
}

async function bringUpToDate({ base, reference, line, setRevision, product }) {
  try {
    return await updateLineFromCatalog(base, reference, line, setRevision, product)
  } catch (error) {
    if (error.code === 'LINE_NO_CHANGE') return { setRevision }
    if (!['LINE_SOURCE_CHANGED', 'LINE_SOURCE_UNAVAILABLE', 'PRODUCT_ARCHIVED', 'VARIANT_NOT_SELECTABLE', 'SUPPLIER_NOT_SELECTABLE'].includes(error.code)) throw error
    throw new QuoteProblem(`${line.catalog.productName} changed in your product list and a size or color here is no longer sold. Clear that quantity, or remove the product and add it again.`, line._id)
  }
}

// Any edit to a product in the catalog makes the copy in the project out of date.
function isOutdated(line, product) {
  const saved = line.catalog
  return Boolean(product && saved.productRevision != null
    && (product.revision !== saved.productRevision || (product.supplier?.revision ?? saved.supplierRevision) !== saved.supplierRevision))
}

// Bring every product that changed in the catalog up to date before working out prices.
export async function updateOutdatedLines({ base, reference, lines, productFor, updated }) {
  let setRevision = lines.setRevision
  let changed = false
  for (const line of lines.items) {
    const product = productFor(line.productId)
    if (!line.selections.length || !isOutdated(line, product)) continue
    const receipt = await bringUpToDate({ base, reference, line, setRevision, product })
    setRevision = receipt.setRevision
    updated?.add(line.catalog.productName)
    changed = true
  }
  return changed ? loadAllLines(projectLinesPath(base, reference)) : lines
}

/**
 * Save the price of every product. Returns { lines, goods }: the lines change too
 * when a product had to be brought up to date with the catalog.
 */
export async function savePrices({ base, reference, project, lines, goods, choiceFor, reloadProduct, updated }) {
  let current = lines
  for (let attempt = 0; ; attempt += 1) {
    const body = {
      expectedProjectRevision: project.revision,
      expectedPricingRevision: goods.pricingRevision,
      expectedSetRevision: current.setRevision,
      asOf: new Date().toISOString(),
      lines: current.items.map(line => {
        const choice = choiceFor(line)
        if (!choice) throw new QuoteProblem(`${line.catalog.productName} has no price yet. Add a price to the product first.`, line._id)
        return { lineId: line._id, expectedLineRevision: line.revision, pricing: choice.pricing }
      }),
    }
    const review = await reviewGoodsPricing(base, reference, body)
    if (review.reviewDigest) {
      await mutate(...saveGoodsPricingRequest(base, reference, body, review.reviewDigest))
      return { lines: current, goods: await readData(goodsPricingPaths(base, reference).current) }
    }

    const blocked = review.items.filter(item => item.blockers?.length)
    const outdated = blocked.filter(item => item.blockers.includes('LINE_SOURCE_CHANGED'))
    if (attempt || !outdated.length) {
      const first = blocked[0]
      const line = current.items.find(item => item._id === first?.lineId)
      throw new QuoteProblem(line
        ? `${line.catalog.productName}: ${blockerMessage(first.blockers[0])}`
        : 'A product can’t be priced yet. Check the quantities and prices.', line?._id)
    }
    let setRevision = current.setRevision
    for (const item of outdated) {
      const line = current.items.find(row => row._id === item.lineId)
      const product = await reloadProduct(line.productId)
      const receipt = await bringUpToDate({ base, reference, line, setRevision, product })
      updated?.add(line.catalog.productName)
      setRevision = receipt.setRevision
    }
    current = await loadAllLines(projectLinesPath(base, reference))
  }
}

// What logos can be priced with right now: methods (with their price lists) and positions.
export async function loadLogoChoices(base, reference) {
  const [options, locations] = await Promise.all([
    loadDecorationOptions(base, reference),
    readData(decorationLocationsPath(base)),
  ])
  return { options, locations: locations.items || [] }
}

// Work out what the logos cost without saving. Returns { body, result }.
export async function reviewLogos({ base, reference, project, lines, decoration, logos, choices }) {
  const request = buildLogosRequest({ logos, lines, options: choices.options, locations: choices.locations, project, decoration })
  if (request.message) throw new QuoteProblem(request.message, request.lineId)
  return { body: request.body, result: await reviewDecorationPricing(base, reference, request.body) }
}

// The first reason a logo can't be priced, in plain words.
export function logoProblem(review, lines) {
  const component = (review.result.components || []).find(item => item.blockers?.length)
  const placement = (review.result.placements || []).find(item => item.blockers?.length)
  const placementId = component?.placementIds?.[0] || placement?.placementId
  const lineId = review.body.placements.find(item => item.placementId === placementId)?.lineId
  const name = lines.items.find(line => line._id === lineId)?.catalog.productName
  const reason = blockerMessage(component?.blockers[0] || placement?.blockers[0])
  return new QuoteProblem(name ? `Logo on ${name}: ${reason}` : reason, lineId)
}

export async function saveReviewedLogos({ base, reference, lines, review }) {
  if (!review.result.reviewDigest) throw logoProblem(review, lines)
  await mutate(...saveDecorationPricingRequest(base, reference, review.body, review.result.reviewDigest))
  return readData(decorationPricingPaths(base, reference).current)
}

export async function saveLogos(input) {
  const choices = input.choices || await loadLogoChoices(input.base, input.reference)
  const review = await reviewLogos({ ...input, choices })
  return saveReviewedLogos({ ...input, review })
}

/**
 * Save the subtotal the quote is made from: current product prices, current logo
 * prices, and how each logo charge is shown. Does nothing when it is already current.
 */
export async function saveSubtotal({ base, reference, project, lines, goods, decoration, draft, blank = false }) {
  if (draftUsesCurrentPrices(draft, goods, decoration)) return draft
  const body = {
    expectedProjectRevision: project.revision,
    expectedSetRevision: lines.setRevision,
    goods: { revisionId: goods.latestRevisionId, expectedPricingRevision: goods.pricingRevision },
    // Blank products: say "no logos" out loud, with no logo charges.
    decoration: blank ? noLogosChoice(decoration) : { revisionId: decoration.latestRevisionId, expectedDecorationRevision: decoration.decorationRevision },
    treatments: blank ? [] : chargeChoices(decoration.revision.components, draft.revision?.treatments),
    expectedDraftRevision: draft.draftRevision,
  }
  const review = await reviewQuoteDraft(base, reference, body)
  await mutate(...saveQuoteDraftRequest(base, reference, body, review.reviewDigest))
  return readData(quoteDraftPaths(base, reference).current)
}
