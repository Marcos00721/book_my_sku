// Local stand-ins for the two public addresses, so one build can be checked at both
// in a real browser without touching the live sites.
//  - "Vercel": serves the built app the way the Vercel site does (static files, and
//    every other path answers index.html, as vercel.json says).
//  - "Cloud Run": Express + helmet() + the backend's own staging-frontend handler
//    (bookMySKU src/http/staging-frontend.js, #784), fetching from the Vercel stand-in.
//    The page therefore gets the same security headers the server will send.
// Usage: see README.md in this folder.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const need = (name) => {
  if (!process.env[name]) throw new Error(`Set ${name} (see tests/two-origins/README.md)`)
  return path.resolve(process.env[name])
}
const backend = need('BACKEND_DIR')
const dist = need('DIST_DIR')
const tlsDir = need('TLS_DIR')
const logDir = need('LOG_DIR')
export const CLOUD_RUN_HOST = 'bookmysku-staging-ob4uzid57a-el.a.run.app'
// The test build's sign-in server (playwright.config.js); the real one is the Supabase project.
const AUTH_ORIGIN = 'https://registration-test.supabase.co'
const PORTS = { vercelHttp: 5601, vercelHttps: 5602, cloudRunHttps: 5603 }

const fromBackend = createRequire(path.join(backend, 'package.json'))
const express = fromBackend('express')
const helmet = fromBackend('helmet')
const load = (file) => import(pathToFileURL(path.join(backend, file)).href)
const { createStagingFrontend, stagingFrontendUpstream } = await load('src/http/staging-frontend.js')
const { AppError } = await load('src/shared/errors.js')

const tls = { key: fs.readFileSync(path.join(tlsDir, 'key.pem')), cert: fs.readFileSync(path.join(tlsDir, 'cert.pem')) }
const log = (name, entry) => {
  fs.mkdirSync(logDir, { recursive: true })
  fs.appendFileSync(path.join(logDir, name), JSON.stringify(entry) + '\n')
}

// ---------- Vercel stand-in: content types and cache header copied from the live site ----------
const vercelTypes = {
  html: 'text/html; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  woff2: 'font/woff2',
}
function vercel(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  res.setHeader('x-harness', 'vercel')
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Method Not Allowed')
    return log('vercel.jsonl', { method: req.method, path: pathname, status: 405 })
  }
  let file = path.join(dist, pathname)
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
    file = path.join(dist, 'index.html')
  const type = vercelTypes[path.extname(file).slice(1)] || 'application/octet-stream'
  const body = fs.readFileSync(file)
  res.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Access-Control-Allow-Origin': '*',
    ETag: `"${crypto.createHash('md5').update(body).digest('hex')}"`,
    'Content-Length': body.length,
  })
  res.end(req.method === 'HEAD' ? undefined : body)
  log('vercel.jsonl', { method: req.method, path: pathname, status: 200, type, served: path.relative(dist, file).replaceAll('\\', '/') })
}
http.createServer(vercel).listen(PORTS.vercelHttp, '127.0.0.1')
https.createServer(tls, vercel).listen(PORTS.vercelHttps, '127.0.0.1')

// ---------- Cloud Run stand-in ----------
const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use((req, res, next) => {
  req.id = crypto.randomUUID()
  req.log = { error: (...args) => log('cloudrun-errors.jsonl', { args }) }
  res.setHeader('x-harness', 'cloudrun')
  // Measurement only: the policy goes out as the backend writes it, plus an address
  // where the browser reports what it blocked. Nothing is allowed that wasn't.
  const setHeader = res.setHeader.bind(res)
  res.setHeader = (name, value) =>
    setHeader(name, String(name).toLowerCase() === 'content-security-policy' ? `${value};report-uri /__csp` : value)
  res.on('finish', () =>
    log('cloudrun.jsonl', {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      type: res.getHeader('content-type'),
      cache: res.getHeader('cache-control'),
      csp: res.getHeader('content-security-policy'),
    }))
  next()
})
app.use(helmet())
app.post('/__csp', express.json({ type: () => true }), (req, res) => {
  const report = req.body?.['csp-report'] ?? req.body ?? {}
  const local = (value) => String(value ?? '').replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]
  log('csp.jsonl', {
    page: local(report['document-uri']),
    directive: report['effective-directive'] ?? report['violated-directive'],
    blocked: String(report['blocked-uri'] ?? '').split(/[?#]/)[0],
    source: local(report['source-file']),
  })
  res.status(204).end()
})
app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')))
app.use(
  createStagingFrontend(
    { upstream: stagingFrontendUpstream, host: CLOUD_RUN_HOST, authOrigin: AUTH_ORIGIN },
    { fetcher: (url, init) => fetch(String(url).replace(stagingFrontendUpstream, `http://127.0.0.1:${PORTS.vercelHttp}`), init) },
  ),
)
app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')))
// Express knows an error handler by its four arguments.
app.use((error, _req, res, _next) =>
  res.status(error.status || 500).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }))
https.createServer(tls, app).listen(PORTS.cloudRunHttps, '127.0.0.1', () => console.log('two-origin harness ready', PORTS))
