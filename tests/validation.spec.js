import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.goto('/login')
})

test('email validation rejects malformed addresses across every email schema', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { emailFieldSchema, optionalEmailSchema } = await import('/src/schemas/fieldSchemas.js')
    const { loginFormSchema, signupFormSchema, passwordResetRequestSchema, registerFormSchema } = await import('/src/schemas/authSchemas.js')
    const schemas = [emailFieldSchema, optionalEmailSchema, loginFormSchema.shape.email,
      signupFormSchema.shape.email, passwordResetRequestSchema.shape.email, registerFormSchema.shape.email]
    return schemas.map(schema => ({
      invalid: ['anything', 'user@', 'user@company', 'user..name@example.com', 'user@example..com', 'user name@example.com', '@example.com'].map(value => schema.safeParse(value).success),
      valid: ['person+sales@example.co.uk', ' first.last@example.com '].map(value => schema.safeParse(value).success),
    }))
  })
  for (const result of results) {
    expect(result.invalid).toEqual(Array(7).fill(false))
    expect(result.valid).toEqual([true, true])
  }
})

test('phone fields preserve invalid pastes and accept complete numbers', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { formatNumber } = await import('/src/utils/phone.js')
    const { phoneFieldSchema } = await import('/src/schemas/fieldSchemas.js')
    const { leadFormSchema } = await import('/src/schemas/leadFormSchema.js')
    const invalid = ['abc4155550123', '415555012345', '++14155550123', '+914155550123', '415555012']
    return {
      preserved: invalid.slice(0, 4).map(value => formatNumber(value) === value),
      invalid: invalid.map(value => phoneFieldSchema.safeParse(formatNumber(value)).success),
      valid: ['4155550123', '+1 (415) 555-0123', '14155550123'].map(value => phoneFieldSchema.safeParse(formatNumber(value)).success),
      international: ['+91 9876543210', '+44 20 7946 0958', ''].map(value => leadFormSchema.shape.phone.safeParse(value).success),
      garbage: ['call me', '123', '1234567890123456'].map(value => leadFormSchema.shape.phone.safeParse(value).success),
    }
  })
  expect(results).toEqual({ preserved: [true, true, true, true], invalid: Array(5).fill(false), valid: [true, true, true], international: [true, true, true], garbage: [false, false, false] })
})

test('website fields require a real hostname and reject unsafe URL shorthand', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { websiteField } = await import('/src/schemas/fieldSchemas.js')
    const schema = websiteField(500, true)
    return {
      invalid: ['anything', 'https://', 'https://localhost', 'https://exa mple.com', 'https://-example.com', 'https://user:secret@example.com', 'javascript:alert(1)', 'https:\\example.com'].map(value => schema.safeParse(value).success),
      valid: ['', 'example.com', 'https://shop.example.com/catalog?q=shirts', 'https://münchen.de'].map(value => schema.safeParse(value).success),
      normalized: schema.parse(' example.com '),
    }
  })
  expect(results).toEqual({ invalid: Array(8).fill(false), valid: Array(4).fill(true), normalized: 'https://example.com' })
})

test('addresses validate postal formats and state-country consistency while retaining supplier drafts', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { addressFormSchema } = await import('/src/schemas/clientTabFormSchemas.js')
    const { companySetupFormSchema } = await import('/src/schemas/companySetupSchema.js')
    const { supplierAddressFormSchema } = await import('/src/schemas/supplierChildFormSchemas.js')
    const address = { label: 'Office', companyName: 'Acme', usage: 'billing', line1: '1 Main Street', city: 'Austin', country: 'US', stateCode: 'US-TX', postalCode: '78701' }
    return {
      valid: addressFormSchema.safeParse(address).success,
      invalid: [{ postalCode: 'anything' }, { postalCode: '1234' }, { stateCode: 'CA-ON' }, { country: 'anything' }, { city: '  ' }, { line1: '\u200b' }].map(patch => addressFormSchema.safeParse({ ...address, ...patch }).success),
      canada: addressFormSchema.safeParse({ ...address, country: 'CA', stateCode: 'CA-ON', postalCode: 'K1A 0B1' }).success,
      setup: companySetupFormSchema.safeParse({ ...address, industry: 'Promotional products' }).success,
      draft: supplierAddressFormSchema.safeParse({ country: 'US', purposes: ['ordering'] }).success,
    }
  })
  expect(results).toEqual({ valid: true, invalid: Array(6).fill(false), canada: true, setup: true, draft: true })
})

