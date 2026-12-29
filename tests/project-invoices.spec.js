import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { openProjectStep } from './helpers/projectSteps'

// Invoice tab: bill a confirmed Sales Order, check the draft, issue it and download the PDF.
const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const contactId = '507f1f77bcf86cd7994390e1'
const orderId = '507f1f77bcf86cd7994392a1'
const orderRevisionId = '507f1f77bcf86cd7994392a2'
const draftId = '507f1f77bcf86cd7994393a1'
const invoiceId = '507f1f77bcf86cd7994393b1'
const artifactId = '507f1f77bcf86cd7994393c1'
const reference = 'PRJ-7K9M2X4A'
const base = `/api/v1/organizations/${orgId}`
const projectUrl = `${base}/projects/${reference}`
const grants = ['projects.view', 'projects.edit', 'clients.view', 'contacts.view', 'products.view', 'master_data.view',
  'invoices.view', 'invoices.add', 'invoices.edit', 'invoices.delete']
// One product line and saved pricing, so the Products step is done.
const line = { _id: '507f1f77bcf86cd799439071', revision: 2, productId: '507f1f77bcf86cd799439051', state: 'active', blockers: [], selections: [{ id: '507f1f77bcf86cd799439081', demandEach: 60 }] }
const project = { _id: '507f1f77bcf86cd799439021', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z' }

// The confirmed order: two shirt sizes, a separately charged print setup,
// tax left open on the quote and a fixed freight amount.
const orderDocument = {
  customer: { name: 'Acme Studio', billingAddress: { line1: '1 Main St', city: 'Austin' }, contact: { name: 'Morgan Lee', email: 'morgan@acme.test', jobTitle: null } },
  issuer: { name: 'Promo Co' },
  goods: [{ line: 1, description: 'Crew tee', selections: [
    { selection: 1, attributes: [{ value: 'Red' }, { value: 'M' }], quantityEach: 60, unitRate: '2.00', amount: '120.00' },
    { selection: 2, attributes: [{ value: 'Red' }, { value: 'L' }], quantityEach: 40, unitRate: '2.00', amount: '80.00' },
  ] }],
  decoration: [{ component: 1, description: 'screen print setup', treatment: 'charge_separately', referenceAmount: '35.00', additionalAmount: '35.00', goodsLines: [1] }],
  productionChargesComplete: true,
  selectedGoodsDecorationSubtotal: '235.00',
  tax: { kind: 'explicitly_excluded', explanation: 'Calculated at invoicing' },
  freight: { kind: 'supplied_amount', amount: '20.00' },
  terms: 'Net 30',
}
const order = {
  orderId, orderNumber: 'SO-ZX81QW55', orderRevisionId, documentHash: '8'.repeat(64), status: 'confirmed', clientId,
  document: orderDocument,
  effective: { status: 'active', agreementRevisionId: orderRevisionId, agreementHash: '8'.repeat(64), document: orderDocument, holds: [] },
  acceptance: { kind: 'staff_recorded', recordedAt: '2026-12-04T12:00:00.000Z', evidence: { buyerName: 'Jane Buyer', businessCapacity: 'Buyer', method: 'email', approvalReceivedAt: '2026-12-04T10:00:00.000Z', evidenceReference: 'Email', authorityBasis: 'Buyer' } },
}

const money = cents => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
const toCents = text => Math.round(Number(text) * 100)

// A small stand-in for the backend's draft review.
function reviewDraft(draft, document = orderDocument) {
  const commercial = draft.commercial || { components: [] }
  // An exempt order fixes tax at 0.00; the invoice can't override it.
  const exempt = document.tax?.kind === 'exempt'
  const goods = draft.selections.map(item => {
    const line = orderDocument.goods.find(entry => entry.line === item.line)
    const rate = toCents(line.selections.find(entry => entry.selection === item.selection).unitRate)
    return { ...item, amount: money(rate * item.quantityEach), previouslyIssuedEach: 0, remainingEach: 0 }
  })
  const components = [
    { id: 'decoration:1', kind: 'decoration', treatment: 'charge_separately', description: 'screen print setup', amount: '35.00', provenance: 'accepted_order', claimable: true },
    exempt
      ? { id: 'tax', kind: 'tax', amount: '0.00', provenance: 'accepted_order', explanation: document.tax.explanation, claimable: true }
      : { id: 'tax', kind: 'tax', amount: commercial.tax?.amount ?? null, provenance: commercial.tax ? 'invoice_resolution' : 'unresolved', explanation: commercial.tax?.explanation ?? null, claimable: true },
    { id: 'freight', kind: 'freight', amount: '20.00', provenance: 'accepted_order', explanation: null, claimable: true },
  ].map(item => ({ ...item, selected: commercial.components.includes(item.id), previouslyIssued: false, remaining: true }))
  const blockers = []
  if (!commercial.tax && !exempt) blockers.push({ code: 'INVOICE_TAX_UNRESOLVED' })
  if (commercial.tax && exempt) blockers.push({ code: 'INVOICE_ACCEPTED_CHARGE_OVERRIDE' })
  if (!commercial.invoiceDate || !commercial.dueDate) blockers.push({ code: 'INVOICE_DATES_REQUIRED' })
  if (!commercial.contact) blockers.push({ code: 'INVOICE_CONTACT_REVIEW_REQUIRED' })
  const goodsCents = goods.reduce((sum, item) => sum + toCents(item.amount), 0)
  const chargeCents = components.filter(item => item.selected && item.amount).reduce((sum, item) => sum + toCents(item.amount), 0)
  return {
    draftId, revision: draft.revision, status: 'draft', source: draft.source, selections: draft.selections, currency: 'USD',
    goods, remainingGoods: [], selectedGoodsAmount: money(goodsCents), components, selectedChargeAmount: money(chargeCents),
    invoiceTotal: blockers.length ? null : money(goodsCents + chargeCents), provisionalTotal: money(goodsCents + chargeCents),
    commercial, allocationVersion: 0, customer: document.customer, issuer: document.issuer, terms: document.terms,
    blockers, issueAllowed: blockers.length === 0, paymentAllowed: false, reviewDigest: 'd'.repeat(64),
  }
}

// One Outlook account to send from, known on this device.
const mailUrl = `${base}/mail`
const connectionId = '507f1f77bcf86cd799439051'
const senderId = '507f1f77bcf86cd799439052'
const mailDraftId = '507f1f77bcf86cd799439055'
const reviewId = '507f1f77bcf86cd799439056'
const outboundId = '507f1f77bcf86cd799439057'
const created = '2026-12-01T10:00:00.000Z'

// `propose`: the server fills in a new invoice by itself (newer servers); give the tax it proposes, or null.
// `issuePdf`: how far the PDF got when the invoice was issued (ready | pending); older servers say nothing.
// `mailAccount`: the person has an email account to send from.
async function mockInvoiceApi(page, { document = orderDocument, propose, issuePdf, mailAccount = false } = {}) {
  const requests = []
  const review = draft => reviewDraft(draft, document)
  const state = { draft: null, issued: null, pdfReads: 0, mailDraft: null }
  const allGrants = mailAccount ? [...grants, 'mail.view', 'mail.add', 'mail.edit'] : grants
  await mockSignedIn(page)
  if (mailAccount) await page.addInitScript(({ key, value }) => localStorage.setItem(key, value),
    { key: `bms.mail.senders.${orgId}`, value: JSON.stringify({ [connectionId]: [senderId] }) })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    const body = method === 'GET' ? null : req.postDataJSON()
    requests.push({ path, method, body, key: req.headers()['idempotency-key'] })
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const invoices = `${projectUrl}/invoice-drafts`

    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: true, grants: allGrants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [], clientRepSuggestion: null })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', status: 'active', __v: 7 })
    if (path === `${base}/clients/${clientId}/contacts`) return reply({ items: [
      { _id: '507f1f77bcf86cd7994390e9', name: 'Sam Other', email: 'sam@acme.test', __v: 1 },
      { _id: contactId, name: 'Morgan Lee', email: 'morgan@acme.test', __v: 4 },
    ], next: null })
    if (path === projectUrl) return reply(project)
    if (path === `${projectUrl}/activity`) return reply({ items: [], next: null })
    if (path === `${projectUrl}/lines`) return reply({ setRevision: 4, items: [line], next: null })
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply({ pricingRevision: 1, latestRevisionId: 'g1', draftComparison: 'same', revision: { _id: 'g1', items: [] } })
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply({ decorationRevision: 1, latestRevisionId: 'd1', draftComparison: 'same', revision: { _id: 'd1', components: [], evidence: [] } })
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply({ draftRevision: 1, latestRevisionId: 'q1', revision: { _id: 'q1', treatments: [], goodsEvidence: { _id: 'g1' }, decorationEvidence: { _id: 'd1' } } })
    if (path === `${projectUrl}/quote`) return reply({ issuerPreparation: { availability: 'unavailable' }, quote: { quoteNumber: 'QTE-ABCD1234', quoteRevision: 2, status: 'active', preparation: {} }, issued: { issuedRevisionId: 'x', document: {} } })
    if (path === `${projectUrl}/sales-orders`) return reply({ items: [{ _id: orderId, orderNumber: 'SO-ZX81QW55', status: 'confirmed', issuedRevisionId: 'x', createdAt: '2026-12-04T12:00:00.000Z' }], next: null })
    if (path === `${projectUrl}/sales-orders/${orderId}`) return reply({ ...order, document, effective: { ...order.effective, document } })

    if (path === invoices && method === 'GET') {
      const items = []
      if (state.issued) items.push({ draftId, revision: 2, status: 'issued', invoiceId, invoiceNumber: state.issued.invoiceNumber, invoiceTotal: state.issued.invoiceTotal, source: state.draft.source, currency: 'USD', selectedGoodsAmount: '200.00', updatedAt: '2026-12-09T10:00:00.000Z' })
      else if (state.draft) items.push({ draftId, revision: state.draft.revision, status: 'draft', source: state.draft.source, currency: 'USD', selectedGoodsAmount: review(state.draft).selectedGoodsAmount, updatedAt: '2026-12-09T10:00:00.000Z' })
      return reply({ items, next: null })
    }
    if (path === invoices && method === 'POST' && body.proposeDefaults) {
      if (propose === undefined) return route.fulfill({ status: 400, json: { error: { code: 'VALIDATION_FAILED', message: 'source is required' } } })
      state.draft = {
        revision: 1, source: { orderId, orderRevisionId, expectedDocumentHash: '8'.repeat(64) },
        selections: orderDocument.goods.flatMap(item => item.selections.map(entry => ({ line: item.line, selection: entry.selection, quantityEach: entry.quantityEach }))),
        commercial: {
          components: ['decoration:1', 'freight', 'tax'], contact: { id: contactId, revision: 4 }, invoiceDate: '2026-12-10', dueDate: '2027-01-09',
          ...(propose ? { tax: propose } : {}),
        },
      }
      return reply({ draftId, revision: 1, status: 'draft', review: review(state.draft) }, 201)
    }
    if (path === invoices && method === 'POST') {
      state.draft = { ...body, revision: 1 }
      return reply({ draftId, revision: 1, status: 'draft' }, 201)
    }
    if (path === `${invoices}/${draftId}` && method === 'PATCH') {
      const { expectedRevision, ...rest } = body
      if (expectedRevision !== state.draft.revision) return route.fulfill({ status: 409, json: { error: { code: 'INVOICE_DRAFT_CHANGED', message: 'Reload draft' } } })
      state.draft = { ...rest, revision: state.draft.revision + 1 }
      return reply({ draftId, revision: state.draft.revision, status: 'draft' })
    }
    if (path === `${invoices}/${draftId}` && method === 'GET') {
      if (!state.issued) return reply(review(state.draft))
      const reviewed = review(state.draft)
      state.pdfReads += 1
      return reply({
        draftId, revision: state.draft.revision, status: 'issued', invoiceId, invoiceNumber: state.issued.invoiceNumber, documentHash: 'e'.repeat(64),
        invoiceTotal: state.issued.invoiceTotal,
        document: {
          schemaVersion: 'customer-invoice-v1', invoiceNumber: state.issued.invoiceNumber, invoiceDate: reviewed.commercial.invoiceDate, dueDate: reviewed.commercial.dueDate,
          currency: 'USD', source: state.draft.source, customer: reviewed.customer, issuer: reviewed.issuer,
          goods: reviewed.goods.map(item => ({ ...item, description: 'Crew tee', display: orderDocument.goods[0].selections.find(entry => entry.selection === item.selection) })),
          charges: reviewed.components.filter(item => item.selected), selectedGoodsAmount: reviewed.selectedGoodsAmount,
          selectedChargeAmount: reviewed.selectedChargeAmount, invoiceTotal: reviewed.invoiceTotal, terms: reviewed.terms,
        },
        payment: { balance: { confirmedApplied: '0.00', outstanding: state.issued.invoiceTotal, balanceRevision: 'r' } },
        artifact: { artifacts: state.pdfReady ? [{ artifactId, artifactRevision: 1, invoiceId, state: 'ready', readiness: 'ready', retryable: false, filename: `${state.issued.invoiceNumber}.pdf` }]
          : state.pdfRequested ? [{ artifactId, artifactRevision: 1, invoiceId, state: state.pdfReads > 2 ? 'ready' : 'claimed',
          readiness: state.pdfReads > 2 ? 'ready' : 'pending_or_interrupted', retryable: state.pdfReads <= 2, filename: `${state.issued.invoiceNumber}.pdf` }] : [] },
        issueAllowed: false, paymentAllowed: false, allocation: 'committed', blockers: [],
      })
    }
    if (path === `${invoices}/${draftId}/issue`) {
      const reviewed = review(state.draft)
      state.issued = { invoiceNumber: `INV-${reference}-A`, invoiceTotal: reviewed.invoiceTotal }
      // Newer servers make the PDF while issuing and say how far it got.
      state.pdfReady = issuePdf === 'ready'
      state.pdfRequested = issuePdf === 'pending'
      return reply({ draftId, revision: state.draft.revision, status: 'issued', invoiceId, invoiceNumber: state.issued.invoiceNumber, invoiceTotal: reviewed.invoiceTotal, documentHash: 'e'.repeat(64),
        ...(issuePdf ? { pdf: { state: issuePdf, code: issuePdf === 'ready' ? null : 'INVOICE_PDF_NOT_READY', artifact: null } } : {}) }, 201)
    }
    if (path === `${projectUrl}/invoice-pdf-artifacts` && method === 'POST') {
      state.pdfRequested = true
      state.pdfReads = 0
      return reply({ artifactId, artifactRevision: 1, invoiceId, state: 'claimed', readiness: 'pending_or_interrupted', retryable: true, filename: `${state.issued.invoiceNumber}.pdf` }, 202)
    }
    if (path === `${projectUrl}/invoice-pdf-artifacts/${artifactId}/download`) {
      return route.fulfill({ status: 200, headers: { 'Content-Type': 'application/pdf' }, body: '%PDF-1.4 test' })
    }

    // ---------- Email for an issued invoice ----------
    if (path === `${mailUrl}/connections`) return reply({ items: mailAccount ? [{ id: connectionId, provider: 'graph', ownerKind: 'personal', state: 'connected',
      label: 'alex@acme.test', revision: 1, epoch: 1, credentialRevision: 1, createdAt: created, updatedAt: created }] : [], next: null })
    if (path === `${mailUrl}/connections/${connectionId}/senders/${senderId}`) return reply({ id: senderId, connectionId, address: 'alex@acme.test', displayName: 'Alex Smith',
      revision: 0, connectionEpoch: 1, authorizationGeneration: 1, proofState: 'verified' })
    if (path === `${projectUrl}/email-drafts` && method === 'POST') {
      state.mailDraft = {
        id: mailDraftId, revision: 0, connectionId, senderId, connectionEpoch: 1, senderRevision: 0, from: { address: 'alex@acme.test', displayName: 'Alex Smith' },
        to: [{ address: 'morgan@acme.test', displayName: 'Morgan Lee' }], cc: [], bcc: [],
        subject: `Invoice ${state.issued.invoiceNumber}`, text: 'Hi Morgan,\n\nPlease find your invoice attached.', html: null,
        attachments: [{ kind: 'frozen_invoice_pdf', invoiceId, documentHash: 'e'.repeat(64), artifactId, filename: `${state.issued.invoiceNumber}.pdf`, documentNumber: state.issued.invoiceNumber }],
        blockers: [], createdAt: created, updatedAt: created,
      }
      return reply({ drafts: [{ kind: 'invoice', invoiceId, state: 'ready', code: null, draft: state.mailDraft }] }, 201)
    }
    if (path === `${mailUrl}/drafts/${mailDraftId}` && method === 'PATCH') {
      state.mailDraft = { ...state.mailDraft, ...body.payload, revision: state.mailDraft.revision + 1 }
      return reply({ id: mailDraftId, revision: state.mailDraft.revision, epoch: 1 })
    }
    if (path === `${mailUrl}/drafts/${mailDraftId}/reviews`) return reply({
      id: reviewId, revision: 0, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600000).toISOString(),
      review: { from: state.mailDraft.from, replyTo: null, payload: state.mailDraft },
      token: 'T'.repeat(43), providerEffect: 'none', canSubmit: true, untrustedContent: true,
    }, 201)
    if (path === `${mailUrl}/reviews/${reviewId}/confirm`) return reply({ id: outboundId, revision: 0, epoch: 1 }, 201)
    if (path === `${mailUrl}/outbound/${outboundId}`) return reply({ id: outboundId, draftId: mailDraftId, state: 'queued', revision: 0, createdAt: created, updatedAt: created,
      submissionState: 'accepted', providerEffect: 'accepted', canCancel: false, canSubmit: false })
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: `Not mocked: ${method} ${path}` } } })
  })
  return { requests, state }
}

