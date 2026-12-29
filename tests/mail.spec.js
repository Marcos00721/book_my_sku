import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const contactId = '507f1f77bcf86cd799439041'
const connectionId = '507f1f77bcf86cd799439051'
const senderId = '507f1f77bcf86cd799439052'
const smtpId = '507f1f77bcf86cd799439053'
const smtpSenderId = '507f1f77bcf86cd799439054'
const draftId = '507f1f77bcf86cd799439055'
const reviewId = '507f1f77bcf86cd799439056'
const outboundId = '507f1f77bcf86cd799439057'
const base = `/api/v1/organizations/${orgId}`
const mail = `${base}/mail`
const token = 'T'.repeat(43)
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const mailGrants = ['mail.view', 'mail.add', 'mail.edit', 'mail.delete']
const projectGrants = ['projects.view', 'projects.edit', 'clients.view', 'contacts.view']
const created = '2026-12-01T10:00:00.000Z'
const project = {
  _id: '507f1f77bcf86cd799439021', reference: 'PRJ-7K9M2X4A', name: 'Conference merchandise',
  clientId, contactId, revision: 3, brief: '', createdAt: created,
}
const outlook = {
  id: connectionId, provider: 'graph', ownerKind: 'personal', state: 'connected', label: 'Alex.Smith@acme.test',
  revision: 1, epoch: 1, credentialRevision: 1, createdAt: created, updatedAt: created,
}
const outlookSender = {
  id: senderId, connectionId, address: 'Alex.Smith@acme.test', displayName: 'Alex Smith',
  revision: 0, connectionEpoch: 1, authorizationGeneration: 1, proofState: 'verified',
}

