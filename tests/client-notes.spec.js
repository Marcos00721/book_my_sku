import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439021'
const root = `/organizations/${org}/clients`
const path = `${root}/${clientId}`

async function setup(page, { notes = '<p><strong>Project brief</strong> with <em>details</em></p>', failFirstWrite = false } = {}) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const writes = []
  const notesRequests = []
  const client = { _id: clientId, name: 'QA Client', notesHtml: notes, status: 'active', __v: 1 }
  let failed = false
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const current = new URL(request.url()).pathname.replace('/api/v1', '')
    let data = { items: [], next: null }
    if (current.includes('/notes')) notesRequests.push(current)
    if (current === '/organizations') data = { items: [{ id: org, name: 'QA Studio', status: 'active' }], next: null }
    else if (current.endsWith('/permissions')) data = { owner: true, grants: ['clients.view', 'clients.add', 'clients.edit', 'clients.view'].map(key => ({ key, scope: key === 'clients.add' ? 'none' : 'all' })) }
    else if (current.endsWith('/access')) data = { state: 'normal', writesAllowed: true }
    else if ((current === root && request.method() === 'POST') || (current === path && request.method() === 'PATCH')) {
      const body = request.postDataJSON()
      expect(body).not.toHaveProperty('notes')
      if ('notesHtml' in body) expect(typeof body.notesHtml).toBe('string')
      expect(request.headers()['idempotency-key']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      if (request.method() === 'PATCH') expect(body.expectedVersion).toBe(client.__v)
      writes.push({ method: request.method(), path: current, body, key: request.headers()['idempotency-key'] })
      if (failFirstWrite && !failed) {
        failed = true
        return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Please retry saving the client.' } } })
      }
      Object.assign(client, body, { __v: request.method() === 'POST' ? 0 : client.__v + 1 })
      data = client
    } else if (current === root) {
      const { notesHtml, ...listed } = client
      void notesHtml
      data = { items: [listed], next: null }
    } else if (current === path) data = client
    else if (current === `${path}/management`) data = { relationshipStatus: 'customer', clientVersion: client.__v }
    await route.fulfill({ json: { data } })
  })
  return { writes, notesRequests }
}