// An invoice filled in by hand. The first click asks the server to prepare it; an older server refuses that once.
const filledIn = item => item.path.endsWith('/invoice-drafts') && item.method === 'POST' && !item.body.proposeDefaults

function trackConsoleErrors(page) {
  const errors = []
  // An older server refuses the "prepare it for me" request once; the browser logs that refusal.
  const refusedProposal = message => message.text().includes('400') && message.location().url.endsWith('/invoice-drafts')
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED') && !message.text().includes('404') && !refusedProposal(message)) errors.push(message.text())
  })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

test('once the order is confirmed the steps open on the invoice', async ({ page }) => {
  await mockInvoiceApi(page)
  await page.goto(`/app/projects/${reference}`)
  const steps = page.getByRole('navigation', { name: 'Project progress' })
  // The first page load on a fresh dev server can take a while.
  await expect(page.getByRole('heading', { name: 'Send the invoice' })).toBeVisible({ timeout: 20000 })
  await expect(steps.getByRole('button', { name: 'Step 2: Quote (done)' })).toBeVisible()
  await expect(steps.getByRole('button', { name: 'Step 3: Approval (done)' })).toBeVisible()
  await expect(steps.getByRole('button', { name: /^Step 4: Invoice \(/ })).toHaveAttribute('aria-current', 'step')
  await expect(page.getByRole('heading', { name: 'No invoices yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Create invoice' }).click()
  await expect(page.getByRole('dialog', { name: 'Create invoice' })).toBeVisible()
})

test('billing a confirmed order: choose items, check the invoice, issue it and download the PDF', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockInvoiceApi(page)
  await openProjectStep(page, reference, 'Invoice')
  await expect(page.getByRole('heading', { name: 'No invoices yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Create invoice' }).first().click()

  const dialog = page.getByRole('dialog', { name: 'Create invoice' })
  // Everything left on the order is selected by default.
  await expect(dialog.getByRole('checkbox', { name: 'Bill all products' })).toBeChecked()
  await expect(dialog.getByRole('spinbutton', { name: /Quantity to bill/ }).first()).toHaveValue('60')
  await expect(dialog.getByText('Contact on the invoice:')).toBeVisible()

  // Tax was left open on the quote, so it must be entered before going on.
  await dialog.getByRole('button', { name: 'Next: check invoice' }).click()
  await expect(dialog.getByText(/Choose the invoice date and the due date|Enter the tax amount/)).toBeVisible()
  expect(requests.some(filledIn)).toBe(false)

  await dialog.getByRole('button', { name: 'Net 30' }).click()
  await dialog.getByRole('button', { name: 'Next: check invoice' }).click()
  await expect(dialog.getByText(/Enter the tax amount/)).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Amount (USD)' }).fill('19.4')
  await dialog.getByRole('textbox', { name: 'Note' }).fill('Texas sales tax 8.25%')
  // Bill only part of the medium shirts on this invoice.
  await dialog.getByRole('spinbutton', { name: /Quantity to bill/ }).first().fill('50')
  await dialog.getByRole('button', { name: 'Next: check invoice' }).click()

  const create = requests.find(filledIn)
  expect(create.key).toMatch(/^[0-9a-f-]{36}$/)
  expect(create.body).toMatchObject({
    source: { orderId, orderRevisionId, expectedDocumentHash: '8'.repeat(64) },
    selections: [{ line: 1, selection: 1, quantityEach: 50 }, { line: 1, selection: 2, quantityEach: 40 }],
    commercial: { components: ['decoration:1', 'freight', 'tax'], tax: { amount: '19.40', explanation: 'Texas sales tax 8.25%' }, contact: { id: contactId, revision: 4 } },
  })
  expect(create.body.commercial.dueDate > create.body.commercial.invoiceDate).toBe(true)
  expect(create.body.commercial).not.toHaveProperty('freight')

  const review = page.getByRole('dialog', { name: 'Check the invoice' })
  // 90 shirts × $2 + $35 setup + $19.40 tax + $20 freight
  await expect(review.getByText('$254.40')).toBeVisible()
  await review.getByRole('button', { name: 'Issue invoice' }).click()
  const issue = requests.find(item => item.path.endsWith('/issue'))
  expect(issue.body).toEqual({ expectedRevision: 1, expectedSource: create.body.source, expectedReviewDigest: 'd'.repeat(64) })
  expect(issue.key).toMatch(/^[0-9a-f-]{36}$/)

  await expect(page.getByRole('status').filter({ hasText: `Invoice INV-${reference}-A issued for $254.40. Download the PDF to send it to your client.` })).toBeVisible()
  // Without an email account there is no email button.
  await expect(page.getByRole('button', { name: 'Email invoice' })).toHaveCount(0)
  const row = page.getByRole('button', { name: new RegExp(`INV-${reference}-A`) })
  await expect(row).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText('Balance due')).toBeVisible()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF' }).click()
  expect((await download).suggestedFilename()).toBe(`INV-${reference}-A.pdf`)
  const prepare = requests.find(item => item.path.endsWith('/invoice-pdf-artifacts'))
  expect(prepare.body).toEqual({ invoiceId, expectedDocumentHash: 'e'.repeat(64) })

  // A second invoice starts from what is left: 10 medium shirts, and no charges billed twice.
  await page.getByRole('button', { name: 'Create invoice' }).click()
  const next = page.getByRole('dialog', { name: 'Create invoice' })
  await expect(next.getByRole('spinbutton', { name: /Quantity to bill/ })).toHaveValue('10')
  await expect(next.getByText('Fully billed')).toBeVisible()
  await expect(next.getByText(`Already billed on INV-${reference}-A`)).toHaveCount(3)
  expect(errors).toEqual([])
})

test('a saved draft can be continued later and edits update the same draft', async ({ page }) => {
  const { requests } = await mockInvoiceApi(page)
  await openProjectStep(page, reference, 'Invoice')
  await page.getByRole('button', { name: 'Create invoice' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Create invoice' })
  await dialog.getByRole('button', { name: 'On receipt' }).click()
  await dialog.getByRole('textbox', { name: 'Amount (USD)' }).fill('0')
  await dialog.getByRole('textbox', { name: 'Note' }).fill('Tax exempt')
  await dialog.getByRole('button', { name: 'Next: check invoice' }).click()
  await page.getByRole('dialog', { name: 'Check the invoice' }).getByRole('button', { name: 'Save draft and close' }).click()

  await page.getByRole('button', { name: /Draft invoice/ }).click()
  await expect(page.getByText('This draft is ready to issue.')).toBeVisible()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Draft invoice' })
  await expect(edit.getByRole('textbox', { name: 'Note' })).toHaveValue('Tax exempt')
  await edit.getByRole('checkbox', { name: /Bill Crew tee/ }).nth(1).uncheck()
  await edit.getByRole('button', { name: 'Next: check invoice' }).click()
  const patch = requests.find(item => item.method === 'PATCH')
  expect(patch.body).toMatchObject({ expectedRevision: 1, selections: [{ line: 1, selection: 1, quantityEach: 60 }], commercial: { tax: { amount: '0.00', explanation: 'Tax exempt' } } })
  await expect(page.getByRole('dialog', { name: 'Check the invoice' })).toBeVisible()
})

const plusDays = (iso, days) => {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

test('a tax-exempt order bills no tax, and the due date follows the client’s payment terms', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const document = {
    ...orderDocument,
    tax: { kind: 'exempt', explanation: 'Resale certificate on file' },
    terms: 'Net 45',
    commercialSnapshot: { clientId, clientVersion: 7, paymentTerms: { label: 'Net 45', days: 45 }, termsSource: 'client', taxSource: 'client' },
  }
  const { requests } = await mockInvoiceApi(page, { document })
  await openProjectStep(page, reference, 'Invoice')
  await page.getByRole('button', { name: 'Create invoice' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Create invoice' })

  // The approved quote fixed tax at 0.00, so there is nothing to enter.
  await expect(dialog.getByText('Tax exempt: Resale certificate on file. Set on the approved quote.')).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Amount (USD)' })).toHaveCount(0)

  // A new invoice is due by the client's terms.
  const invoiceDate = dialog.getByLabel('Invoice date', { exact: true })
  const dueDate = dialog.getByLabel('Due date', { exact: true })
  const clientTerms = dialog.getByRole('button', { name: 'Net 45, the client’s payment terms' })
  await expect(dueDate).toHaveValue(plusDays(await invoiceDate.inputValue(), 45))
  await expect(clientTerms).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByText('Due by the client’s payment terms: Net 45.')).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'Quick due dates' }).getByRole('button')).toHaveText(['On receipt', 'Net 15', 'Net 30', 'Net 45'])

  // Moving the invoice date keeps Net 45; a due date typed by hand stays put.
  await invoiceDate.fill('2027-01-10')
  await expect(dueDate).toHaveValue('2027-02-24')
  await dueDate.fill('2027-03-01')
  await expect(dialog.getByText('The client’s payment terms are Net 45. This invoice uses a different due date.')).toBeVisible()
  await invoiceDate.fill('2027-01-11')
  await expect(dueDate).toHaveValue('2027-03-01')
  await clientTerms.click()
  await expect(dueDate).toHaveValue('2027-02-25')

  await dialog.getByRole('button', { name: 'Next: check invoice' }).click()
  const review = page.getByRole('dialog', { name: 'Check the invoice' })
  await expect(review).toBeVisible()
  const create = requests.find(filledIn)
  expect(create.body.commercial).toMatchObject({ components: ['decoration:1', 'freight', 'tax'], invoiceDate: '2027-01-11', dueDate: '2027-02-25' })
  // Sending a tax amount for an exempt order would stop the invoice from being issued.
  expect(create.body.commercial).not.toHaveProperty('tax')
  // 100 shirts × $2 + $35 setup + $0.00 tax + $20 freight
  await expect(review.getByText('$255.00')).toBeVisible()
  await expect(review.getByRole('button', { name: 'Issue invoice' })).toBeEnabled()
  expect(errors).toEqual([])
})

test('one click prepares the whole invoice, ready to check and issue', async ({ page }) => {
  const { requests } = await mockInvoiceApi(page, { propose: { amount: '19.40', explanation: 'Texas sales tax 8.25%' } })
  await openProjectStep(page, reference, 'Invoice')
  await page.getByRole('button', { name: 'Create invoice' }).first().click()
  // No form to fill in: it opens on the finished invoice. 100 shirts × $2 + $35 setup + $19.40 tax + $20 freight
  const review = page.getByRole('dialog', { name: 'Check the invoice' })
  await expect(review.getByText('$274.40')).toBeVisible()
  const create = requests.filter(item => item.path.endsWith('/invoice-drafts') && item.method === 'POST')
  expect(create.map(item => item.body)).toEqual([{ proposeDefaults: true }])
  expect(create[0].key).toMatch(/^[0-9a-f-]{36}$/)
  await review.getByRole('button', { name: 'Issue invoice' }).click()
  await expect(page.getByRole('status').filter({ hasText: `Invoice INV-${reference}-A issued for $274.40` })).toBeVisible()
  expect(requests.filter(item => item.path.endsWith('/invoice-drafts') && item.method === 'POST')).toHaveLength(1)
  // The PDF is only made when someone asks for it.
  expect(requests.some(item => item.path.endsWith('/invoice-pdf-artifacts'))).toBe(false)
})

test('a prepared invoice that still needs the tax opens on what is missing', async ({ page }) => {
  await mockInvoiceApi(page, { propose: null })
  await openProjectStep(page, reference, 'Invoice')
  await page.getByRole('button', { name: 'Create invoice' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Draft invoice' })
  await expect(dialog.getByRole('checkbox', { name: 'Bill all products' })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Amount (USD)' }).fill('19.4')
  await dialog.getByRole('textbox', { name: 'Note' }).fill('Texas sales tax 8.25%')
  await dialog.getByRole('button', { name: 'Next: check invoice' }).click()
  await expect(page.getByRole('dialog', { name: 'Check the invoice' }).getByText('$274.40')).toBeVisible()
})

// Create and issue an invoice the short way: the server prepares it, one click issues it.
async function issuePreparedInvoice(page) {
  await openProjectStep(page, reference, 'Invoice')
  await page.getByRole('button', { name: 'Create invoice' }).first().click()
  await page.getByRole('dialog', { name: 'Check the invoice' }).getByRole('button', { name: 'Issue invoice' }).click()
}

test('issuing makes the PDF, and the invoice is emailed to the client from a ready draft', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockInvoiceApi(page, { propose: { amount: '19.40', explanation: 'Texas sales tax 8.25%' }, issuePdf: 'ready', mailAccount: true })
  await issuePreparedInvoice(page)
  await expect(page.getByRole('status').filter({ hasText: 'Its PDF is ready: download it or email it to your client.' })).toBeVisible()

  // The PDF is there already: downloading asks for nothing to be made.
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF' }).click()
  expect((await download).suggestedFilename()).toBe(`INV-${reference}-A.pdf`)
  expect(requests.some(item => item.path.endsWith('/invoice-pdf-artifacts'))).toBe(false)

  // One request fills the email: the client contact, the text and the PDF.
  await page.getByRole('button', { name: 'Email invoice' }).click()
  const compose = page.getByRole('dialog', { name: 'Edit email' })
  await expect(compose.getByRole('textbox', { name: 'Subject' })).toHaveValue(`Invoice INV-${reference}-A`)
  await expect(compose).toContainText('Morgan Lee')
  await expect(compose.locator('.mail-attachment')).toContainText('Invoice PDF')
  const prepared = requests.filter(item => item.path.endsWith('/email-drafts'))
  expect(prepared).toHaveLength(1)
  expect(prepared[0].body).toEqual({ kind: 'invoice', invoiceId })
  expect(prepared[0].key).toMatch(/^[0-9a-f-]{36}$/)

  await compose.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Email sent.' })).toBeVisible()
  const save = requests.find(item => item.method === 'PATCH' && item.path.endsWith(`/mail/drafts/${mailDraftId}`))
  expect(save.body.invoiceDocuments).toEqual([{ invoiceId, expectedDocumentHash: 'e'.repeat(64), artifactId }])
  expect(save.body).not.toHaveProperty('quoteDocuments')
  expect(errors).toEqual([])
})

test('a PDF that stopped part-way when the invoice was issued is finished with one click', async ({ page }) => {
  const { requests } = await mockInvoiceApi(page, { propose: { amount: '19.40', explanation: 'Texas sales tax 8.25%' }, issuePdf: 'pending' })
  await issuePreparedInvoice(page)
  await expect(page.getByRole('status').filter({ hasText: 'Its PDF isn’t finished yet: press “Finish PDF” below.' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Finish PDF' }).click()
  expect((await download).suggestedFilename()).toBe(`INV-${reference}-A.pdf`)
  // It finishes the PDF that exists; it does not start another one.
  const finish = requests.filter(item => item.path.endsWith('/invoice-pdf-artifacts'))
  expect(finish).toHaveLength(1)
  expect(JSON.stringify(finish[0].body)).toContain(artifactId)
})
