import axios from 'axios'
import { DEFAULT_SAME_ORIGIN_APPS, resolveApiBase, sharesPageOrigin } from './apiOrigin'

// Short /api/v1 on the address that serves app and API together; the build's own
// API address everywhere else (see apiOrigin.js).
export const apiBase = resolveApiBase({
  pageOrigin: window.location.origin,
  configuredBase: import.meta.env.VITE_API_BASE_URL,
  sameOriginApps: import.meta.env.VITE_SAME_ORIGIN_API_ORIGINS ?? DEFAULT_SAME_ORIGIN_APPS,
})
export const apiSharesPageOrigin = sharesPageOrigin(apiBase, window.location.origin)

const client = axios.create({
  baseURL: apiBase,
  allowAbsoluteUrls: false,
  timeout: 30000,
  withCredentials: false,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
})
let tokenProvider = () => null
let refreshTokenProvider

export function setAccessTokenProvider(provider, refreshProvider) {
  tokenProvider = provider
  refreshTokenProvider = refreshProvider
}

client.interceptors.response.use(undefined, async (error) => {
  const config = error.config
  if (
    error.response?.status !== 401 ||
    !config?.headers?.get('Authorization') ||
    config.authRetried ||
    !refreshTokenProvider
  )
    throw error
  const token = await refreshTokenProvider()
  // Replay a write only when it carries its original operation key, or when the
  // server refused the sign-in itself: that check runs before the request is
  // handled, so nothing was saved and sending the same body again is safe.
  const refusedAtSignIn = error.response.data?.error?.code === 'UNAUTHENTICATED'
  const canRetry =
    config.method === 'get' ||
    config.headers.has('Idempotency-Key') ||
    refusedAtSignIn
  if (!token || !canRetry) throw error
  config.authRetried = true
  config.headers.set('Authorization', `Bearer ${token}`)
  return client.request(config)
})

export class ApiError extends Error {
  constructor(
    message,
    {
      status = 0,
      code = 'NETWORK_ERROR',
      requestId,
      fields = [],
      retryAfterMs = 0,
    } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.requestId = requestId
    this.fields = fields
    this.retryAfterMs = retryAfterMs
  }
}

// Preserve the original file bytes and the exact media type for private catalog
// uploads. The caller retains the asset reservation and bytes for an explicit retry.
export async function uploadBytes(path, bytes, type, signal, onProgress) {
  const headers = await authHeaders({})
  headers.set('Content-Type', type)
  return client
    .put(path, bytes, {
      headers,
      signal,
      transformRequest: [(data) => data],
      onUploadProgress: (event) => {
        if (!onProgress || !event.total) return
        onProgress(Math.round((event.loaded / event.total) * 100))
      },
    })
    .then(readResponse)
    .catch(handleError)
}

// A raw file upload (not JSON) with its own description headers, e.g. a client file.
// Large files on slow connections need longer than the usual 30 seconds.
export async function postBytes(path, bytes, { headers: extra = {}, idempotencyKey, signal, onProgress, timeout = 300000 } = {}) {
  const headers = await authHeaders({ idempotencyKey })
  for (const [name, value] of Object.entries(extra)) headers.set(name, value)
  return client
    .post(path, bytes, {
      headers,
      signal,
      timeout,
      transformRequest: [(data) => data],
      onUploadProgress: (event) => {
        if (!onProgress || !event.total) return
        onProgress(Math.round((event.loaded / event.total) * 100))
      },
    })
    .then((response) => ({ status: response.status, body: readResponse(response) }))
    .catch(handleError)
}

// Authenticated binary download (e.g. a quote PDF). Tokens stay in headers,
// never in the URL. Returns the file as a Blob.
export async function downloadBytes(path, signal) {
  const headers = await authHeaders({})
  headers.set('Accept', 'application/pdf, application/octet-stream')
  return client
    .get(path, { headers, signal, responseType: 'blob' })
    .then((response) => response.data)
    .catch(handleError)
}

// Headerless calls still send JSON headers, but never an Authorization header.
function jsonHeaders({ headers, idempotencyKey } = {}) {
  const result = new axios.AxiosHeaders(headers)
  result.delete('Authorization')
  if (idempotencyKey) result.set('Idempotency-Key', idempotencyKey)
  return result
}