for (const width of [375, 1440]) {
  test(`client add and edit save rich notes through the client API at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const { writes, notesRequests } = await setup(page)
    await page.goto('/app/clients')
    await page.locator('.page-heading').getByRole('button', { name: 'Add client', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add client' })
    await dialog.getByRole('textbox', { name: 'Client name', exact: true }).fill('New client')
    // Notes are tucked away when adding a client; most clients start without them.
    await dialog.getByText('Add a note', { exact: true }).click()
    const editor = dialog.locator('[contenteditable="true"]')
    await editor.fill('Initial briefing')
    await editor.press('ControlOrMeta+a')
    await dialog.getByRole('button', { name: 'Bold', exact: true }).click()
    await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
    await expect(page).toHaveURL(`/app/clients/${clientId}`)
    const notes = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Notes', exact: true }) }).last()
    await expect(notes.locator('strong')).toHaveText('Initial briefing')
    expect(writes[0].body).toEqual({ name: 'New client', notesHtml: '<p><strong>Initial briefing</strong></p>' })

    await notes.getByRole('button', { name: 'Edit notes' }).click()
    const form = page.getByRole('dialog', { name: 'Edit client' })
    const edit = form.locator('[contenteditable="true"]')
    await expect(edit.locator('strong')).toHaveText('Initial briefing')
    await edit.fill('Updated briefing')
    await edit.press('ControlOrMeta+a')
    await form.getByRole('button', { name: 'Italic', exact: true }).click()
    await form.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(page).toHaveURL(`/app/clients/${clientId}`)
    await expect(notes.locator('em')).toHaveText('Updated briefing')
    expect(writes[1].body).toEqual({ notesHtml: '<p><strong><em>Updated briefing</em></strong></p>', expectedVersion: 0 })
    expect(writes).toHaveLength(2)
    expect(notesRequests).toEqual([])

    await notes.getByRole('button', { name: 'Edit notes' }).click()
    await page.getByRole('dialog', { name: 'Edit client' }).locator('[contenteditable="true"]').fill('')
    await page.getByRole('dialog', { name: 'Edit client' }).getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(page).toHaveURL(`/app/clients/${clientId}`)
    expect(writes[2].body).toEqual({ notesHtml: '', expectedVersion: 1 })
    expect(new Set(writes.map(write => write.key)).size).toBe(3)
    await expect(notes).toContainText('No notes yet.')
    expect(notesRequests).toEqual([])
  })
}

test('uncertain create retries the same client and notes body and operation key', async ({ page }) => {
  const { writes, notesRequests } = await setup(page, { failFirstWrite: true })
  await page.goto('/app/clients')
  await page.locator('.page-heading').getByRole('button', { name: 'Add client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add client' })
  await dialog.getByRole('textbox', { name: 'Client name', exact: true }).fill('New client')
  await dialog.getByText('Add a note', { exact: true }).click()
  await dialog.locator('[contenteditable="true"]').fill('Initial briefing')
  await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
  await dialog.getByRole('button', { name: 'Dismiss error', exact: true }).click()
  await dialog.getByRole('button', { name: 'Retry same request' }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
  expect(notesRequests).toEqual([])
})

test('the old edit address opens the edit window, and an uncertain notes-only edit retries the same body, UUID and client version', async ({ page }) => {
  const { writes, notesRequests } = await setup(page, { notes: '<p>Original notes</p>', failFirstWrite: true })
  await page.goto(`/app/clients/${clientId}/edit`)
  await expect(page).toHaveURL(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await editor.fill('Updated notes')
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(editor).toHaveAttribute('contenteditable', 'false')
  await page.getByRole('button', { name: 'Dismiss error', exact: true }).click()
  await form.getByRole('button', { name: 'Retry same request', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes).toHaveLength(2)
  expect(writes[0].body).toEqual({ notesHtml: '<p>Updated notes</p>', expectedVersion: 1 })
  expect(writes[1]).toEqual(writes[0])
  expect(notesRequests).toEqual([])
})

test('notes have no length limit, including multibyte text', async ({ page }) => {
  const { writes } = await setup(page, { notes: '' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  const text = '😀'.repeat(6000)
  await editor.fill(text)
  await editor.press('ControlOrMeta+End')
  await editor.pressSequentially('ab')
  await expect(editor).toHaveText(`${text}ab`)
  await expect(form.locator('.text-editor-counter')).toHaveText('1 word · 6002 characters')
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes[0].body.notesHtml).toBe(`<p>${text}ab</p>`)
  expect(new TextEncoder().encode(writes[0].body.notesHtml).length).toBeGreaterThan(16384)
})

test('server text preserves line breaks and entities and unrelated edits omit notes', async ({ page }) => {
  const { writes, notesRequests } = await setup(page, { notes: 'First line\nSecond line &amp; details' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  await expect(form.locator('[contenteditable="true"] br')).toHaveCount(1)
  await expect(form.locator('[contenteditable="true"]')).toContainText('Second line & details')
  await form.getByRole('textbox', { name: 'Account label', exact: true }).fill('West campus')
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes[0].body).toEqual({ accountLabel: 'West campus', expectedVersion: 1 })
  await expect(page.locator('.rich-text')).toContainText('Second line & details')
  expect(notesRequests).toEqual([])
})

test('profile notes render supported formatting without executing stored HTML', async ({ page }) => {
  const { notesRequests } = await setup(page, { notes: '<p onclick="window.noteAttack = true"><strong>Safe content</strong></p><script>window.noteAttack = true</script><img src=x onerror="window.noteAttack = true"><a href="javascript:window.noteAttack=true">Unsafe link</a>' })
  await page.goto(`/app/clients/${clientId}`)
  const notes = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Notes', exact: true }) }).last()
  await expect(notes.locator('strong')).toHaveText('Safe content')
  await expect(notes.locator('img, script, [onclick], a[href^="javascript:"]')).toHaveCount(0)
  expect(await page.evaluate(() => window.noteAttack)).toBeUndefined()
  expect(notesRequests).toEqual([])
})

for (const mode of ['light', 'dark']) {
  for (const width of [375, 1440]) {
    test(`formatting saves and renders, and the full toolbar fits, in ${mode} at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 })
      await page.addInitScript(theme => localStorage.setItem('theme', theme), mode)
      const { writes } = await setup(page, { notes: '<p>Project brief</p>' })
      await page.goto(`/app/clients/${clientId}?edit=1`)
      const form = page.getByRole('dialog', { name: 'Edit client' })
      const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
      await editor.press('ControlOrMeta+a')
      await expect(form.getByRole('combobox', { name: 'Text style' })).toHaveCount(0)
      await form.getByRole('button', { name: 'More formatting', exact: true }).click()
      await expect(form.getByRole('combobox', { name: 'Text style' })).toBeVisible()
      await expect(form.getByRole('button', { name: 'Insert image', exact: true })).toBeVisible()
      await form.getByRole('button', { name: 'Underline', exact: true }).click()
      await expect(editor.locator('p u')).toHaveText('Project brief')
      await expect(form.getByRole('button', { name: 'Underline', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(form.locator('.text-editor-footer')).toContainText('2 words')
      const tools = form.locator('.text-editor-toolbar')
      await tools.scrollIntoViewIfNeeded()
      const box = await tools.boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      for (const button of await tools.getByRole('button').all()) {
        const rect = await button.boundingBox()
        expect(rect.x).toBeGreaterThanOrEqual(box.x)
        expect(rect.x + rect.width).toBeLessThanOrEqual(box.x + box.width + 1)
      }
      await page.screenshot({ path: testInfo.outputPath('expanded-editor.png') })
      await form.getByRole('button', { name: 'Save changes', exact: true }).click()
      await expect(page).toHaveURL(`/app/clients/${clientId}`)
      await expect(page.locator('.rich-text p u')).toHaveText('Project brief')
      expect(writes[0].body.notesHtml).toBe('<p><u>Project brief</u></p>')
    })
  }
}

