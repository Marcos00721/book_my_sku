import { useCallback, useEffect, useRef, useState } from 'react'
import { useResource } from './useResource'
import { readData, readWithRetry } from '../services/workspace'
import { recentJourney, rememberJourney } from '../services/journeyHandoff'

// The journey read can be slow or drop on its first try. Ask once more before
// showing an error, so the person does not have to reload the page.
function readJourney(path, options) {
  return readWithRetry(() => readData(path, options), options?.signal)
}

const waiting = new Set([
  'await_review',
  'await_offer',
  'wait_platform',
  'wait_billing',
  'wait_provisioning',
  'wait_registration',
  'refresh_billing',
])

// The server's own short waits: a platform check, a workspace being prepared
// or opened, a payment being confirmed. They usually end in seconds, so the
// page looks again soon (about 3s, 6s, 12s… up to five minutes apart) and for
// about eleven minutes, instead of making the user press a button. The other
// waits (a review, an offer) take longer and keep the one-minute start.
const quick = new Set(['wait_platform', 'wait_provisioning', 'wait_billing'])
function pollPlan(nextAction) {
  return quick.has(nextAction)
    ? { base: 3000, jitter: 1000, budget: 8 }
    : { base: 60000, jitter: 3000, budget: 6 }
}

export function useJourneyStatus() {
  // The screen before this one may have just read the journey: start from it.
  const [handedOver] = useState(recentJourney)
  const resource = useResource('/onboarding/journey', {
    retainDataOnError: true,
    load: readJourney,
    initialData: handedOver,
  })
  const [polls, setPolls] = useState({ key: null, count: 0 })
  const [manualRun, setManualRun] = useState(0)
  // Another tab of the same account is doing the checks; this one is not.
  const [checkedElsewhere, setCheckedElsewhere] = useState(false)
  const activeLock = useRef(Promise.resolve())
  const latest = useRef(null)
  useEffect(() => {
    latest.current = resource.data
    // Only a fresh answer is kept for the next screen; a handed-over one keeps
    // its own age, so it cannot be passed along again and again.
    if (resource.data && resource.data !== handedOver)
      rememberJourney(resource.data)
  }, [resource.data, handedOver])
  const actorId = resource.data?.actorId
  const shouldPoll = waiting.has(resource.data?.nextAction)
  const { base, jitter, budget } = pollPlan(resource.data?.nextAction)
  const pollingKey = [
    resource.data?.actorId,
    resource.data?.nextAction,
    resource.data?.billing?.status,
    resource.data?.provisioning?.status,
    manualRun,
  ].join(':')
  const attempts = polls.key === pollingKey ? polls.count : 0
  const refresh = resource.reload
  const reload = useCallback(() => {
    setManualRun((value) => value + 1)
    refresh()
  }, [refresh])
  useEffect(() => {
    if (!actorId || !shouldPoll || !navigator.locks) return
    let timer
    let canceled = false
    let release
    // A new response can arrive before the previous lock callback has released.
    // Finish that callback before trying ifAvailable again in this same tab.
    const lockRun = activeLock.current
      .catch(() => {})
      .then(() => {
        if (canceled) return
        return navigator.locks.request(
          `bookmysku:journey:${actorId}`,
          { ifAvailable: true },
          async (lock) => {
            if (canceled) return
            setCheckedElsewhere(!lock)
            if (!lock) return
            // Keep ownership across responses. Reacquiring on every render can
            // lose the same tab's lock and silently stop the remaining checks.
            for (let count = 0; count < budget && !canceled;) {
              const due =
                Date.now() +
                Math.min(300000, base * 2 ** count) +
                Math.random() * jitter
              while (!canceled) {
                // The server's time is respected when it is later. One
                // exception: while a workspace is being prepared an older
                // server names the end of the worker's slot (up to two
                // minutes), but the work usually ends in seconds. Checking is
                // only a read, so the short steps are kept there.
                const suggested =
                  latest.current?.nextAction === 'wait_provisioning'
                    ? NaN
                    : Date.parse(latest.current?.retryAfter || '')
                const remaining =
                  Math.max(due, Number.isFinite(suggested) ? suggested : 0) -
                  Date.now()
                if (remaining <= 0) break
                await new Promise((resolve) => {
                  release = resolve
                  timer = setTimeout(resolve, remaining)
                })
              }
              if (!canceled && document.visibilityState === 'visible') {
                count++
                setPolls({ key: pollingKey, count })
                refresh()
              }
            }
          },
        )
      })
    activeLock.current = lockRun
    void lockRun.catch(() => {})
    return () => {
      canceled = true
      clearTimeout(timer)
      release?.()
    }
  }, [actorId, shouldPoll, base, jitter, budget, refresh, pollingKey])
  const pollingExhausted = shouldPoll && attempts >= budget
  return {
    ...resource,
    reload,
    pollingExhausted,
    // True while this tab looks again by itself, so no button is needed.
    checking:
      shouldPoll &&
      !pollingExhausted &&
      !checkedElsewhere &&
      !resource.error &&
      Boolean(navigator.locks),
  }
}
