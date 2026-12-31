import { expect, test } from '@playwright/test'
import { addressId, allGrants, base, lastRequest, lineFor, mockProject, orgId, projectUrl, reference, tee, trackConsoleErrors } from './helpers/projectWorkspace'

// The quote on a server where sharing makes it final: it saves by itself, and copying
// the client link or sending it by email gives it its number. There is no "finalize".
const quoteUrl = `${projectUrl}/quote`
const contactId = '507f1f77bcf86cd7994390e1'
const connectionId = '507f1f77bcf86cd7994395a1'
const senderId = '507f1f77bcf86cd7994395a2'
const notice = (page, text) => page.getByRole('status').filter({ hasText: text })
const saves = requests => requests.filter(item => item.method === 'PUT' && item.path === `${quoteUrl}/preparation`)
const pill = (page, group, name) => page.getByRole('radiogroup', { name: `${group} choice` }).getByRole('radio', { name })

// The quote routes of the current backend contract, on top of the shared project mock.
function directQuote({ linkOff = false, email = { queued: true, retry: null, code: null } } = {}, sent = new Map()) {
  const handle = ({ path, method, body, reply, refuse, state, key }) => {
    // Like the server: a repeated request with the same key gets its first answer again.
    if (path === `${quoteUrl}/send` && sent.has(key)) return reply(...sent.get(key))
    const pins = () => ({
      expectedProjectRevision: state.project.revision, expectedSetRevision: state.setRevision, expectedPricingRevision: state.goods.pricingRevision,
      expectedDecorationRevision: state.decoration.decorationRevision, expectedDraftRevision: state.draft.draftRevision,
    })
    const readiness = () => ({ state: state.issued && !state.quote.changedSinceIssue ? 'issued' : 'ready', quoteRevision: state.quote?.quoteRevision ?? 0, blockers: [], changes: [], guaranteed: false })
    const document = () => ({
      customer: { name: 'Acme Studio', billingAddress: { line1: '1 Main St', city: 'Austin' }, contact: { name: 'Morgan Lee', email: 'morgan@acme.test' } },
      goods: state.goods.revision.items.map((item, index) => ({ line: index + 1, description: item.catalog.productName, selections: item.selections.map((row, position) => ({
        selection: position + 1, attributes: row.display.tuple.map(entry => ({ value: entry.valueLabel })), quantityEach: row.demandEach,
        unitRate: item.estimate.components[position].saleRate, amount: item.estimate.components[position].sale,
      })) })),
      decoration: [], selectedGoodsDecorationSubtotal: state.draft.revision.selectedChargesSubtotal, tax: state.quote.preparation.tax, freight: state.quote.preparation.freight,
      knownQuotedCharges: state.draft.revision.selectedChargesSubtotal, quotedChargesTotal: null, terms: state.quote.preparation.customerTerms || '',
      validity: state.quote.preparation.validity,
    })
    const receipt = () => ({
      quoteId: 'q1', quoteNumber: state.quote.quoteNumber, quoteRevision: state.quote.quoteRevision, preparationRevision: state.quote.quoteRevision,
      issuedRevisionId: state.issued?.issuedRevisionId ?? null, issuedRevision: state.issued?.document.issuedRevision ?? null,
    })
    // Sharing the saved quote issues it once; sharing one version never issues another.
    function issue() {
      if (body.issuedRevisionId) return false
      if (state.issued && !state.quote.changedSinceIssue) return false
      const issuedRevision = (state.issued?.document.issuedRevision || 0) + 1
      state.quote = { ...state.quote, quoteNumber: 'QTE-ABCD1234', quoteRevision: state.quote.quoteRevision + 1, status: 'active', changedSinceIssue: false }
      state.issued = {
        issuedRevisionId: `507f1f77bcf86cd7994391d${issuedRevision}`, documentHash: '8'.repeat(64), validityOperationId: '507f1f77bcf86cd7994391d9',
        disposition: 'active', effectiveValidity: state.quote.preparation.validity, document: { ...document(), quoteNumber: 'QTE-ABCD1234', issuedRevision },
      }
      return true
    }
    const issuedQuote = issuedNow => ({ issuedNow, ...receipt(), documentHash: state.issued.documentHash, validityOperationId: state.issued.validityOperationId })

    if (path === quoteUrl && method === 'GET') return reply({ issuerPreparation: state.issuer, quote: state.quote, issued: state.issued, draft: pins(), readiness: readiness(), unfinished: null })
    if (path.startsWith(`${quoteUrl}/`) && body?.expectedQuoteRevision !== undefined && body.expectedQuoteRevision !== (state.quote?.quoteRevision ?? 0)) {
      return refuse('QUOTE_CHANGED', 'Review customer quote')
    }
    if (path === `${quoteUrl}/preparation`) {
      // The first save proposes what was left out: the default billing address, the billing contact and 30 days.
      const proposed = state.quote ? {} : {
        billingAddress: { id: addressId, revision: 2 }, contact: { id: contactId, revision: 1 },
        validity: { validUntil: '2030-01-15T18:29:59.000Z', timezone: body.timezone }, tax: { kind: 'unknown' }, freight: { kind: 'unknown' },
      }
      state.quote = {
        quoteId: 'q1', quoteNumber: state.quote?.quoteNumber ?? null, quoteRevision: (state.quote?.quoteRevision ?? 0) + 1,
        preparation: { ...proposed, ...body.preparation }, status: state.quote?.status || 'unissued', changedSinceIssue: Boolean(state.issued),
      }
      return reply({ ...receipt(), preparation: state.quote.preparation, changedSinceIssue: state.quote.changedSinceIssue, draft: pins(), readiness: readiness() })
    }
    if (path === `${quoteUrl}/preview`) {
      return reply({ state: 'draft', status: 'unissued', quoteRevision: body.expectedQuoteRevision, issuedRevisionId: null, document: document(), previewDigest: 'c'.repeat(64) })
    }
    if (path === `${quoteUrl}/customer-preview` && body.action === 'create') {
      if (linkOff) return refuse('QUOTE_CUSTOMER_PREVIEW_DISABLED', 'Customer preview is disabled', 503)
      const issuedNow = issue()
      return reply({
        grantId: '507f1f77bcf86cd7994393b1', revision: 0, url: 'https://app.example.com/quote-preview#secret', expiresAt: '2030-01-15T18:00:00.000Z', revoked: false,
        quote: issuedQuote(issuedNow), communication: 'not_sent',
      })
    }
    if (path === `${quoteUrl}/customer-preview`) return reply({ grantId: body.grantId, revision: 1, url: null, revoked: true })
    if (path === `${quoteUrl}/send`) {
      const issuedNow = issue()
      sent.set(key, [{
        quote: issuedQuote(issuedNow), customerLink: { state: 'ready', grantId: '507f1f77bcf86cd7994393b1', expiresAt: '2030-01-15T18:00:00.000Z', code: null },
        pdf: { state: 'ready', artifactId: '507f1f77bcf86cd7994391e1', code: null },
        email: { outboundId: email.queued ? '507f1f77bcf86cd7994395b1' : null, submissionState: 'awaiting_submission', providerEffect: 'none', ...email },
      }, email.queued === false ? 200 : 202])
      return reply(...sent.get(key))
    }
    // The user's own mailbox, for "Send by email".
    if (path === `${base}/mail/connections`) return reply({ items: [{ id: connectionId, provider: 'graph', state: 'connected', epoch: 1 }], next: null })
    if (path === `${base}/mail/connections/${connectionId}/senders/${senderId}`) {
      return reply({ id: senderId, address: 'alex@promo.test', displayName: 'Alex Smith', proofState: 'verified', connectionEpoch: 1, revision: 2 })
    }
    return null
  }
  // The shared mock goes on with its own routes unless this one answered.
  return (input, requests) => {
    const answer = handle({ ...input, key: requests.at(-1).key })
    return answer ? answer.then(() => true) : null
  }
}