async function mockMail(page, { grants = [...mailGrants, ...projectGrants], owner = false, respond, seedSender = false } = {}) {
  const requests = []
  const state = { connections: [], senders: {}, draft: null, canSubmit: true, submissionState: 'accepted' }
  await mockSignedIn(page)
  if (seedSender) {
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, value),
      { key: `bms.mail.senders.${orgId}`, value: JSON.stringify({ [connectionId]: [senderId] }) })
    state.connections.push(outlook)
    state.senders[senderId] = outlookSender
  }
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('https://login.microsoftonline.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Microsoft sign-in</h1>' }))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    const reply = (data, status = 200) => route.fulfill({ status, json: status >= 400 ? { error: data } : { data } })
    const body = ['POST', 'PATCH'].includes(method) ? req.postDataJSON() : null
    requests.push({ path, method, body, search: url.search, key: req.headers()['idempotency-key'] })
    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (respond && await respond({ path, method, body, reply, state })) return

    // Connections and senders
    if (path === `${mail}/connections` && method === 'GET') return reply({ items: state.connections, next: null })
    if (path === `${mail}/connections` && method === 'POST') {
      state.connections.push({ id: smtpId, provider: 'smtp', ownerKind: 'personal', state: 'pending', label: body.label, revision: 0, epoch: 1, credentialRevision: 1, createdAt: created, updatedAt: created })
      return reply({ id: smtpId, revision: 0, epoch: 1 }, 201)
    }
    if (path === `${mail}/connections/${smtpId}/senders` && method === 'POST') {
      state.senders[smtpSenderId] = { id: smtpSenderId, connectionId: smtpId, address: body.address, displayName: body.displayName, revision: 0, connectionEpoch: 1, authorizationGeneration: 0, proofState: 'pending' }
      state.connections = state.connections.map(item => item.id === smtpId ? { ...item, revision: 1 } : item)
      return reply({ id: smtpSenderId, revision: 0, epoch: 1, connectionRevision: 1, authorizationGeneration: 0 }, 201)
    }
    const senderMatch = /\/connections\/([a-f0-9]{24})\/senders\/([a-f0-9]{24})$/.exec(path)
    if (senderMatch && state.senders[senderMatch[2]]) return reply(state.senders[senderMatch[2]])

    // Microsoft sign-in
    if (path === `${mail}/graph/flows/inspect`) return reply({ mode: 'create', address: 'Alex.Smith@acme.test', displayName: 'Alex Smith', expiresAt: '2099-01-01T00:00:00.000Z', connectionId: null })
    if (path === `${mail}/graph/flows/complete`) {
      state.connections.push(outlook)
      state.senders[senderId] = outlookSender
      return reply({ connectionId, senderId, revision: 1, epoch: 1, senderRevision: 0, authorizationGeneration: 1 })
    }

    // Project
    if (path === `${base}/projects/${project.reference}`) return reply(project)
    // The steps stay on screen behind the email panel, so their own list must load too.
    if (path === `${base}/projects/${project.reference}/lines`) return reply({ items: [], next: null })
    if (path === `${base}/projects/${project.reference}/quote`) return reply({ quote: { status: 'draft', quoteRevision: 0 }, issued: null })
    if (path === `${base}/clients/${clientId}/contacts/${contactId}`) return reply({ _id: contactId, name: 'Morgan Lee', email: 'morgan@client.test' })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Client Studio', status: 'active' })

    // Drafts, review, confirm and status
    if (path === `${mail}/drafts` && method === 'GET') return reply({ items: state.draft ? [{ id: draftId, state: 'draft', revision: state.draft.revision, visibility: 'private', primaryRecord: body?.primaryRecord, createdAt: created, updatedAt: created }] : [], next: null })
    if (path === `${mail}/drafts` && method === 'POST') {
      state.draft = { id: draftId, revision: 0, connectionId: body.connectionId, senderId: body.senderId, connectionEpoch: 1, senderRevision: 0, from: { address: outlookSender.address, displayName: outlookSender.displayName }, ...body.payload, blockers: [], createdAt: created, updatedAt: created }
      return reply({ id: draftId, revision: 0, epoch: 1 }, 201)
    }
    if (path === `${mail}/drafts/${draftId}` && method === 'GET') return reply(state.draft)
    if (path === `${mail}/drafts/${draftId}/reviews`) return reply({
      id: reviewId, revision: 0, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600000).toISOString(),
      review: { from: state.draft.from, replyTo: null, payload: { to: state.draft.to, cc: [], bcc: [], subject: state.draft.subject, text: state.draft.text, html: null, attachments: [], documentVersions: [] } },
      token, providerEffect: 'none', canSubmit: state.canSubmit, untrustedContent: true,
    }, 201)
    if (path === `${mail}/reviews/${reviewId}/confirm`) return reply({ id: outboundId, revision: 0, epoch: 1 }, 201)
    if (path === `${mail}/outbound/${outboundId}/cancel`) {
      state.submissionState = 'cancelled'
      return reply({ id: outboundId, revision: 1, epoch: 1 })
    }
    if (path === `${mail}/outbound/${outboundId}`) return reply({
      id: outboundId, draftId, state: 'queued', revision: 0, createdAt: created, updatedAt: created,
      submissionState: state.submissionState, providerEffect: state.submissionState === 'accepted' ? 'accepted' : 'none',
      canCancel: state.submissionState === 'awaiting_submission' && state.canSubmit, canSubmit: false,
    })
    return reply({ code: 'NOT_FOUND', message: 'Route not found' }, 404)
  })
  return { requests, state }
}