async function authHeaders(options) {
  const token = await tokenProvider()
  if (!token)
    throw new ApiError('An access token is required.', {
      status: 401,
      code: 'UNAUTHENTICATED',
    })
  const headers = jsonHeaders(options)
  headers.set('Authorization', `Bearer ${token}`)
  return headers
}

function readResponse(response) {
  if (response.status === 204) return null
  if (response.data == null || typeof response.data === 'string') {
    throw new ApiError('The server returned an unexpected response.', {
      status: 502,
      code: 'INVALID_RESPONSE',
      requestId: response.headers.get('X-Request-Id'),
    })
  }
  return response.data
}

function handleError(error) {
  if (error instanceof ApiError || axios.isCancel(error)) throw error
  if (error.response) {
    const { status, data, headers } = error.response
    if (
      data?.error?.code === 'ADMIN_MFA_REQUIRED' &&
      error.config?.url !== '/admin/me'
    ) {
      window.dispatchEvent(new Event('platform-mfa-required'))
    }
    if (
      [403, 404].includes(status) &&
      !/\/(permissions|access)(\?|$)/.test(error.config?.url || '')
    ) {
      window.dispatchEvent(new Event('workspace-access-changed'))
    }
    const retryAfter = headers.get('Retry-After')
    const retryAfterMs = retryAfter
      ? /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Math.max(0, Date.parse(retryAfter) - Date.now())
      : 0
    throw new ApiError(
      data?.error?.message ||
        'The request could not be completed. Please try again.',
      {
        status,
        code: data?.error?.code || 'REQUEST_FAILED',
        requestId: headers.get('X-Request-Id') || data?.error?.requestId,
        fields: Array.isArray(data?.error?.fields) ? data.error.fields : [],
        retryAfterMs: Number.isFinite(retryAfterMs) ? retryAfterMs : 0,
      },
    )
  }
  throw new ApiError(
    'The connection was interrupted. Please retry your request.',
  )
}

// Each method calls Axios directly. URLs are relative to VITE_API_BASE_URL.
export const api = {
  async get(url, options = {}) {
    return client
      .get(url, {
        headers: await authHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  async post(url, payload, options = {}) {
    return client
      .post(url, payload, {
        headers: await authHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  async put(url, payload, options = {}) {
    return client
      .put(url, payload, {
        headers: await authHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  async patch(url, payload, options = {}) {
    return client
      .patch(url, payload, {
        headers: await authHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  async delete(url, payload, options = {}) {
    return client
      .delete(url, {
        data: payload,
        headers: await authHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
}

// A client's quote link: the link's secret goes in the Authorization header, never in the
// address, and no staff sign-in is sent (backend docs project-ux-api.md).
function quoteLinkHeaders(token) {
  const headers = jsonHeaders()
  headers.set('Authorization', `Quote ${token}`)
  return headers
}

export const quoteLinkApi = {
  get(url, token, options = {}) {
    return client
      // authRetried: a 401 here must never be retried with the staff sign-in.
      .get(url, { headers: quoteLinkHeaders(token), signal: options.signal, authRetried: true })
      .then(readResponse)
      .catch(handleError)
  },
  post(url, payload, token, options = {}) {
    return client
      .post(url, payload, { headers: quoteLinkHeaders(token), signal: options.signal, authRetried: true })
      .then(readResponse)
      .catch(handleError)
  },
}

export const headerlessApi = {
  get(url, options = {}) {
    return client
      .get(url, {
        headers: jsonHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  post(url, payload, options = {}) {
    return client
      .post(url, payload, {
        headers: jsonHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  put(url, payload, options = {}) {
    return client
      .put(url, payload, {
        headers: jsonHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  patch(url, payload, options = {}) {
    return client
      .patch(url, payload, {
        headers: jsonHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
  delete(url, payload, options = {}) {
    return client
      .delete(url, {
        data: payload,
        headers: jsonHeaders(options),
        signal: options.signal,
      })
      .then(readResponse)
      .catch(handleError)
  },
}
