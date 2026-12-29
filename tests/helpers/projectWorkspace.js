import { mockSignedIn } from './auth'

// A small in-memory version of the project API: lines, prices, logos, totals and quotes
// behave like the real server (revisions move on, saved prices go out of date), so tests
// can walk through the screens the way a person does.

export const orgId = '507f1f77bcf86cd799439011'
export const clientId = '507f1f77bcf86cd799439031'
export const reference = 'PRJ-7K9M2X4A'
export const base = `/api/v1/organizations/${orgId}`
export const projectUrl = `${base}/projects/${reference}`
export const allGrants = ['projects.view', 'projects.add', 'projects.edit', 'clients.view', 'contacts.view', 'products.view', 'master_data.view', 'invoices.view']
export const locationIds = { front: '507f1f77bcf86cd7994390c1', back: '507f1f77bcf86cd7994390c2' }
export const addressId = '507f1f77bcf86cd7994390d1'
const contactId = '507f1f77bcf86cd7994390e1'
export const supplierId = '507f1f77bcf86cd7994390f1'
const digest = letter => letter.repeat(64)
let counter = 0
const newId = () => `60a${(counter += 1).toString(16).padStart(21, '0')}`
const key = label => label.toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** A catalog product with its variants and one price table: [[from, price], …]. */
export function makeProduct(index, name, { colors = [], sizes = [], breaks = [[1, '10.00']], revision = 7, priced = true, status = 'active' } = {}) {
  const id = `507f1f77bcf86cd79943${index.toString(16).padStart(4, '0')}`
  const dimensions = [
    colors.length && { id: 'color', label: 'Color', values: colors.map(label => ({ id: key(label), label })) },
    sizes.length && { id: 'size', label: 'Size', values: sizes.map(label => ({ id: key(label), label })) },
  ].filter(Boolean)
  const combos = dimensions.reduce((list, dimension) => list.flatMap(row => dimension.values.map(value => [...row, {
    dimensionId: dimension.id, dimensionLabel: dimension.label, valueId: value.id, valueLabel: value.label,
  }])), [[]])
  return {
    id, name, productCode: `PRD-${String(index).padStart(4, '0')}`, status, revision, supplier: { id: newId(), name: 'Shirt Co', revision: 2 },
    configuration: { mode: dimensions.length ? 'variants' : 'single', dimensions, customIdentification: null },
    variants: combos.map((selections, position) => ({ id: `${id.slice(0, 20)}${(0xa000 + index * 256 + position).toString(16)}`, partCode: null, selections, status: 'selectable' })),
    priceVersion: newId(), breaks, priced,
  }
}

export const tee = () => makeProduct(1, 'Crew tee', { colors: ['Red', 'Navy'], sizes: ['S', 'M', 'L'], breaks: [[1, '5.00'], [100, '4.25']] })
export const mug = () => makeProduct(2, 'Coffee mug', { breaks: [[24, '3.10'], [144, '2.675']] })
export const cap = () => makeProduct(3, 'Baseball cap', { colors: ['Black', 'White'], breaks: [[1, '7.50']] })

export const screenPrint = {
  matrixId: '507f1f77bcf86cd7994390b1', name: 'Screen print', expectedMatrixRevision: 4, versionId: '507f1f77bcf86cd7994390b2', expectedVersionRevision: 2,
  decorator: { id: '507f1f77bcf86cd7994390b3', name: 'Print partner', revision: 1 }, method: { id: '507f1f77bcf86cd7994390b4', label: 'Printing', revision: 6 },
  rules: [
    { id: 'print', type: 'color', chargeUnit: 'decorated_item', quantityBasis: 'good', supported: true },
    { id: 'setup', type: 'setup', chargeUnit: 'setup_occurrence', occurrence: 'per_location', supported: true },
  ],
}

// A logo price list as its editor sees it. `options` in a project are made from the published ones.
export const matrixId = '507f1f77bcf86cd7994390b9'
export const stitchMatrix = (rules, overrides = {}) => ({
  id: matrixId, revision: 3, status: 'active', publishedVersion: '507f1f77bcf86cd7994390ba',
  content: { name: 'Stitch', currency: 'USD', supplierId, methodId: screenPrint.method.id, rules }, ...overrides,
})
export const colorRule = (quantityBasis, sale = '1.00') => ({
  id: 'print_price', type: 'color', quantityBasis, chargeUnit: 'decorated_item',
  cells: [{ id: 'cell_1', quantity: { min: 1, maxExclusive: null }, parameter: { min: 1, maxExclusive: null }, available: true, cost: '0.40', sale }],
})
export const optionOf = matrix => ({
  ...screenPrint, matrixId: matrix.id, name: matrix.content.name, expectedMatrixRevision: matrix.revision, versionId: matrix.publishedVersion,
  rules: matrix.content.rules.map(({ id, type, chargeUnit, quantityBasis, occurrence }) => type === 'setup'
    ? { id, type, chargeUnit, occurrence, supported: occurrence === 'per_location' } : { id, type, chargeUnit, quantityBasis, supported: quantityBasis === 'good' }),
})