test('members open Email under Integrations and save an SMTP login and sender without keeping the password', async ({ page }) => {
  const { requests } = await mockMail(page)
  await page.goto('/app')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const menu = page.getByRole('menu', { name: 'Settings' })
  await expect(menu.getByRole('menuitem', { name: 'Email accounts', exact: true })).toHaveCount(0)
  await menu.getByRole('menuitem', { name: 'Integrations', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/integrations$/)
  // Members without owner rights see only their own email, not the SAGE workspace connection.
  await expect(page.getByRole('heading', { name: 'SAGE', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'Manage email accounts', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/integrations\/email$/)
  await expect(page.getByRole('heading', { name: 'No email accounts yet', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Add SMTP account', exact: true }).click()
  const account = page.getByRole('dialog', { name: 'Add an SMTP account', exact: true })
  await account.getByRole('textbox', { name: 'Server profile ID' }).fill('approved-submission-profile')
  await account.getByRole('textbox', { name: 'Username' }).fill('alex@acme.test')
  await account.getByLabel('Password', { exact: true }).fill('synthetic-smtp-password')
  await expect(account.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password')
  await account.getByRole('button', { name: 'Show password', exact: true }).click()
  await expect(account.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await account.getByRole('button', { name: 'Save account', exact: true }).click()

  const sender = page.getByRole('dialog', { name: 'Add sender address', exact: true })
  await expect(sender.getByRole('textbox', { name: 'Email address' })).toHaveValue('alex@acme.test')
  await sender.getByRole('textbox', { name: 'Display name' }).fill('Alex at Acme')
  await expect(sender.getByText('Alex at Acme <alex@acme.test>', { exact: true })).toBeVisible()
  await sender.getByRole('button', { name: 'Add sender', exact: true }).click()

  await expect(page.getByText('Sender address added.', { exact: true })).toBeVisible()
  await expect(page.getByText('Saved · not verified', { exact: true })).toBeVisible()
  await expect(page.getByText('Not verified', { exact: true })).toBeVisible()

  const create = requests.find(item => item.path === `${mail}/connections` && item.method === 'POST')
  expect(create.body).toEqual({
    provider: 'smtp', label: 'My SMTP mailbox',
    config: { kind: 'smtp', endpointProfileId: 'approved-submission-profile' },
    credential: { username: 'alex@acme.test', password: 'synthetic-smtp-password' },
  })
  expect(create.key).toMatch(uuid)
  const addSender = requests.find(item => item.path.endsWith('/senders') && item.method === 'POST')
  expect(addSender.body).toEqual({ expectedRevision: 0, expectedEpoch: 1, address: 'alex@acme.test', displayName: 'Alex at Acme' })
  const storage = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]))
  expect(storage).not.toContain('synthetic-smtp-password')
})

test('Outlook sign-in returns to the app, hides the handle and connects only the mailbox the user confirms', async ({ page }) => {
  const { requests } = await mockMail(page)
  await page.goto('/app/integrations/email/complete#mail-connect=opaque-handle-123')
  const dialog = page.getByRole('dialog', { name: 'Connect this mailbox?', exact: true })
  await expect(dialog.getByText('Alex.Smith@acme.test', { exact: true })).toBeVisible()
  expect(page.url()).not.toContain('mail-connect')
  expect(requests.find(item => item.path.endsWith('/graph/flows/inspect')).body).toEqual({ handle: 'opaque-handle-123' })

  await dialog.getByRole('button', { name: 'Yes, use Alex.Smith@acme.test', exact: true }).click()
  await expect(page.getByText(/Alex\.Smith@acme\.test is connected/)).toBeVisible()
  await expect(page).toHaveURL(/\/app\/integrations\/email$/)
  await expect(page.getByText('Ready to send from', { exact: true })).toBeVisible()
  const complete = requests.find(item => item.path.endsWith('/graph/flows/complete'))
  expect(complete.body).toEqual({ handle: 'opaque-handle-123', confirmedMailbox: 'Alex.Smith@acme.test', confirmIdentity: true })
  expect(complete.key).toMatch(uuid)
  const storage = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))
  expect(storage).not.toContain('opaque-handle-123')
})

test('Connect Outlook only ever navigates to Microsoft sign-in', async ({ page }) => {
  let authorizationUrl = 'https://evil.example/authorize'
  const { requests } = await mockMail(page, { respond: async ({ path, reply }) => {
    if (path === `${mail}/graph/flows`) { await reply({ authorizationUrl, expiresAt: '2099-01-01T00:00:00.000Z' }, 201); return true }
  } })
  await page.goto('/app/integrations/email')
  await page.getByRole('button', { name: 'Connect Outlook', exact: true }).click()
  await expect(page.getByText('The Microsoft sign-in link could not be verified. Please try again.')).toBeVisible()
  await expect(page).toHaveURL(/\/app\/integrations\/email$/)

  authorizationUrl = 'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?state=abc'
  await page.getByRole('button', { name: 'Connect Outlook', exact: true }).click()
  await expect(page).toHaveURL(/^https:\/\/login\.microsoftonline\.com\//)
  expect(requests.filter(item => item.path === `${mail}/graph/flows`).map(item => item.body)).toEqual([
    { mode: 'create', redirectProfileId: 'web' },
    { mode: 'create', redirectProfileId: 'web' },
  ])
})

const personalProfile = 'consumer-11111111-2222-4333-8444-555555555555-web'
const personalOutlook = { ...outlook, label: 'sam@outlook.test', accountKind: 'consumer' }

test('personal Outlook has its own Connect button and sign-in, and shows as Personal Outlook', async ({ page }) => {
  const { requests, state } = await mockMail(page, { respond: async ({ path, reply }) => {
    if (path === `${mail}/graph/flows`) {
      await reply({ authorizationUrl: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=abc', expiresAt: '2099-01-01T00:00:00.000Z' }, 201)
      return true
    }
  } })
  await page.goto('/app/integrations/email')
  await expect(page.getByRole('heading', { name: 'Personal Outlook', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Connect personal Outlook', exact: true }).click()
  await expect(page).toHaveURL(/^https:\/\/login\.microsoftonline\.com\/consumers\//)
  expect(requests.filter(item => item.path === `${mail}/graph/flows`).map(item => item.body))
    .toEqual([{ mode: 'create', redirectProfileId: personalProfile }])

  // Reconnecting a personal account uses the personal sign-in too.
  state.connections.push(personalOutlook)
  await page.goto('/app/integrations/email')
  const card = page.getByRole('listitem').filter({ hasText: 'sam@outlook.test' })
  await expect(card.getByText(/^Personal Outlook · added/)).toBeVisible()
  await card.getByRole('button', { name: 'Reconnect', exact: true }).click()
  await expect(page).toHaveURL(/^https:\/\/login\.microsoftonline\.com\//)
  expect(requests.filter(item => item.path === `${mail}/graph/flows`).at(-1).body).toEqual({
    mode: 'reconnect', redirectProfileId: personalProfile, connectionId, expectedEpoch: 1, expectedRevision: 1,
  })
})

test('reply checking asks Microsoft for read access, confirms the mailbox on return, and can be turned off', async ({ page }) => {
  const readConsentId = '507f1f77bcf86cd799439058'
  const off = { availability: 'unavailable', reasonCode: 'INBOUND_READ_CONSENT_REQUIRED', responsibleActorId: null, nextAction: { kind: 'review_read_consent' }, latestOutcome: null, sendingReady: false }
  const { requests, state } = await mockMail(page, { seedSender: true, respond: async ({ path, body, reply, state }) => {
    if (path === `${mail}/graph/flows`) {
      await reply({ authorizationUrl: 'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?state=abc', expiresAt: '2099-01-01T00:00:00.000Z' }, 201)
      return true
    }
    if (path === `${mail}/graph/flows/inspect`) {
      await reply({ mode: 'reconnect', address: 'Alex.Smith@acme.test', displayName: 'Alex Smith', expiresAt: '2099-01-01T00:00:00.000Z', connectionId })
      return true
    }
    if (path === `${mail}/graph/flows/complete`) {
      state.connections = state.connections.map(item => ({ ...item, replyDetection: {
        availability: 'ready', reasonCode: 'REPLY_DETECTION_READY', responsibleActorId: null, nextAction: { kind: 'none' },
        latestOutcome: { kind: 'reply_evidence', disposition: 'response_received', reasonCode: 'RESPONSE_RECORDED', recordedAt: '2026-12-20T09:00:00.000Z' },
        sendingReady: false, readConsent: { id: readConsentId, revision: 0, state: 'active' },
      } }))
      await reply({ connectionId, id: readConsentId, revision: 0 })
      return true
    }
    if (path === `${mail}/connections/${connectionId}/reply-consent/revoke`) {
      expect(body).toEqual({ expectedRevision: 0, erase: false })
      state.connections = state.connections.map(item => ({ ...item, replyDetection: { ...off, readConsent: { id: readConsentId, revision: 1, state: 'revoked' } } }))
      await reply({ id: readConsentId, revision: 1, state: 'revoked' })
      return true
    }
  } })
  state.connections = state.connections.map(item => ({ ...item, replyDetection: off }))

  await page.goto('/app/integrations/email')
  const card = page.getByRole('listitem').filter({ hasText: 'Alex.Smith@acme.test' }).first()
  await expect(card.getByText(/Off\. Turn it on/)).toBeVisible()
  await card.getByRole('button', { name: 'Check for replies', exact: true }).click()
  await expect(page).toHaveURL(/^https:\/\/login\.microsoftonline\.com\//)
  expect(requests.filter(item => item.path === `${mail}/graph/flows`).map(item => item.body)).toEqual([{
    purpose: 'inbound_metadata', mode: 'reconnect', redirectProfileId: 'read-web',
    connectionId, expectedEpoch: 1, expectedRevision: 1, expectedReadRevision: null,
  }])

  // Microsoft sends the user back with a one-time handle.
  await page.goto('/app/integrations/email/complete#mail-connect=read-handle-1')
  const dialog = page.getByRole('dialog', { name: 'Check this mailbox for replies?', exact: true })
  await expect(dialog.getByText(/not the message text/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Yes, check Alex.Smith@acme.test', exact: true }).click()
  await expect(page.getByText('Reply checking is on for Alex.Smith@acme.test. The first check can take a while.')).toBeVisible()
  const complete = requests.find(item => item.path.endsWith('/graph/flows/complete'))
  expect(complete.body).toEqual({ handle: 'read-handle-1', confirmedMailbox: 'Alex.Smith@acme.test', confirmIdentity: true })
  expect(complete.key).toMatch(uuid)
  const ready = page.getByRole('listitem').filter({ hasText: 'Alex.Smith@acme.test' }).first()
  await expect(ready.getByText(/On\. BookMySku checks for replies about every 30 minutes\./)).toBeVisible()
  await expect(ready.getByText(/^Last reply found/)).toBeVisible()
  // The sender stays known: reply checking doesn't replace it.
  await expect(ready.getByText('Ready to send from', { exact: true })).toBeVisible()

  await ready.getByRole('button', { name: 'Stop checking replies', exact: true }).click()
  await page.getByRole('dialog', { name: 'Stop checking for replies?' }).getByRole('button', { name: 'Stop checking', exact: true }).click()
  await expect(page.getByText('Reply checking is off for this account.')).toBeVisible()
  const revoke = requests.find(item => item.path.endsWith('/reply-consent/revoke'))
  expect(revoke.key).toMatch(uuid)
  await expect(ready.getByRole('button', { name: 'Check for replies', exact: true })).toBeVisible()
})

test('the project Email panel saves a draft, shows the exact review and sends it', async ({ page }) => {
  const { requests } = await mockMail(page, { seedSender: true })
  await page.goto(`/app/projects/${project.reference}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No emails yet', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'New email', exact: true }).click()
  const compose = page.getByRole('dialog', { name: 'New email', exact: true })
  // The contact is already a recipient chip; the To box itself is empty and ready for more.
  await expect(compose.getByText('Morgan Lee', { exact: true })).toBeVisible()
  await expect(compose.getByRole('button', { name: 'Remove morgan@client.test', exact: true })).toBeVisible()
  await expect(compose.getByRole('textbox', { name: 'To' })).toHaveValue('')
  await expect(compose.getByRole('textbox', { name: 'Subject' })).toHaveValue('Conference merchandise')
  await compose.getByRole('textbox', { name: 'Message' }).fill('Hi Morgan,\n\nHere are the details.\n\nAlex')
  await compose.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(page.getByText('Draft saved.', { exact: true })).toBeVisible()

  const save = requests.find(item => item.path === `${mail}/drafts` && item.method === 'POST')
  expect(save.key).toMatch(uuid)
  expect(save.body).toEqual({
    connectionId, senderId, connectionEpoch: 1, senderRevision: 0,
    primaryRecord: { kind: 'project', id: project._id, revision: 3 },
    payload: {
      to: [{ address: 'morgan@client.test', displayName: 'Morgan Lee' }], cc: [], bcc: [],
      subject: 'Conference merchandise', text: 'Hi Morgan,\n\nHere are the details.\n\nAlex',
      html: null, attachments: [], documentVersions: [],
    },
  })
  expect(requests.some(item => item.path === `${mail}/drafts` && item.method === 'GET' && item.search.includes(`recordId=${project._id}`))).toBe(true)

  await page.getByRole('button', { name: 'Review & send', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Review and send', exact: true })
  await expect(review.getByText('Morgan Lee <morgan@client.test>', { exact: true })).toBeVisible()
  await expect(review.getByText(/Here are the details\./)).toBeVisible()
  await review.getByRole('button', { name: 'Send email', exact: true }).click()

  await expect(page.getByText('Sent', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review & send', exact: true })).toHaveCount(0)
  const confirm = requests.find(item => item.path.endsWith('/confirm'))
  expect(confirm.body).toEqual({ token, authorizeDispatch: true })
  expect(confirm.key).toMatch(uuid)
  const storage = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))
  expect(storage).not.toContain(token)
  expect(storage).not.toContain('Here are the details')
})

test('when sending is not switched on the review only offers confirming without sending', async ({ page }) => {
  const { requests, state } = await mockMail(page, { seedSender: true })
  state.canSubmit = false
  state.submissionState = 'awaiting_submission'
  await page.goto(`/app/projects/${project.reference}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  await page.getByRole('button', { name: 'New email', exact: true }).click()
  const compose = page.getByRole('dialog', { name: 'New email', exact: true })
  await compose.getByRole('textbox', { name: 'Message' }).fill('Hello')
  await compose.getByRole('button', { name: 'Save draft', exact: true }).click()

  await page.getByRole('button', { name: 'Review & send', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Review and send', exact: true })
  await expect(review.getByText(/Sending isn’t switched on for your account/)).toBeVisible()
  await expect(review.getByRole('button', { name: 'Send email', exact: true })).toHaveCount(0)
  await review.getByRole('button', { name: 'Confirm without sending', exact: true }).click()

  await expect(page.getByText('Confirmed · not sent', { exact: true })).toBeVisible()
  expect(requests.find(item => item.path.endsWith('/confirm')).body).toEqual({ token })
})

test('compose checks recipients before saving', async ({ page }) => {
  const { requests } = await mockMail(page, { seedSender: true })
  await page.goto(`/app/projects/${project.reference}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  await page.getByRole('button', { name: 'New email', exact: true }).click()
  const compose = page.getByRole('dialog', { name: 'New email', exact: true })
  await compose.getByRole('textbox', { name: 'To' }).fill('not-an-address')
  await compose.getByRole('textbox', { name: 'Message' }).fill('Hello')
  await compose.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(compose.getByText('Check these addresses: not-an-address', { exact: true })).toBeVisible()
  await expect(compose.getByRole('button', { name: 'Remove not-an-address', exact: true })).toBeVisible()
  expect(requests.some(item => item.path === `${mail}/drafts` && item.method === 'POST')).toBe(false)
})

test('compose works like a mail app: chips, Cc, minimise, and Send sends at once', async ({ page }) => {
  const { requests } = await mockMail(page, { seedSender: true })
  await page.goto(`/app/projects/${project.reference}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  await page.getByRole('button', { name: 'New email', exact: true }).click()
  const compose = page.getByRole('dialog', { name: 'New email', exact: true })
  await expect(page.getByRole('region', { name: 'Project email' }).getByRole('button', { name: 'New email', exact: true })).toBeDisabled()

  // Typing a comma turns an address into a chip; Backspace brings the last one back to edit.
  await expect(compose.getByRole('textbox', { name: 'Cc' })).toHaveCount(0)
  await compose.getByRole('button', { name: 'Cc', exact: true }).click()
  const cc = compose.getByRole('textbox', { name: 'Cc' })
  await expect(cc).toBeFocused()
  await cc.pressSequentially('sam@client.test, Pat Doe <pat@client.test>,')
  await expect(compose.getByRole('button', { name: 'Remove sam@client.test', exact: true })).toBeVisible()
  await expect(compose.getByText('Pat Doe', { exact: true })).toBeVisible()
  await cc.press('Backspace')
  await expect(cc).toHaveValue('Pat Doe <pat@client.test>')
  await cc.press('Enter')
  await expect(cc).toHaveValue('')

  // Minimise keeps everything; the title bar restores it.
  const message = compose.getByRole('textbox', { name: 'Message' })
  await message.fill('Hi Morgan,\n\nSee you soon.')
  await compose.getByRole('button', { name: 'Minimize', exact: true }).click()
  await expect(message).toBeHidden()
  await compose.getByRole('button', { name: 'New email', exact: true }).click()
  await expect(message).toHaveValue('Hi Morgan,\n\nSee you soon.')

  // Enter in Subject moves on to the message and never sends.
  await compose.getByRole('textbox', { name: 'Subject' }).press('Enter')
  await expect(message).toBeFocused()
  expect(requests.some(item => item.path === `${mail}/drafts` && item.method === 'POST')).toBe(false)

  // One click sends: no second screen to confirm.
  await compose.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Email sent.', { exact: true })).toBeVisible()
  await expect(compose).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Review and send', exact: true })).toHaveCount(0)
  await expect(page.getByText('Sent', { exact: true })).toBeVisible()
  const save = requests.find(item => item.path === `${mail}/drafts` && item.method === 'POST')
  expect(save.body.payload.cc).toEqual([
    { address: 'sam@client.test', displayName: 'sam@client.test' },
    { address: 'pat@client.test', displayName: 'Pat Doe' },
  ])
  const sent = requests.filter(item => item.method === 'POST' && item.path.startsWith(mail)).map(item => item.path)
  expect(sent).toEqual([`${mail}/drafts`, `${mail}/drafts/${draftId}/reviews`, `${mail}/reviews/${reviewId}/confirm`])
  expect(requests.find(item => item.path.endsWith('/reviews')).body).toEqual({ expectedRevision: 0 })
  const confirm = requests.find(item => item.path.endsWith('/confirm'))
  expect(confirm.body).toEqual({ token, authorizeDispatch: true })
  expect(confirm.key).toMatch(uuid)
  // The email already sent can't be sent a second time from the list.
  await expect(page.getByRole('button', { name: 'Review & send', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0)
})

test('Undo takes a sent email back while it still waits, and opens it again as a draft', async ({ page }) => {
  const { requests, state } = await mockMail(page, { seedSender: true })
  state.submissionState = 'awaiting_submission'
  await page.goto(`/app/projects/${project.reference}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  await page.getByRole('button', { name: 'New email', exact: true }).click()
  await page.getByRole('dialog', { name: 'New email', exact: true }).getByRole('textbox', { name: 'Message' }).fill('Hi Morgan,\n\nSent too early.')
  await page.getByRole('dialog', { name: 'New email', exact: true }).getByRole('button', { name: 'Send', exact: true }).click()

  await expect(page.getByText('Email sent.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByText('Sending undone.', { exact: true })).toBeVisible()
  const cancel = requests.find(item => item.path === `${mail}/outbound/${outboundId}/cancel`)
  expect(cancel.body).toEqual({ expectedRevision: 0 })
  expect(cancel.key).toMatch(uuid)
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  const again = page.getByRole('dialog', { name: 'Edit email', exact: true })
  await expect(again.getByRole('textbox', { name: 'Message' })).toHaveValue('Hi Morgan,\n\nSent too early.')
})

test('when sending is not switched on, Send keeps the email as a draft and says so', async ({ page }) => {
  const { requests, state } = await mockMail(page, { seedSender: true })
  state.canSubmit = false
  await page.goto(`/app/projects/${project.reference}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  await page.getByRole('button', { name: 'New email', exact: true }).click()
  const compose = page.getByRole('dialog', { name: 'New email', exact: true })
  await compose.getByRole('textbox', { name: 'Message' }).fill('Hello')
  await compose.getByRole('button', { name: 'Send', exact: true }).click()

  await expect(compose.getByText(/Your draft is saved, but it wasn’t sent\./)).toBeVisible()
  await expect(page.getByText('Email sent.', { exact: true })).toHaveCount(0)
  expect(requests.some(item => item.path.endsWith('/confirm'))).toBe(false)
  // The draft is in the list behind the window, and closing needs no "discard?" question.
  await expect(page.getByRole('region', { name: 'Project email' }).getByRole('heading', { name: 'Conference merchandise', level: 3 })).toBeVisible()
  await compose.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(compose).toHaveCount(0)
  expect(requests.filter(item => item.path === `${mail}/drafts` && item.method === 'POST')).toHaveLength(1)
})

test('the Email button and email integration are hidden without Mail access', async ({ page }) => {
  await mockMail(page, { grants: projectGrants })
  await page.goto(`/app/projects/${project.reference}`)
  await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Email', exact: true })).toHaveCount(0)
  await page.goto('/app/integrations/email')
  await expect(page.getByRole('heading', { name: 'Access is limited', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect Outlook', exact: true })).toHaveCount(0)
})

test('owners see SAGE and Email together under Integrations', async ({ page }) => {
  await mockMail(page, { owner: true })
  await page.goto('/app/integrations')
  await expect(page.getByRole('heading', { name: 'SAGE', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Email (Outlook / SMTP)', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Manage SAGE connection', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Manage email accounts', exact: true })).toBeVisible()
})
