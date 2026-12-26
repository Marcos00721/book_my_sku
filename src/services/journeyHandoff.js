// The last journey answer, kept in memory for a few seconds. Signing in asks
// the server for the journey and then opens the setup (or application) screen,
// which used to ask the very same question again. The next screen takes this
// answer instead. It is never stored in the browser, a page reload starts
// empty, and it is dropped as soon as the signed-in person changes.
const HANDOFF_MS = 10000

let handoff = null

export function rememberJourney(data) {
  handoff = data?.actorId ? { data, at: Date.now() } : null
}

export function recentJourney() {
  if (!handoff) return null
  const age = Date.now() - handoff.at
  if (age < 0 || age > HANDOFF_MS) {
    handoff = null
    return null
  }
  return handoff.data
}

export function forgetJourney() {
  handoff = null
}
