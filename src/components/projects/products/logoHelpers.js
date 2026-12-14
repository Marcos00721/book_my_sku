// Logos on products: printing or embroidery at one position ("placements" in the API).
// Plain functions (no React).

import { chargeName as ruleName } from '../../../utils/decorationRules.js'
import { sumMoney } from '../quote/money.js'

const SEPARATE = 'charge_separately'
const INCLUDED = 'included_in_goods'

// Sizes and colors of a line that have a quantity.
export function orderedSelectionIds(line) {
  return (line?.selections || []).filter(selection => selection.demandEach > 0).map(selection => selection.id)
}

// A saved logo holds old server versions; keep only what the user chose.
export function logoChoice(placement) {
  return {
    placementId: placement.placementId,
    designKey: placement.designKey,
    designRevision: placement.designRevision,
    lineId: placement.lineId,
    selectionIds: placement.selectionIds,
    matrixId: placement.matrixId,
    locationId: placement.locationId,
    runRuleId: placement.runRuleId,
    parameter: placement.parameter,
    extraRuleId: placement.extraRuleId,
    setupRuleId: placement.setup?.ruleId,
    occurrenceId: placement.setup?.occurrenceId,
  }
}

/**
 * The saved logos, adjusted to the current products: logos of removed products are
 * dropped, and a logo that was on every size follows sizes added later.
 * `before` are the lines as they were before the latest change.
 */
export function currentLogos(decoration, lines, before = lines) {
  return (decoration?.revision?.placements || []).map(logoChoice).flatMap(logo => {
    const line = lines.find(item => item._id === logo.lineId)
    if (!line) return []
    const ordered = orderedSelectionIds(line)
    const previous = orderedSelectionIds(before.find(item => item._id === logo.lineId))
    const onEverything = previous.length > 0 && previous.every(id => logo.selectionIds.includes(id))
    const selectionIds = onEverything ? ordered : ordered.filter(id => logo.selectionIds.includes(id))
    return [{ ...logo, selectionIds }]
  })
}

/**
 * The request that prices these logos, with current server versions added.
 * Returns { lineId, message } instead when a logo needs the user's attention.
 */
export function buildLogosRequest({ logos, lines, options, locations, project, decoration }) {
  const placements = []
  for (const logo of logos) {
    const line = lines.items.find(item => item._id === logo.lineId)
    const option = options.find(item => item.matrixId === logo.matrixId)
    const location = locations.find(item => item.id === logo.locationId)
    const name = line?.catalog.productName
    if (!logo.selectionIds.length) return { lineId: logo.lineId, message: `The sizes or colors with this logo have no quantity now. Change or remove the logo on ${name}.` }
    if (!option) return { lineId: logo.lineId, message: `The price list for the logo on ${name} is no longer available. Change the logo and choose another method.` }
    if (!location) return { lineId: logo.lineId, message: `The position of the logo on ${name} is no longer available. Change the logo and choose another place.` }
    const placement = {
      placementId: logo.placementId,
      lineId: line._id,
      expectedLineRevision: line.revision,
      expectedSourceDigest: line.catalog.sourceDigest,
      selectionIds: logo.selectionIds,
      matrixId: option.matrixId,
      expectedMatrixRevision: option.expectedMatrixRevision,
      versionId: option.versionId,
      expectedVersionRevision: option.expectedVersionRevision,
      expectedDecoratorRevision: option.decorator.revision,
      expectedMethodRevision: option.method.revision,
      locationId: location.id,
      expectedLocationRevision: location.revision,
      designKey: logo.designKey,
      designRevision: logo.designRevision || 1,
      runRuleId: logo.runRuleId,
      parameter: logo.parameter,
    }
    if (logo.extraRuleId) placement.extraRuleId = logo.extraRuleId
    if (logo.setupRuleId) placement.setup = { ruleId: logo.setupRuleId, occurrenceId: logo.occurrenceId }
    placements.push(placement)
  }
  return {
    body: {
      expectedProjectRevision: project.revision,
      expectedSetRevision: lines.setRevision,
      expectedDecorationRevision: decoration.decorationRevision,
      coverage: 'selected_rules',
      placements,
    },
  }
}

// ---------- How a logo is applied ----------

// The charges of a method that a project can use, e.g. its setup fees.
export function rulesOf(option, types) {
  return (option?.rules || []).filter(rule => rule.supported && types.includes(rule.type))
}

// What the logo itself costs: by colors, or by stitches.
export const printRules = option => rulesOf(option, ['color', 'stitch'])

const onlyOne = list => list.length === 1 ? list[0] : null

/** The method to start with: the only one there is, or the only one with a price. */
export function startingMethod(options) {
  return onlyOne(options.filter(option => printRules(option).length)) || onlyOne(options)
}

