// Light is the default theme. A saved dark choice is applied before the first
// paint, in the workspace and admin console only: sign-in, onboarding and public
// pages are always light. Keep this path list the same as src/services/theme.js.
// This is a file of its own, not a script written inside index.html, so the page
// works where inline scripts are blocked.
;(function () {
  var t
  try {
    t = localStorage.getItem('theme')
  } catch {
    /* Storage may be unavailable. */
  }
  var darkAllowed = /^\/(app|admin|organizations)(\/|$)/.test(location.pathname)
  if (t === 'dark' && darkAllowed) {
    document.documentElement.classList.add('dark')
  }
})()
