// One build runs at two addresses. On the address where the server also hands
// out the app (same address for app and API), calls use the short /api/v1 path.
// Anywhere else, such as the standalone Vercel site, the build keeps the API
// address it was built with. The list is exact: nothing is worked out from the
// address bar, and an entry that is not a plain https address is ignored.

export const RELATIVE_API_BASE = '/api/v1'

// Staging: the Cloud Run address that serves both the app and the API (backend #784).
// VITE_SAME_ORIGIN_API_ORIGINS replaces this list when it is set (comma-separated).
export const DEFAULT_SAME_ORIGIN_APPS = 'https://bookmysku-staging-ob4uzid57a-el.a.run.app'

function isExactHttpsOrigin(value) {
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(value)) return false
  try {
    return new URL(value).origin === value
  } catch {
    return false
  }
}

export function exactOrigins(list) {
  return String(list ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(isExactHttpsOrigin)
}

export function resolveApiBase({ pageOrigin, configuredBase, sameOriginApps }) {
  if (exactOrigins(sameOriginApps).includes(pageOrigin)) return RELATIVE_API_BASE
  return configuredBase || RELATIVE_API_BASE
}

/** True when API calls go to the address the page itself is on. */
export function sharesPageOrigin(apiBase, pageOrigin) {
  try {
    return new URL(apiBase, pageOrigin).origin === pageOrigin
  } catch {
    return false
  }
}