/** With one way to price a method it is chosen already, and so is its setup fee. */
export function startingRules(option) {
  return {
    runRuleId: onlyOne(printRules(option))?.id || '',
    setupRuleId: onlyOne(rulesOf(option, ['setup']))?.id || '',
    extraRuleId: '',
  }
}

/** After the prices of a method changed: what was chosen stays, and new charges are filled in. */
export function keepRules(chosen, before, after) {
  const start = startingRules(after)
  // When there was nothing to choose before, an empty choice wasn't a "no" from the user.
  const keep = (id, types, first) => rulesOf(after, types).some(rule => rule.id === id) ? id
    : rulesOf(before, types).length ? '' : first
  return {
    runRuleId: keep(chosen.runRuleId, ['color', 'stitch'], start.runRuleId) || start.runRuleId,
    setupRuleId: keep(chosen.setupRuleId, ['setup'], start.setupRuleId),
    extraRuleId: keep(chosen.extraRuleId, ['extra'], ''),
  }
}

/**
 * What keeps the prices of a method from being used in a project, or null.
 *   blocking  the logo can't be priced at all; otherwise only some charges are left out
 *   text      what is wrong
 *   fix       what to do about it, shown in the price list
 */
export function methodProblem(option) {
  if (!option) return null
  const unusable = types => option.rules.filter(rule => !rule.supported && types.includes(rule.type))
  if (!printRules(option).length) {
    return unusable(['color', 'stitch']).length
      ? { blocking: true, text: `The price of “${option.name}” can’t be used in projects yet.`, fix: 'We changed “Which pieces are charged” to “Good pieces only”, so projects can use it. Check the prices, then save.' }
      : { blocking: true, text: `“${option.name}” has no price by colors or stitches yet.`, fix: 'Add a price by number of colors or by stitch count, then save.' }
  }
  const left = unusable(['setup', 'extra'])
  if (!left.length) return null
  return {
    blocking: false,
    text: `Not included: ${left.map(rule => ruleName(rule.id)).join(', ')}. Projects can’t use ${left.length === 1 ? 'this charge' : 'these charges'} yet.`,
    fix: unusable(['setup']).length ? 'For the setup charge, choose “Once per location” so projects can use it. Then save.' : 'Check the prices, then save.',
  }
}

// Only the price list can solve these.
const priceGaps = ['DECORATION_CELL_MISSING', 'DECORATION_CELL_UNAVAILABLE', 'DECORATION_SALE_UNKNOWN']

export function needsPrice(charges) {
  return charges.some(charge => charge.blockers?.some(blocker => priceGaps.includes(blocker?.code || blocker)))
}

// The charges (print, setup, extras) that belong to one logo.
export function logoCharges(components, placementId) {
  return (components || []).filter(component => component.placementIds?.includes(placementId))
}

/**
 * What one logo costs. Null when a charge is shared with another logo or not priced,
 * because then there is no single amount for this logo.
 */
export function logoAmount(components, placementId) {
  const charges = logoCharges(components, placementId)
  if (!charges.length || charges.some(charge => charge.placementIds.length > 1)) return null
  return sumMoney(charges.map(charge => charge.sale ?? null))
}

// ---------- How logos are charged ----------

/**
 * How each logo charge appears on the quote. A choice made earlier is kept; new charges
 * follow the rest, and without any earlier choice they get their own line on the quote.
 */
export function chargeChoices(components, savedTreatments = []) {
  const saved = new Map(savedTreatments.map(item => [item.componentId, item.treatment]))
  const usual = savedTreatments.length > 0 && savedTreatments.every(item => item.treatment === INCLUDED) ? INCLUDED : SEPARATE
  return (components || []).map(component => ({ componentId: component.id, treatment: saved.get(component.id) || usual }))
}

// 'separate' | 'included' | 'mixed'
export function chargeMode(choices) {
  const kinds = new Set(choices.map(choice => choice.treatment))
  if (kinds.size > 1) return 'mixed'
  return kinds.has(INCLUDED) ? 'included' : 'separate'
}

// What the logos add to the quote: only the charges that are shown separately.
export function logosOnQuote(components, choices) {
  const separate = new Set(choices.filter(choice => choice.treatment === SEPARATE).map(choice => choice.componentId))
  return sumMoney((components || []).filter(component => separate.has(component.id)).map(component => component.sale ?? null))
}

export function countLabel(parameter, type) {
  const count = Number(parameter)
  if (type === 'stitch') return `${count.toLocaleString()} stitches`
  return `${count.toLocaleString()} ${count === 1 ? 'color' : 'colors'}`
}
