import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_SAME_ORIGIN_APPS,
  exactOrigins,
  resolveApiBase,
  sharesPageOrigin,
} from '../src/services/apiOrigin.js'

const cloudRun = 'https://bookmysku-staging-ob4uzid57a-el.a.run.app'
const vercel = 'https://book-my-sku.vercel.app'
const builtWith = 'https://bookmysku-staging-647834327133.asia-south1.run.app/api/v1'
const base = (pageOrigin, sameOriginApps = DEFAULT_SAME_ORIGIN_APPS, configuredBase = builtWith) =>
  resolveApiBase({ pageOrigin, configuredBase, sameOriginApps })

test('one build uses the short path on the Cloud Run address and its own API address elsewhere', () => {
  assert.equal(base(cloudRun), '/api/v1')
  assert.equal(base(vercel), builtWith)
  assert.equal(base('http://127.0.0.1:5173'), builtWith)
  assert.equal(base(vercel, DEFAULT_SAME_ORIGIN_APPS, ''), '/api/v1')
})

test('only the exact listed address counts', () => {
  for (const other of [
    'http://bookmysku-staging-ob4uzid57a-el.a.run.app',
    'https://bookmysku-staging-ob4uzid57a-el.a.run.app:8443',
    'https://bookmysku-staging-647834327133.asia-south1.run.app',
    'https://bookmysku-staging-ob4uzid57a-el.a.run.app.evil.example',
    'https://evil.example',
    'null',
  ])
    assert.equal(base(other), builtWith, other)
})

test('the list can be replaced or switched off, and bad entries are ignored', () => {
  assert.equal(base(cloudRun, ''), builtWith)
  assert.equal(base('https://app.example.com', ' https://app.example.com , https://b.example.com'), '/api/v1')
  assert.deepEqual(
    exactOrigins('https://a.example.com/, http://a.example.com, https://*.example.com, a.example.com, https://a.example.com/path, https://ok.example.com'),
    ['https://ok.example.com'],
  )
  assert.equal(base('https://a.example.com', 'https://a.example.com/'), builtWith)
})

test('Outlook sign-in is offered only where the API is on the page address', () => {
  assert.equal(sharesPageOrigin('/api/v1', cloudRun), true)
  assert.equal(sharesPageOrigin(base(cloudRun), cloudRun), true)
  assert.equal(sharesPageOrigin(base(vercel), vercel), false)
  assert.equal(sharesPageOrigin('/api/v1', 'http://127.0.0.1:5174'), true)
  assert.equal(sharesPageOrigin('not a url', 'also not'), false)
})
