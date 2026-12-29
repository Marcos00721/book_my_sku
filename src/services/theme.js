// Light is the default. Dark is a choice for the workspace, the admin console
// and the terms page (it has its own switch): sign-in, onboarding and the other
// public pages are always light. index.html holds the same path list so the
// right theme is in place before the first paint.
const DARK_ALLOWED = /^\/(app|admin|organizations|terms)(\/|$)/

export function isLightOnly(pathname) {
  return !DARK_ALLOWED.test(pathname)
}

/** The user's saved choice: 'dark' only when they picked it. */
export function savedTheme() {
  try {
    return localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function saveTheme(theme) {
  try {
    localStorage.setItem('theme', theme)
  } catch {
    /* Keep the theme usable without storage. */
  }
}

/** Put the right theme on the page for this address. */
export function applyTheme(pathname) {
  document.documentElement.classList.toggle(
    'dark',
    !isLightOnly(pathname) && savedTheme() === 'dark',
  )
}

/** Keep one screen light, whatever is saved. Returns the undo. */
export function forceLight() {
  document.documentElement.classList.remove('dark')
  return () => applyTheme(window.location.pathname)
}