export const lineFor = (product, quantities, overrides = {}) => ({
  _id: newId(), revision: 1, productId: product.id, state: 'active',
  catalog: {
    productId: product.id, productName: product.name, supplierName: product.supplier.name,
    productRevision: product.revision, supplierRevision: product.supplier.revision, sourceDigest: digest('a'),
  },
  selections: Object.entries(quantities).map(([name, demandEach]) => {
    const variant = product.variants.find(item => variantLabel(item) === name)
    return { id: newId(), variantId: variant.id, demandEach, display: { partCode: null, tuple: variant.selections, units: { baseUnit: 'item' } } }
  }),
  ...overrides,
})
const variantLabel = variant => variant.selections.map(entry => entry.valueLabel).join(' / ') || 'Standard option'

const withCatalog = (product, { configuration, specifications }) => ({
  configuration,
  variants: specifications.map((row, index) => ({
    id: `${product.id.slice(0, 20)}${(0xb000 + Number(`0x${product.id.slice(-2)}`) * 64 + index).toString(16)}`, partCode: null, status: 'selectable',
    selections: row.selections.map(({ dimensionId, valueId }) => {
      const dimension = configuration.dimensions.find(item => item.id === dimensionId)
      return { dimensionId, dimensionLabel: dimension.label, valueId, valueLabel: dimension.values.find(item => item.id === valueId).label }
    }),
  })),
})
// New products start as a draft without a price.
const createProduct = (index, name, catalog) => {
  const product = makeProduct(index, name, { status: 'draft', priced: false, revision: 0, breaks: [] })
  return catalog ? { ...product, ...withCatalog(product, catalog) } : product
}
export const sageHoodie = {
  provider: 'sage', providerProductId: '901', providerSupplierId: '55',
  profile: { name: 'SAGE hoodie', supplierItemCode: 'HD-1', description: null }, sourceColors: 'Black; Grey', sourceCategory: 'Apparel',
  pictures: [{ index: 0, caption: 'Front' }], warnings: ['CONFIGURATION_UNRESOLVED'],
  commercial: { currency: 'USD', options: [], tiers: [
    { sourceIndex: 0, quantity: 12, piecesPerUnit: 1, catalogPrice: '30.000000', returnedPrice: '30.000000', netCost: '18.000000' },
    { sourceIndex: 1, quantity: 48, piecesPerUnit: 1, catalogPrice: '27.500000', returnedPrice: '27.500000', netCost: '16.500000' },
  ] },
}