// A project with 150 tees and their prices saved: $675.00.
async function openQuote(page, settings = {}) {
  const product = tee()
  const handler = directQuote(settings)
  const mock = await mockProject(page, {
    products: [product], lines: [lineFor(product, { 'Red / S': 100, 'Red / M': 50 })], mail: true, grants: [...allGrants, 'mail.add'],
    extra: input => handler(input, mock.requests),
  })
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value),
    { key: `bms.mail.senders.${orgId}`, value: JSON.stringify({ [connectionId]: [senderId] }) })
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('button', { name: 'See the quote' }).click()
  await page.getByRole('dialog', { name: 'Quote without logos?' }).getByRole('button', { name: 'Quote without logos' }).click()
  await expect(page.getByRole('heading', { name: 'Share the quote' })).toBeVisible()
  return mock
}

async function fillCharges(page) {
  await pill(page, 'Tax', 'Add an amount').click()
  await page.getByRole('textbox', { name: 'Tax amount (USD)' }).fill('28')
  await pill(page, 'Freight', 'Not in this quote').click()
  await page.getByRole('checkbox', { name: /All production charges/ }).check()
}

test('a new quote is filled in for you, saves by itself and becomes final when its link is copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors = trackConsoleErrors(page)
  const { requests, state } = await openQuote(page)

  // Opening it starts the quote: nothing chosen is sent, and the server's suggestions fill the form.
  await expect(page.getByRole('button', { name: 'Billing address', exact: true })).toContainText('HQ, 1 Main St')
  const first = saves(requests)[0].body
  expect(first.expectedQuoteRevision).toBe(0)
  expect(first.timezone).toBeTruthy()
  expect(first.preparation).toMatchObject({ clientId: state.project.clientId, expectedClientVersion: 7, expectedSetRevision: state.setRevision })
  expect(first.preparation).not.toHaveProperty('billingAddress')
  expect(first.preparation).not.toHaveProperty('validity')
  await expect(page.getByRole('button', { name: 'Billing address', exact: true })).toContainText('HQ, 1 Main St')
  await expect(page.getByRole('button', { name: 'Contact', exact: true })).toContainText('Morgan Lee')
  await expect(page.getByLabel('Valid until', { exact: true })).toHaveValue('2030-01-15')
  // There is no button to save or to finalize.
  await expect(page.getByRole('button', { name: /Save as draft|Finalize/ })).toHaveCount(0)

  // Sharing before tax and freight are decided explains what to choose, and shares nothing.
  await page.getByRole('button', { name: 'Copy client link' }).click()
  await expect(page.getByText('Choose how tax is handled.')).toBeVisible()
  await expect(page.getByText('Choose how freight is handled.')).toBeVisible()
  expect(requests.some(item => item.path === `${quoteUrl}/customer-preview`)).toBe(false)

  // One tap per charge; the note for the client is written for you. It saves without a button.
  await fillCharges(page)
  await expect(page.getByRole('textbox', { name: /Freight note/ })).toHaveValue('Freight billed separately')
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible()
  expect(saves(requests).at(-1).body.preparation).toMatchObject({
    billingAddress: { id: addressId, revision: 2 }, contact: { id: contactId, revision: 1 },
    tax: { kind: 'supplied_amount', amount: '28.00' }, freight: { kind: 'explicitly_excluded', explanation: 'Freight billed separately' },
    productionChargesComplete: true,
  })

  // The preview is what the client gets; sharing from it names that exact document.
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const preview = page.getByRole('dialog', { name: 'This is what your client will see' })
  await expect(preview.getByText('Crew tee')).toBeVisible()
  const savedRevision = state.quote.quoteRevision
  expect(lastRequest(requests, 'POST', `${quoteUrl}/preview`).body).toEqual({ expectedQuoteRevision: savedRevision })
  await preview.getByRole('button', { name: 'Copy client link' }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is ready and its link is copied.')).toBeVisible()
  const share = lastRequest(requests, 'POST', `${quoteUrl}/customer-preview`)
  expect(share.body).toEqual({ action: 'create', expectedQuoteRevision: savedRevision, expectedPreviewDigest: 'c'.repeat(64) })
  expect(share.key).toMatch(/^[0-9a-f-]{36}$/)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://app.example.com/quote-preview#secret')
  // The removed routes are never called.
  expect(requests.some(item => /issue-review$/.test(item.path) || (item.method === 'POST' && /issued-revisions$/.test(item.path)))).toBe(false)

  // The shared quote: copying again asks for the same version. The link itself is never shown on the page.
  const shared = page.getByRole('region', { name: 'Shared quote' })
  await expect(shared.getByRole('heading', { name: 'QTE-ABCD1234' })).toBeVisible()
  await expect(shared.getByText('With your client')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Project progress' }).getByRole('button', { name: /Step 2: Quote/ })).toContainText('With client')
  await shared.getByRole('button', { name: 'Copy client link' }).click()
  await expect(shared.getByRole('button', { name: 'Link copied' })).toBeVisible()
  expect(lastRequest(requests, 'POST', `${quoteUrl}/customer-preview`).body).toEqual({ action: 'create', issuedRevisionId: state.issued.issuedRevisionId })
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://app.example.com/quote-preview#secret')
  await expect(shared.getByRole('textbox', { name: 'Client link' })).toHaveCount(0)
  await expect(shared.getByRole('button', { name: 'Turn off' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('sending by email makes the quote final and queues one email from your own mailbox', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests, state } = await openQuote(page)
  await fillCharges(page)
  await page.getByRole('button', { name: 'Send by email' }).click()

  const dialog = page.getByRole('dialog', { name: 'Send the quote by email' })
  // The same compose window as the Email tab: it sits in the corner and the page stays usable.
  await expect(dialog.getByRole('combobox', { name: 'From' })).toContainText('Alex Smith <alex@promo.test>')
  await expect(dialog.getByText('Quote PDF', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Minimize', exact: true })).toBeVisible()
  // The contacts list has no email for this contact, so the user types it.
  await dialog.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(dialog.getByText('Add your client’s email address in To.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'To' }).fill('morgan@acme.test')
  await dialog.getByRole('button', { name: 'Cc', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Cc' }).fill('Sam Buyer <sam@acme.test>')
  await dialog.getByRole('button', { name: 'Send', exact: true }).click()

  await expect(notice(page, 'Quote QTE-ABCD1234 is on its way to your client.')).toBeVisible()
  const send = lastRequest(requests, 'POST', `${quoteUrl}/send`)
  expect(send.body).toMatchObject({
    expectedQuoteRevision: state.quote.quoteRevision - 1,
    sender: { connectionId, senderId, connectionEpoch: 1, senderRevision: 2 },
    message: { to: [{ address: 'morgan@acme.test', displayName: 'morgan@acme.test' }], subject: 'Your quote for Conference merchandise' },
    authorizeDispatch: true,
  })
  expect(send.body.message.cc).toEqual([{ address: 'sam@acme.test', displayName: 'Sam Buyer' }])
  expect(send.body.message).not.toHaveProperty('bcc')
  expect(send.body.message.text).toContain('Please find our quote attached.')
  expect(send.key).toMatch(/^[0-9a-f-]{36}$/)
  await expect(page.getByRole('region', { name: 'Shared quote' }).getByRole('heading', { name: 'QTE-ABCD1234' })).toBeVisible()
  expect(errors).toEqual([])
})

test('an email that was not queued can be tried again with the same request', async ({ page }) => {
  const { requests } = await openQuote(page, { email: { queued: false, retry: 'same_request', code: 'PDF_NOT_READY' } })
  await fillCharges(page)
  await page.getByRole('button', { name: 'Send by email' }).click()
  const dialog = page.getByRole('dialog', { name: 'Send the quote by email' })
  await dialog.getByRole('textbox', { name: 'To' }).fill('morgan@acme.test')
  await dialog.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(dialog.getByText(/Quote QTE-ABCD1234 is ready, but the email wasn’t sent\. The PDF is still being prepared\./)).toBeVisible()

  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeEnabled()
  const sends = requests.filter(item => item.path === `${quoteUrl}/send`)
  expect(sends).toHaveLength(2)
  expect(sends[1].key).toBe(sends[0].key)
  expect(sends[1].body).toEqual(sends[0].body)

  // Closing shows the quote, which is final either way.
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is ready, but the email wasn’t sent.')).toBeVisible()
})

test('when client links are switched off the quote stays a draft and says what to do', async ({ page }) => {
  const { state } = await openQuote(page, { linkOff: true })
  await fillCharges(page)
  await page.getByRole('button', { name: 'Copy client link' }).click()
  await expect(page.getByText('Client links aren’t switched on for this server yet. Send the quote by email instead.')).toBeVisible()
  expect(state.issued).toBeNull()
  await expect(page.getByRole('region', { name: 'Shared quote' })).toHaveCount(0)
})

test('changing a shared quote keeps the client’s version until it is shared again', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { requests, state } = await openQuote(page)
  await fillCharges(page)
  await page.getByRole('button', { name: 'Copy client link' }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is ready')).toBeVisible()

  await page.getByRole('region', { name: 'Shared quote' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Change the quote' }).click()
  await page.getByRole('textbox', { name: 'Tax amount (USD)' }).fill('30')
  await expect(page.getByText(/Your client still has version 1/)).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Project progress' }).getByRole('button', { name: /Step 2: Quote \(needs update\)/ })).toBeVisible()
  expect(saves(requests).at(-1).body.preparation.tax).toEqual({ kind: 'supplied_amount', amount: '30.00' })

  // Sharing again issues version 2 of the same quote number.
  await page.getByRole('button', { name: 'Copy client link' }).last().click()
  await expect.poll(() => state.issued.document.issuedRevision).toBe(2)
  await expect(page.getByRole('region', { name: 'Shared quote' }).getByText('Quote · version 2')).toBeVisible()
})