test('links validate, preserve selection, edit, remove and insert without submitting the form', async ({ page }) => {
  const { writes } = await setup(page, { notes: '<p>Project brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await form.getByRole('button', { name: 'More formatting', exact: true }).click()
  await editor.press('ControlOrMeta+a')
  await editor.press('ControlOrMeta+k')
  const url = form.getByRole('textbox', { name: 'Link URL', exact: true })
  await expect(url).toBeFocused()
  await url.fill('javascript:alert(1)')
  await url.press('Enter')
  await expect(form.getByRole('alert')).toContainText('Enter a full')
  await expect(editor.locator('a')).toHaveCount(0)
  expect(writes).toHaveLength(0)
  await url.fill('https://example.com/brief')
  await url.press('Enter')
  await expect(editor.locator('a')).toHaveText('Project brief')
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/brief')
  await expect(url).toHaveCount(0)
  await form.getByRole('button', { name: 'Edit link', exact: true }).click()
  await expect(url).toHaveValue('https://example.com/brief')
  await url.fill('mailto:team@example.com')
  await form.getByRole('button', { name: 'Apply link', exact: true }).click()
  await expect(editor.locator('a')).toHaveAttribute('href', 'mailto:team@example.com')
  await form.getByRole('button', { name: 'Remove link', exact: true }).click()
  await expect(editor.locator('a')).toHaveCount(0)
  await editor.press('ControlOrMeta+a')
  await form.getByRole('button', { name: 'Insert link', exact: true }).click()
  await url.fill('//example.com/unsafe')
  await url.press('Enter')
  await expect(form.getByRole('alert')).toContainText('Enter a full')
  await url.fill('/help/brief')
  await url.press('Enter')
  await expect(editor.locator('a')).toHaveAttribute('href', '/help/brief')
  await form.getByRole('button', { name: 'Remove link', exact: true }).click()
  await expect(editor).toHaveText('Project brief')
  await editor.press('ControlOrMeta+a')
  await editor.press('Backspace')
  await form.getByRole('button', { name: 'Insert link', exact: true }).click()
  await url.fill('https://example.com')
  await url.press('Escape')
  await expect(url).toHaveCount(0)
  await expect(editor).toBeFocused()
  await editor.press('ControlOrMeta+k')
  await url.fill('https://example.com')
  await form.getByRole('button', { name: 'Apply link', exact: true }).click()
  await expect(editor.locator('a')).toHaveText('https://example.com')
  expect(writes).toHaveLength(0)
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  await expect(page.locator('.rich-text a')).toHaveAttribute('href', 'https://example.com')
  await expect(page.locator('.rich-text a')).toHaveAttribute('rel', 'noopener noreferrer')
})

test('supported list nesting, quotes and cleanup preserve content', async ({ page }) => {
  await setup(page, { notes: '<p>First item</p><p>Second item</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await form.getByRole('button', { name: 'More formatting', exact: true }).click()
  await editor.press('ControlOrMeta+a')
  await form.getByRole('button', { name: 'Bullet list', exact: true }).click()
  await editor.locator('li').filter({ hasText: 'Second item' }).click()
  await form.getByRole('button', { name: 'Indent list item', exact: true }).click()
  await expect(editor.locator('ul ul li')).toHaveText('Second item')
  await form.getByRole('button', { name: 'Outdent list item', exact: true }).click()
  await expect(editor.locator('ul ul')).toHaveCount(0)
  await editor.press('ControlOrMeta+a')
  await form.getByRole('button', { name: 'Clear formatting', exact: true }).click()
  await expect(editor.locator('ul')).toHaveCount(0)
  await form.getByRole('button', { name: 'Block quote', exact: true }).click()
  await expect(editor.locator('blockquote')).toContainText('First item')
  await form.getByRole('button', { name: 'Block quote', exact: true }).click()
  await form.getByRole('button', { name: 'Code block', exact: true }).click()
  await expect(editor.locator('pre').first()).toContainText('First item')
  await form.getByRole('button', { name: 'Clear formatting', exact: true }).click()
  await expect(editor.locator('pre, blockquote')).toHaveCount(0)
  await editor.press('ControlOrMeta+End')
  await form.getByRole('button', { name: 'Insert divider', exact: true }).click()
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  await expect(page.locator('.rich-text hr')).toHaveCount(1)
  await expect(page.locator('.rich-text')).toContainText('Second item')
})

test('long typing, long paste and formatting are not limited and keep undo history', async ({ page }) => {
  const { writes } = await setup(page, { notes: '<p>Brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await editor.fill('x'.repeat(20000))
  await editor.press('ControlOrMeta+End')
  await editor.press('y')
  await expect(editor).toHaveText(`${'x'.repeat(20000)}y`)
  await expect(form.locator('.text-editor-counter')).toContainText('20001 characters')
  await editor.press('ControlOrMeta+a')
  await form.getByRole('button', { name: 'Bold', exact: true }).click()
  await expect(editor.locator('strong')).toHaveCount(1)
  await editor.press('ControlOrMeta+End')
  await editor.evaluate(node => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'z'.repeat(17000))
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(form.locator('.text-editor-counter')).toContainText('37001 characters')
  await form.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(form.locator('.text-editor-counter')).toContainText('20001 characters')
  await form.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(form.locator('.text-editor-counter')).toContainText('37001 characters')
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes[0].body.notesHtml.length).toBeGreaterThan(37000)
})

test('new formatting reloads safely and selection updates active toolbar state', async ({ page }) => {
  await setup(page, { notes: '<p>Brief</p><blockquote><p><u>Quoted</u></p></blockquote><p>Plain</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await form.getByRole('button', { name: 'More formatting', exact: true }).click()
  await editor.locator('u').click()
  await expect(form.getByRole('button', { name: 'Underline', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(form.getByRole('button', { name: 'Block quote', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await editor.locator('p').filter({ hasText: 'Plain' }).click()
  await expect(form.getByRole('button', { name: 'Underline', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(form.getByRole('button', { name: 'Block quote', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await page.goto(`/app/clients/${clientId}`)
  await expect(page.locator('.rich-text > p').first()).toHaveText('Brief')
  await expect(page.locator('.rich-text blockquote u')).toHaveText('Quoted')
  await expect(page.locator('.rich-text hr')).toHaveCount(0)
})

const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/** A PNG large enough to click without landing on a resize handle. */
async function pngBuffer(page, width = 160, height = 100) {
  const base64 = await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').fillRect(0, 0, w, h)
    return canvas.toDataURL('image/png').split(',')[1]
  }, [width, height])
  return Buffer.from(base64, 'base64')
}

/** Builds a PNG in the page and pastes or drops it, as a screenshot tool or file manager would. */
async function sendImage(editor, { type = 'paste', width = 40, height = 30, html = '', fileName = 'screenshot.png', mime = 'image/png' } = {}) {
  await editor.evaluate(async (node, options) => {
    const canvas = document.createElement('canvas')
    canvas.width = options.width
    canvas.height = options.height
    const context = canvas.getContext('2d')
    context.fillStyle = '#2563eb'
    context.fillRect(0, 0, options.width, options.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], options.fileName, { type: options.mime }))
    if (options.html) transfer.setData('text/html', options.html)
    node.focus()
    const rect = node.getBoundingClientRect()
    node.dispatchEvent(options.type === 'paste'
      ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
      : new DragEvent('drop', { dataTransfer: transfer, clientX: rect.left + 8, clientY: rect.top + 8, bubbles: true, cancelable: true }))
  }, { type, width, height, html, fileName, mime })
}

test('pasted and dropped pictures are embedded, large ones scaled down, and render after saving', async ({ page }) => {
  const { writes } = await setup(page, { notes: '<p>Brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await editor.press('ControlOrMeta+End')
  await sendImage(editor)
  await expect(editor.locator('img')).toHaveCount(1)
  await expect(editor.locator('img').first()).toHaveAttribute('src', /^data:image\/png;base64,/)

  await sendImage(editor, { width: 3200, height: 1600 })
  await expect(editor.locator('img')).toHaveCount(2)
  const large = editor.locator('img').nth(1)
  await expect(large).toHaveAttribute('src', /^data:image\/(?:webp|jpeg);base64,/)
  await expect.poll(() => large.evaluate(image => image.naturalWidth)).toBe(1600)

  await sendImage(editor, { type: 'drop' })
  await expect(editor.locator('img')).toHaveCount(3)
  await sendImage(editor, { type: 'drop', fileName: 'brief.pdf', mime: 'application/pdf' })
  await expect(form.locator('.text-editor-notice')).toContainText('Only pictures can be dropped here')
  await expect(editor.locator('img')).toHaveCount(3)

  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes[0].body.notesHtml.match(/<img src="data:image\//g)).toHaveLength(3)
  const notes = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Notes', exact: true }) }).last()
  await expect(notes.locator('.rich-text img')).toHaveCount(3)
  await expect(notes.locator('.rich-text img').first()).toHaveAttribute('referrerpolicy', 'no-referrer')
})

test('spreadsheet copies keep their text, and pictures only on the sender computer are dropped with a notice', async ({ page }) => {
  await setup(page, { notes: '<p>Brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await editor.press('ControlOrMeta+End')
  // Excel and Sheets put a picture of the cells next to the HTML table; the text wins.
  await sendImage(editor, { html: '<table><tr><td>Qty</td><td>250</td></tr></table>' })
  await expect(editor.locator('table td').first()).toHaveText('Qty')
  await expect(editor.locator('img')).toHaveCount(0)
  await editor.evaluate(node => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/html', '<p><span style="color: #000000; font-size: 11pt">Word text</span> <span style="color: #dc2626">red</span></p><img src="file:///C:/Users/me/clip_image001.png"><img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">')
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(editor).toContainText('Word text')
  await expect(editor.locator('img')).toHaveCount(0)
  await expect(editor.locator('span[style*="font-size"], span[style*="color: #000000"]')).toHaveCount(0)
  await expect(editor.locator('span[style*="color"]')).toHaveText('red')
  await expect(form.locator('.text-editor-notice')).toContainText('saved only on your computer')
})

test('pictures can be uploaded or linked, described, aligned and removed', async ({ page }) => {
  const picture = await pngBuffer(page)
  await page.route('https://cdn.example.com/**', route => route.fulfill({ body: picture, contentType: 'image/png' }))
  const { writes } = await setup(page, { notes: '<p>Brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await editor.press('ControlOrMeta+End')

  await form.getByRole('button', { name: 'Insert image', exact: true }).click()
  await form.locator('input[type="file"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: picture })
  await expect(editor.locator('img')).toHaveCount(1)

  await form.getByRole('button', { name: 'Insert image', exact: true }).click()
  const address = form.getByRole('textbox', { name: 'Or image web address', exact: true })
  await address.fill('javascript:alert(1)')
  await address.press('Enter')
  await expect(form.getByRole('alert')).toContainText('Enter a full http:// or https:// image address.')
  await address.fill('https://cdn.example.com/mockup.png')
  await address.press('Enter')
  await expect(editor.locator('img[src="https://cdn.example.com/mockup.png"]')).toHaveCount(1)

  await editor.locator('img').first().click()
  await form.getByRole('button', { name: 'Align image center', exact: true }).click()
  await expect(editor.locator('img').first()).toHaveAttribute('data-align', 'center')
  await form.getByRole('button', { name: 'Image description', exact: true }).click()
  await form.getByRole('textbox', { name: 'Image description', exact: true }).fill('Company logo')
  await form.getByRole('button', { name: 'Save description', exact: true }).click()
  await expect(editor.locator('img').first()).toHaveAttribute('alt', 'Company logo')

  await editor.locator('img[src^="https://"]').click()
  await form.getByRole('button', { name: 'Remove image', exact: true }).click()
  await expect(editor.locator('img')).toHaveCount(1)

  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  expect(writes[0].body.notesHtml).toMatch(/<img src="data:image\/png;base64,[^"]+" alt="Company logo" data-align="center">/)
  await expect(page.locator('.rich-text img[alt="Company logo"][data-align="center"]')).toHaveCount(1)
})

test('colors, highlight, size, alignment, checklists and tables save and render', async ({ page }) => {
  const { writes } = await setup(page, { notes: '<p>Brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  const editor = form.getByRole('textbox', { name: 'Notes', exact: true })
  await form.getByRole('button', { name: 'More formatting', exact: true }).click()
  await editor.press('ControlOrMeta+a')
  await form.getByRole('button', { name: 'Text color', exact: true }).click()
  await form.getByRole('button', { name: 'Blue', exact: true }).click()
  await editor.press('ControlOrMeta+a')
  await form.getByRole('button', { name: 'Highlight color', exact: true }).click()
  await form.getByRole('button', { name: 'Yellow', exact: true }).click()
  await editor.press('ControlOrMeta+a')
  await form.getByRole('combobox', { name: 'Font size' }).selectOption('24px')
  await form.getByRole('button', { name: 'Align center', exact: true }).click()
  await expect(form.getByRole('button', { name: 'Align center', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(editor.locator('p[style*="text-align: center"] span')).toHaveText('Brief')

  await editor.press('ControlOrMeta+End')
  await editor.press('Enter')
  await form.getByRole('button', { name: 'Checklist', exact: true }).click()
  await editor.pressSequentially('Order samples')
  await editor.press('Enter')
  await editor.press('Enter')
  await form.getByRole('button', { name: 'Insert table', exact: true }).click()
  await expect(editor.locator('table tr')).toHaveCount(3)
  await editor.pressSequentially('Item')
  await form.getByRole('button', { name: 'Add row below', exact: true }).click()
  await expect(editor.locator('table tr')).toHaveCount(4)
  await editor.locator('table tr').last().locator('td').first().click()
  await form.getByRole('button', { name: 'Delete row', exact: true }).click()
  await expect(editor.locator('table tr')).toHaveCount(3)

  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  const html = writes[0].body.notesHtml
  expect(html).toContain('text-align: center')
  // The editor stores colors in the browser's normalized rgb() form.
  expect(html).toContain('color: rgb(37, 99, 235)')
  expect(html).toContain('background-color: rgb(254, 240, 138)')
  expect(html).toContain('font-size: 24px')
  expect(html).toContain('data-type="taskList"')
  const rendered = page.locator('.rich-text')
  await expect(rendered.locator('p[style*="text-align: center"] span')).toHaveCSS('font-size', '24px')
  await expect(rendered.locator('.rich-text-tasks li')).toContainText('Order samples')
  await expect(rendered.locator('.rich-text-tasks input[type="checkbox"]')).toBeDisabled()
  await expect(rendered.locator('.rich-text-table table th').first()).toHaveText('Item')
})

test('saved rich text keeps only safe styles, pictures and table attributes', async ({ page }) => {
  await setup(page, {
    notes: '<p style="color: red; position: fixed; background-image: url(https://evil.example/x.png)">Styled</p>'
      + '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">'
      + '<img src="https://cdn.example.com/a.png" width="120" data-align="center" onerror="window.noteAttack = true">'
      + '<table><tr><td colspan="2" onclick="window.noteAttack = true">Cell</td></tr></table>',
  })
  await page.route('https://cdn.example.com/**', route => route.fulfill({ body: PIXEL_PNG, contentType: 'image/png' }))
  await page.goto(`/app/clients/${clientId}`)
  const notes = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Notes', exact: true }) }).last()
  const styled = notes.locator('.rich-text p').filter({ hasText: 'Styled' })
  await expect(styled).toHaveCSS('color', 'rgb(255, 0, 0)')
  await expect(styled).not.toHaveCSS('position', 'fixed')
  await expect(styled).toHaveCSS('background-image', 'none')
  await expect(notes.locator('img')).toHaveCount(1)
  await expect(notes.locator('img')).toHaveAttribute('width', '120')
  await expect(notes.locator('img[onerror], td[onclick]')).toHaveCount(0)
  await expect(notes.locator('td')).toHaveAttribute('colspan', '2')
  expect(await page.evaluate(() => window.noteAttack)).toBeUndefined()
})

test('full screen opens and closes around the editor', async ({ page }) => {
  await setup(page, { notes: '<p>Brief</p>' })
  await page.goto(`/app/clients/${clientId}?edit=1`)
  const form = page.getByRole('dialog', { name: 'Edit client' })
  await form.getByRole('button', { name: 'More formatting', exact: true }).click()
  await form.getByRole('button', { name: 'Full screen', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains('text-editor') ?? false)).toBe(true)
  await expect(form.getByRole('textbox', { name: 'Notes', exact: true })).toBeFocused()
  await form.getByRole('button', { name: 'Exit full screen', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull()
})