// Same rounding as the server: rates have up to 6 decimals, amounts are whole cents.
const cents = (rate, quantity) => {
  const [whole, fraction = ''] = rate.split('.')
  return (BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'))) * BigInt(quantity) / 10_000n
    + ((BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'))) * BigInt(quantity) % 10_000n >= 5_000n ? 1n : 0n)
}
const money = value => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`
const toCents = text => BigInt(text.replace('.', ''))
const sum = list => list.reduce((total, value) => total + value, 0n)

export async function mockProject(page, {
  products = [tee(), mug(), cap()], lines = [], grants = allGrants, owner = true, options = [screenPrint], orders = [], project = {}, mail = false, photos = false, matrices = [], client = {}, extra, bulkLines = false,
} = {}) {
  const requests = []
  const state = {
    project: { _id: '507f1f77bcf86cd799439021', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z', ...project },
    products, lines, setRevision: lines.length ? 4 : 0, orders, matrices, options: [...options, ...matrices.map(optionOf)],
    locations: [{ id: locationIds.front, label: 'Front', revision: 0, status: 'active' }, { id: locationIds.back, label: 'Back', revision: 0, status: 'active' }],
    goods: { pricingRevision: 0, latestRevisionId: null, revision: null },
    decoration: { decorationRevision: 0, latestRevisionId: null, revision: null },
    draft: { draftRevision: 0, latestRevisionId: null, revision: null },
    quote: null, issued: null, fail: {},
    // The versions of your company details, as GET /quote sends them.
    issuer: { availability: 'available', expectedIssuerApplicationRevision: 3, expectedCompanySetupRevision: 5 },
  }
  const productOf = id => state.products.find(item => item.id === id)
  const present = line => ({
    ...line,
    quantityEach: line.selections.reduce((total, row) => total + (row.demandEach || 0), 0),
    blockers: line.selections.length ? [] : ['NO_SELECTIONS'],
  })
  const compared = head => ({
    ...head,
    draftComparison: !head.revision ? 'not_checked' : head.revision.at === state.setRevision && head.revision.project === state.project.revision ? 'same' : 'changed',
  })
  const mark = () => ({ at: state.setRevision, project: state.project.revision })

  function priceLine(line, expected) {
    const product = productOf(line.productId)
    const item = {
      lineId: line._id, lineRevision: line.revision, productId: line.productId, catalog: line.catalog, selections: line.selections,
      pricingVersionId: expected.pricing.versionId, blockers: [], estimate: null,
    }
    if (!line.selections.length) item.blockers.push('NO_SELECTIONS')
    else if (product.revision !== line.catalog.productRevision) item.blockers.push('LINE_SOURCE_CHANGED')
    else {
      const components = line.selections.map(row => {
        const rate = product.breaks.filter(([from]) => row.demandEach >= from).at(-1)?.[1] ?? null
        return { lineId: row.id, variantId: row.variantId, saleRate: rate, sale: rate && money(cents(rate, row.demandEach)) }
      })
      const complete = components.every(component => component.sale)
      item.estimate = { goodsSale: complete ? money(sum(components.map(component => toCents(component.sale)))) : null, components }
      if (!complete) item.blockers.push('SALE_UNKNOWN')
    }
    return item
  }

  // $1.00 a piece per color, plus $50.00 setup.
  function priceLogos(placements) {
    const components = placements.flatMap(placement => {
      const line = state.lines.find(item => item._id === placement.lineId)
      const run = placement.selectionIds.map(selectionId => {
        const quantity = line.selections.find(row => row.id === selectionId).demandEach
        return {
          id: `run-${placement.placementId}-${selectionId}`, type: 'run', parameter: placement.parameter, parameterUnit: 'color', quantity,
          saleRate: `${placement.parameter}.00`, sale: `${placement.parameter * quantity}.00`, placementIds: [placement.placementId], blockers: [],
        }
      })
      const setup = placement.setup ? [{
        id: `setup-${placement.setup.occurrenceId}`, type: 'setup', quantity: 1, saleRate: '50.00', sale: '50.00', placementIds: [placement.placementId], blockers: [],
      }] : []
      return [...run, ...setup]
    })
    return { components, decorationSale: money(sum(components.map(component => toCents(component.sale)))) }
  }

  const treated = treatments => {
    const chosen = Object.fromEntries(treatments.map(item => [item.componentId, item.treatment]))
    const charges = state.decoration.revision?.components || []
    const of = treatment => sum(charges.filter(charge => chosen[charge.id] === treatment).map(charge => toCents(charge.sale)))
    const goodsSale = sum(state.goods.revision.items.map(item => toCents(item.estimate.goodsSale)))
    return {
      goodsSale: money(goodsSale), separatelyChargedDecorationSale: money(of('charge_separately')), includedDecorationReferenceSale: money(of('included_in_goods')),
      selectedChargesSubtotal: charges.every(charge => chosen[charge.id]) ? money(goodsSale + of('charge_separately')) : null,
      coverage: { uncoveredActiveLineIds: [] },
      decoration: charges.map(charge => ({ ...charge, recordedSale: charge.sale, contributors: charge.placementIds.map(id => ({
        lineId: state.decoration.revision.placements.find(placement => placement.placementId === id).lineId,
      })) })),
    }
  }

  const quoteDocument = () => ({
    customer: { name: 'Acme Studio', billingAddress: { line1: '1 Main St', city: 'Austin', postalCode: '78701', country: 'US' } },
    goods: state.goods.revision.items.map((item, index) => ({ line: index + 1, description: item.catalog.productName, amount: item.estimate.goodsSale, selections: item.selections.map((row, position) => ({
      selection: position + 1, attributes: row.display.tuple.map(entry => ({ name: entry.dimensionLabel, value: entry.valueLabel })), quantityEach: row.demandEach,
      unitRate: item.estimate.components[position].saleRate, amount: item.estimate.components[position].sale,
    })) })),
    decoration: [], selectedGoodsDecorationSubtotal: state.draft.revision.selectedChargesSubtotal,
    tax: state.quote.preparation.tax, freight: state.quote.preparation.freight,
    knownQuotedCharges: state.draft.revision.selectedChargesSubtotal, quotedChargesTotal: null, terms: state.quote.preparation.customerTerms || '',
    validity: { validUntil: '2030-01-15T23:59:00.000Z', timezone: 'UTC' },
  })

  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('https://photos.example.com/**', route => {
    const hue = [...route.request().url()].reduce((total, letter) => total + letter.charCodeAt(0), 0) * 47 % 360
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect width="80" height="60" fill="hsl(${hue} 45% 82%)"/><path d="M28 14l-12 8 5 9 5-3v20h28V28l5 3 5-9-12-8c-3 5-21 5-24 0z" fill="hsl(${hue} 50% 42%)"/></svg>` })
  })
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    const body = method === 'GET' ? null : req.postDataJSON()
    requests.push({ path, method, body, key: req.headers()['idempotency-key'], query: url.searchParams })
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const refuse = (code, message = code, status = 409) => route.fulfill({ status, json: { error: { code, message } } })

    const custom = extra && await extra({ path, method, body, reply, refuse, state, query: url.searchParams })
    if (custom) return custom

    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) {
      return reply({ owner, grants: [...grants, ...(mail ? ['mail.view'] : [])].map(item => ({ key: item, scope: /\.(add|create)$/.test(item) ? 'none' : 'all' })) })
    }
    if (path.endsWith('/access') && !path.includes('/media/')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [], clientRepSuggestion: null })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', status: 'active', __v: 7, ...client })
    if (path === `${base}/clients/${clientId}/addresses`) {
      return reply({ items: [{
        id: addressId, revision: 2, label: 'HQ', usage: 'both', active: true,
        address: { line1: '1 Main St', city: 'Austin', postalCode: '78701', country: 'US' }, readiness: { complete: true },
      }], next: null })
    }
    if (path === `${base}/clients/${clientId}/contacts`) return reply({ items: [{ _id: contactId, name: 'Morgan Lee', __v: 1, active: true }], next: null })
    if (path === projectUrl && method === 'PATCH') {
      state.project = { ...state.project, ...body, revision: state.project.revision + 1 }
      return reply({ type: 'project', reference, revision: state.project.revision })
    }
    if (path === projectUrl) return reply(state.project)
    if (path === `${base}/projects`) return reply({ items: [state.project], next: null })

    // Catalog
    if (path === `${base}/products` && method === 'GET') {
      const search = (url.searchParams.get('search') || '').toLowerCase()
      const limit = Number(url.searchParams.get('limit')) || 25
      const start = Number(url.searchParams.get('after')) || 0
      const found = state.products.filter(item => item.name.toLowerCase().includes(search) && (url.searchParams.get('status') !== 'active' || item.status === 'active'))
      return reply({
        items: found.slice(start, start + limit).map(({ id, name, productCode, status, revision }) => ({ id, name, productCode, status, revision })),
        next: found.length > start + limit ? String(start + limit) : null,
      })
    }
    if (path === `${base}/products/supplier-options`) return reply({ items: [{ id: supplierId, name: 'Shirt Co' }], next: null })
    if (path === `${base}/products` && method === 'POST') {
      if (state.fail.create) return refuse('VALIDATION_FAILED', state.fail.create, 400)
      const product = createProduct(state.products.length + 1, body.name, body.catalog)
      state.products = [...state.products, product]
      return reply({ id: product.id, name: product.name, status: 'draft', revision: product.revision, configuration: product.configuration }, 201)
    }
    if (path === `${base}/sage/search`) return reply({ items: [{ providerProductId: '901', name: 'SAGE hoodie', supplierItemCode: 'HD-1' }], totalFound: 1, next: null })
    if (path === `${base}/sage/preview`) return reply({ token: 'sage-token', expiresAt: '2099-01-01T00:00:00Z', purpose: 'import', candidate: sageHoodie })
    if (path === `${base}/sage/import`) {
      const product = { ...createProduct(state.products.length + 1, sageHoodie.profile.name), configuration: { mode: 'unresolved', dimensions: [], customIdentification: null }, variants: [] }
      state.products = [...state.products, product]
      return reply({ id: newId(), kind: 'import', state: 'complete', productId: product.id, images: [] }, 201)
    }
    const productMatch = path.match(new RegExp(`^${base}/products/([a-f0-9]{24})(/.*)?$`))
    if (productMatch) {
      const product = productOf(productMatch[1])
      if (method !== 'GET') {
        if (state.fail.product && state.fail.product === productMatch[2]) return refuse('UNAVAILABLE', 'The server is busy.', 503)
        if (productMatch[2] === '/pricing/tables') {
          product.breaks = body.tables[0].breaks.map(row => [row.from, row.intent.value])
          product.priced = true
          product.priceVersion = newId()
          return reply({ productRevision: product.revision, outcome: 'current', current: { versionId: product.priceVersion, intervalRevision: 0 }, blockers: [] })
        }
        if (body.expectedRevision !== product.revision) return refuse('VERSION_CONFLICT')
        if (productMatch[2] === '/activate') product.status = 'active'
        else if (body.catalog) Object.assign(product, withCatalog(product, body.catalog))
        product.revision += 1
        return reply({ id: product.id, revision: product.revision, status: product.status })
      }
      if (!productMatch[2]) return reply({ id: product.id, name: product.name, productCode: product.productCode, description: product.description ?? null, status: product.status, revision: product.revision, supplier: product.supplier, configuration: product.configuration })
      if (productMatch[2] === '/variants') return reply({ items: product.variants, next: null })
      if (productMatch[2] === '/media') return reply({ effectiveAssetId: photos ? 'photo' : null, items: [] })
      if (productMatch[2] === '/media/photo/access') return reply({ url: `https://photos.example.com/${product.id}.svg`, expiresInSeconds: 300 })
      if (productMatch[2] === '/pricing/tables') {
        return reply({
          productRevision: product.revision, blocker: null, eligibleVariantIds: product.variants.map(item => item.id),
          draft: null, source: { draft: null, current: product.priced ? { versionId: product.priceVersion, intervalRevision: 1 } : null },
          current: product.priced ? [{
            id: newId(), name: 'Standard', variantIds: product.variants.map(item => item.id),
            breaks: product.breaks.map(([from, price], index) => ({
              from, maxExclusive: product.breaks[index + 1]?.[0] ?? null, price, cost: '1.00', intent: { driver: 'price', value: price },
            })),
          }] : null,
        })
      }
      if (productMatch[2] === '/pricing/schedules') return reply({ items: [], next: null })
    }

    // Lines
    if (path === `${projectUrl}/lines` && method === 'GET') return reply({ projectId: state.project._id, setRevision: state.setRevision, items: state.lines.map(present), next: null })
    if (path === `${projectUrl}/lines` && method === 'POST') {
      if (state.fail.add === body.productId) return refuse('SUPPLIER_NOT_SELECTABLE', 'The supplier is not active.')
      if (body.expectedSetRevision !== state.setRevision) return refuse('LINE_SET_CHANGED')
      const line = lineFor(productOf(body.productId), {})
      state.lines = [...state.lines, line]
      state.setRevision += 1
      return reply({ projectId: state.project._id, setRevision: state.setRevision, lineId: line._id, lineRevision: 1, createdSelectionIds: [] }, 201)
    }
    // Several products in one request, all or none (newer servers).
    if (path === `${projectUrl}/lines` && method === 'PATCH' && bulkLines) {
      if (body.expectedSetRevision !== state.setRevision) return refuse('LINE_SET_CHANGED')
      const fields = []
      let next = state.lines
      body.lines.forEach((row, index) => {
        if (row.action === 'add') {
          if (state.fail.add === row.productId) fields.push({ field: `lines.${index}`, code: 'SUPPLIER_NOT_SELECTABLE', message: 'The supplier is not active.', productId: row.productId })
          else next = [...next, lineFor(productOf(row.productId), {})]
          return
        }
        const line = next.find(item => item._id === row.lineId)
        const product = productOf(line.productId)
        if (row.expectedLineRevision !== line.revision) return fields.push({ field: `lines.${index}`, code: 'LINE_CHANGED', message: 'LINE_CHANGED', lineId: line._id })
        const { add = [], update = [], remove = [] } = row.changes || {}
        if ((add.length || row.expectedProductRevision !== undefined) && (row.expectedProductRevision !== product.revision || line.catalog.productRevision !== product.revision)) {
          return fields.push({ field: `lines.${index}`, code: 'LINE_SOURCE_CHANGED', message: 'LINE_SOURCE_CHANGED', lineId: line._id })
        }
        const edited = {
          ...line, revision: line.revision + 1, ...(row.note !== undefined ? { note: row.note } : {}),
          selections: line.selections.filter(item => !remove.includes(item.id))
            .map(item => ({ ...item, demandEach: update.find(change => change.selectionId === item.id)?.demandEach ?? item.demandEach }))
            .concat(add.map(item => ({
              id: newId(), variantId: item.variantId, demandEach: item.demandEach,
              display: { partCode: null, tuple: product.variants.find(variant => variant.id === item.variantId).selections, units: { baseUnit: 'item' } },
            }))),
        }
        next = next.map(item => item === line ? edited : item)
        return undefined
      })
      if (fields.length) return route.fulfill({ status: 409, json: { error: { code: 'PROJECT_LINES_NOT_SAVED', message: 'Nothing was saved.', fields } } })
      state.lines = next
      state.setRevision += body.lines.length
      return reply({ projectId: state.project._id, setRevision: state.setRevision, changed: body.lines.length })
    }
    if (path === `${projectUrl}/lines/order`) {
      state.lines = body.lineIds.map(id => state.lines.find(line => line._id === id))
      state.setRevision += 1
      return reply({ setRevision: state.setRevision })
    }
    const lineMatch = path.match(new RegExp(`^${projectUrl}/lines/([a-f0-9]{24})(/.*)?$`))
    if (lineMatch) {
      const line = state.lines.find(item => item._id === lineMatch[1])
      const product = productOf(line.productId)
      if (lineMatch[2] === '/refresh-preview') return reply({ lineId: line._id, lineRevision: line.revision, catalog: { ...line.catalog, productRevision: product.revision, sourceDigest: digest('b') } })
      if (body.expectedSetRevision !== state.setRevision) return refuse('LINE_SET_CHANGED')
      if (body.expectedLineRevision !== line.revision) return refuse('LINE_CHANGED')
      state.setRevision += 1
      if (method === 'DELETE') {
        state.lines = state.lines.filter(item => item !== line)
        return reply({ setRevision: state.setRevision })
      }
      const next = { ...line, revision: line.revision + 1 }
      if (lineMatch[2] === '/refresh') next.catalog = { ...line.catalog, productName: product.name, productRevision: product.revision, sourceDigest: digest('b') }
      else {
        const { add = [], update = [], remove = [] } = body.changes || {}
        if ((add.length || body.expectedProductRevision !== undefined) && (body.expectedProductRevision !== product.revision || line.catalog.productRevision !== product.revision)) {
          state.setRevision -= 1
          return refuse('LINE_SOURCE_CHANGED')
        }
        next.selections = line.selections.filter(row => !remove.includes(row.id))
          .map(row => ({ ...row, demandEach: update.find(item => item.selectionId === row.id)?.demandEach ?? row.demandEach }))
          .concat(add.map(row => ({
            id: newId(), variantId: row.variantId, demandEach: row.demandEach,
            display: { partCode: null, tuple: product.variants.find(item => item.id === row.variantId).selections, units: { baseUnit: 'item' } },
          })))
        if (body.note !== undefined) next.note = body.note
      }
      state.lines = state.lines.map(item => item === line ? next : item)
      return reply({ setRevision: state.setRevision, lineId: line._id, lineRevision: next.revision })
    }

    // Prices
    if (path === `${projectUrl}/lines/goods-preview`) {
      if (body.expectedSetRevision !== state.setRevision) return refuse('LINE_SET_CHANGED')
      const items = body.lines.map(expected => priceLine(state.lines.find(line => line._id === expected.lineId), expected))
      return reply({ items, reviewDigest: items.some(item => item.blockers.length) ? null : digest('d'), pricingRevision: state.goods.pricingRevision })
    }
    if (path === `${projectUrl}/goods-pricing-revisions` && method === 'POST') {
      const _id = newId()
      state.goods = {
        pricingRevision: state.goods.pricingRevision + 1, latestRevisionId: _id,
        revision: { _id, ...mark(), items: body.lines.map(expected => priceLine(state.lines.find(line => line._id === expected.lineId), expected)) },
      }
      return reply({ revisionId: _id, pricingRevision: state.goods.pricingRevision }, 201)
    }
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply(compared(state.goods))

    // Logos
    if (path === `${projectUrl}/decoration-options`) return reply({ items: state.options, next: null })
    if (path === `${base}/master-data/decoration_location`) {
      if (method === 'GET') return reply({ items: state.locations, next: null })
      const place = { id: newId(), label: body.label, revision: 0, status: 'active' }
      state.locations = [...state.locations, place]
      return reply(place, 201)
    }
    if (path === `${base}/master-data/decoration_method`) return reply({ items: [{ ...screenPrint.method, status: 'active' }], next: null })
    if (path === `${base}/suppliers`) return reply({ items: [{ _id: supplierId, name: 'Shirt Co', capabilities: ['supplier', 'decorator'] }], next: null })
    const matrixMatch = path.match(new RegExp(`^${base}/decoration-matrices(?:/([a-f0-9]{24})(/publish)?)?$`))
    if (matrixMatch) {
      const saved = state.matrices.find(item => item.id === matrixMatch[1])
      if (method === 'GET') return reply(saved)
      if (matrixMatch[2] && state.fail.publish) return refuse('DECORATION_SOURCE_UNAVAILABLE', 'The decorator is not active.')
      if (saved && body.expectedRevision !== saved.revision) return refuse('VERSION_CONFLICT')
      const next = saved ? { ...saved, revision: saved.revision + 1 } : { id: newId(), status: 'active', revision: 0, publishedVersion: null }
      if (matrixMatch[2]) next.publishedVersion = newId()
      else next.content = body.content
      state.matrices = [...state.matrices.filter(item => item.id !== next.id), next]
      state.options = [...state.options.filter(item => item.matrixId !== next.id), ...(next.publishedVersion ? [optionOf(next)] : [])]
      return reply({ id: next.id, revision: next.revision }, saved ? 200 : 201)
    }
    if (path === `${projectUrl}/lines/decoration-preview`) {
      if (body.expectedSetRevision !== state.setRevision) return refuse('LINE_SET_CHANGED')
      if (body.placements.some(item => productOf(state.lines.find(line => line._id === item.lineId).productId).revision !== state.lines.find(line => line._id === item.lineId).catalog.productRevision)) return refuse('LINE_SOURCE_CHANGED')
      const missing = body.placements.find(item => state.matrices.some(matrix => matrix.id === item.matrixId && !matrix.content.rules.find(rule => rule.id === item.runRuleId).cells
        .some(cell => item.parameter >= cell.parameter.min && item.parameter < (cell.parameter.maxExclusive ?? Infinity))))
      if (missing) {
        const { components } = priceLogos(body.placements)
        return reply({
          components: components.map(component => component.type === 'run' && component.placementIds.includes(missing.placementId) ? { ...component, saleRate: null, sale: null, blockers: ['DECORATION_CELL_MISSING'] } : component),
          decorationSale: null, reviewDigest: null, placements: [],
        })
      }
      return reply({ ...priceLogos(body.placements), reviewDigest: digest('e'), placements: body.placements.map(item => ({ placementId: item.placementId, blockers: [] })) })
    }
    if (path === `${projectUrl}/decoration-pricing-revisions` && method === 'POST') {
      const _id = newId()
      state.decoration = {
        decorationRevision: state.decoration.decorationRevision + 1, latestRevisionId: _id,
        revision: {
          _id, ...mark(), placements: body.placements, ...priceLogos(body.placements),
          evidence: body.placements.map(item => ({
            placementId: item.placementId, product: { name: state.lines.find(line => line._id === item.lineId).catalog.productName },
            location: { label: item.locationId === locationIds.front ? 'Front' : 'Back' },
          })),
        },
      }
      return reply({ revisionId: _id, decorationRevision: state.decoration.decorationRevision }, 201)
    }
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply(compared(state.decoration))

    // Total
    if (path === `${projectUrl}/quote-draft-preview`) {
      // Saved logo prices only count while their price list is unchanged.
      const changedList = (state.decoration.revision?.placements || []).some(item => state.options.find(option => option.matrixId === item.matrixId)?.expectedMatrixRevision !== item.expectedMatrixRevision)
      if (body.reviewForSave && changedList) return refuse('DECORATION_SOURCE_CHANGED', 'Review the decoration matrix and refresh before retrying')
      if (body.reviewForSave) return reply({ reviewDigest: digest('f'), expectedDraftRevision: body.expectedDraftRevision })
      return reply(treated(body.treatments))
    }
    if (path === `${projectUrl}/quote-draft-revisions` && method === 'POST') {
      const _id = newId()
      const { selectedChargesSubtotal } = treated(body.treatments)
      state.draft = { draftRevision: state.draft.draftRevision + 1, latestRevisionId: _id, revision: {
        _id, ...mark(), treatments: body.treatments, selectedChargesSubtotal,
        goodsEvidence: { _id: state.goods.latestRevisionId },
        // Blank products: the draft records that there are no logos.
        decorationEvidence: body.decoration?.kind === 'none'
          ? { kind: 'none', decorationHeadRevision: state.decoration.decorationRevision }
          : { _id: state.decoration.latestRevisionId },
      } }
      return reply({ revisionId: _id, draftRevision: state.draft.draftRevision }, 201)
    }
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply(compared(state.draft))

    // Quote
    if (path === `${projectUrl}/quote` && method === 'GET') {
      return reply({ issuerPreparation: state.issuer, quote: state.quote, issued: state.issued })
    }
    // Like the server: every quote write must name the current revision.
    if (path.startsWith(`${projectUrl}/quote/`) && body?.expectedQuoteRevision !== undefined && body.expectedQuoteRevision !== (state.quote?.quoteRevision ?? 0)) {
      return refuse('QUOTE_CHANGED', 'Review customer quote')
    }
    // And the quote must be saved with the current company details.
    if (path === `${projectUrl}/quote/issue-review` || (path === `${projectUrl}/quote/issued-revisions` && method === 'POST')) {
      const { preparation } = state.quote
      if (['expectedIssuerApplicationRevision', 'expectedCompanySetupRevision'].some(field => preparation[field] !== state.issuer[field])) {
        return refuse('QUOTE_ISSUER_CHANGED', 'Review company details')
      }
    }
    if (path === `${projectUrl}/quote/preparation`) {
      state.quote = {
        ...state.quote, quoteId: 'q1', quoteNumber: state.quote?.quoteNumber ?? null, quoteRevision: (state.quote?.quoteRevision ?? 0) + 1,
        preparation: body.preparation, status: state.quote?.status || 'unissued', blockers: [],
      }
      return reply({ quoteId: 'q1', quoteRevision: state.quote.quoteRevision, quoteNumber: state.quote.quoteNumber })
    }
    if (path === `${projectUrl}/quote/issue-review`) return reply({ document: quoteDocument(), reviewDigest: '9'.repeat(64), quoteRevision: body.expectedQuoteRevision })
    if (path === `${projectUrl}/quote/issued-revisions` && method === 'POST') {
      const document = { ...quoteDocument(), quoteNumber: 'QTE-ABCD1234', issuedRevision: (state.issued?.document.issuedRevision || 0) + 1 }
      state.quote = { ...state.quote, quoteNumber: 'QTE-ABCD1234', quoteRevision: state.quote.quoteRevision + 1, status: 'active' }
      state.issued = { issuedRevisionId: '507f1f77bcf86cd7994391d1', documentHash: '8'.repeat(64), validityOperationId: '507f1f77bcf86cd7994391d2', disposition: 'active', effectiveValidity: document.validity, document }
      return reply({ quoteNumber: 'QTE-ABCD1234', quoteRevision: state.quote.quoteRevision, issuedRevisionId: state.issued.issuedRevisionId }, 201)
    }
    if (path === `${projectUrl}/quote/pdf-artifacts`) {
      return reply({
        artifactId: '507f1f77bcf86cd7994391e1', readiness: 'ready', filename: 'QTE-ABCD1234-R1.pdf',
        downloadPath: `${projectUrl}/quote/pdf-artifacts/507f1f77bcf86cd7994391e1/download`,
      })
    }
    if (path.endsWith('/download')) return route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 test' })
    if (path === `${projectUrl}/quote/withdraw`) {
      state.quote = { ...state.quote, quoteRevision: state.quote.quoteRevision + 1, status: 'withdrawn' }
      return reply({ quoteRevision: state.quote.quoteRevision })
    }
    if (path === `${projectUrl}/sales-orders`) return reply({ items: state.orders, next: null })
    if (path === `${projectUrl}/activity` || path.endsWith('-revisions')) return reply({ items: [], next: null })
    if (path === `${projectUrl}/invoice-drafts`) return reply({ items: [], next: null })
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: `Not mocked: ${method} ${path}` } } })
  })
  return { requests, state }
}

export function trackConsoleErrors(page) {
  const errors = []
  // Google Fonts are blocked on purpose in these tests.
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

export const lastRequest = (requests, method, path) => requests.filter(item => item.method === method && item.path === path).at(-1)