test('pricing blocks invalid sale values and zero-length publication intervals', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { pricingSalesSchema, publicationFormSchema } = await import('/src/schemas/pricingFormSchema.js')
    const interval = { start: '2030-12-01T10:00', end: '2030-12-01T11:00', replace: false, version: '', intervalRevision: '0', consent: true }
    return {
      rates: ['-1', 'NaN', '1.1234567', '1e3', 'anything'].map(sale => pricingSalesSchema.safeParse([{ id: 'variant', sale }]).success),
      valid: pricingSalesSchema.safeParse([{ id: 'variant', sale: '0.123456' }]).success,
      interval: publicationFormSchema.safeParse(interval).success,
      invalid: [{ end: interval.start }, { end: '2030-11-01T10:00' }, { start: 'garbage' }, { consent: false }].map(patch => publicationFormSchema.safeParse({ ...interval, ...patch }).success),
    }
  })
  expect(results).toEqual({ rates: Array(5).fill(false), valid: true, interval: true, invalid: Array(4).fill(false) })
})

test('native email fields block malformed input and recover after correction', async ({ page }) => {
  await page.evaluate(async () => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js')
    const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js')
    const { TextField } = await import('/src/components/common/TextField.jsx')
    const host = document.createElement('div')
    document.body.append(host)
    window.validationSubmissions = []
    function ValidationForm() {
      const [email, setEmail] = React.useState('')
      return React.createElement('form', { onSubmit: event => {
        event.preventDefault()
        window.validationSubmissions.push(email)
      } },
      React.createElement(TextField, { name: 'validationEmail', label: 'Validation email', type: 'email', required: true, value: email, onChange: event => setEmail(event.target.value) }),
      React.createElement('button', { type: 'submit' }, 'Submit validation form'))
    }
    ReactDOM.createRoot(host).render(React.createElement(ValidationForm))
  })
  const email = page.getByLabel('Validation email', { exact: true })
  await email.fill('user@company')
  await page.getByRole('button', { name: 'Submit validation form' }).click()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('Enter a valid email address.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.validationSubmissions)).toEqual([])
  await email.fill('user@example.com')
  await page.getByRole('button', { name: 'Submit validation form' }).click()
  await expect(email).toHaveAttribute('aria-invalid', 'false')
  expect(await page.evaluate(() => window.validationSubmissions)).toEqual(['user@example.com'])
})

test('uploads reject empty, oversized and incorrectly typed files before upload', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { validateFile } = await import('/src/components/common/uploader/validateFile.ts')
    const check = (file) => validateFile({ file, placeholder: { accept: ['image/png'] }, maxSizeMB: 1 }).ok
    return [
      check(new File([], 'empty.png', { type: 'image/png' })),
      check(new File(['text'], 'fake.png', { type: 'text/plain' })),
      check(new File([new Uint8Array(1024 * 1024 + 1)], 'large.png', { type: 'image/png' })),
      check(new File(['image'], 'image.png', { type: 'image/png' })),
      check(new File(['image'], 'image.png', { type: '' })),
    ]
  })
  expect(results).toEqual([false, false, false, true, true])
})

test('assisted offers validate amounts, future dates and only the fields for their scope', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { validateAssistedForm } = await import('/src/schemas/adminFormSchemas.js')
    const future = new Date(Date.now() + 86400000).toISOString()
    const form = { firstName: 'Alex', lastName: '', email: 'alex@example.com', companyName: 'Acme', contactNumber: '415-555-0123', companyWebsite: '', termsKind: 'deferred', startsAt: future, expiresAt: future, unitAmountMinor: '4900', reason: 'Reviewed request', requestReference: 'CASE-123', verifiedChannel: 'verified_email' }
    return {
      valid: validateAssistedForm(form, { scope: 'organization' }).success,
      invalid: [{ email: 'anything' }, { contactNumber: '123' }, { companyWebsite: 'anything' }, { startsAt: 'invalid' }, { unitAmountMinor: '1.5' }, { unitAmountMinor: '-1' }, { unitAmountMinor: '100000001' }, { reason: '   ' }].map(patch => validateAssistedForm({ ...form, ...patch }, { scope: 'organization' }).success),
      seat: validateAssistedForm({ email: 'alex@example.com', organizationId: '507f1f77bcf86cd799439011', role: 'member', expiresAt: future, reason: 'Reviewed request', requestReference: 'CASE-123', verifiedChannel: 'verified_email' }, { scope: 'seat' }).success,
    }
  })
  expect(results).toEqual({ valid: true, invalid: Array(8).fill(false), seat: true })
})
