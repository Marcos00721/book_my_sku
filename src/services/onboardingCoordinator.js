// Saves and finishes the company details for one signed-in person. request
// returns response.data; withLock must serialize this actor across tabs (e.g.
// navigator.locks). No payment is started here: Checkout has its own consent.
// The server refuses any change once the details are complete or locked.
export function createOnboardingCoordinator({
  actorId,
  currentActorId,
  request,
  withLock,
  refreshPermissions,
}) {
  if (!withLock)
    throw new Error('An account-scoped tab coordinator is required')
  let setup,
    draft = {},
    generation = 0,
    queue = Promise.resolve(),
    sealed = false,
    // The exact body of a Finish whose answer never arrived. The server
    // recognizes a repeat by its revision and fields, so it is sent again
    // unchanged and nothing else is written until it is answered.
    uncertainFinish,
    finishInFlight
  const MESSAGES = {
    SETUP_CHANGED:
      'Your company details changed or completion could not be confirmed. Review the latest version and retry.',
    FINISH_STATUS_REQUIRED:
      'We could not confirm that your details were saved. Try again.',
    FINISH_RATE_LIMITED:
      'Too many tries in a short time. Wait a moment, then try again.',
  }
  const failure = (code, details = {}, message = MESSAGES[code]) =>
    Object.assign(new Error(message || code), { code, ...details })
  const unanswered = () => {
    if (uncertainFinish) throw failure('FINISH_STATUS_REQUIRED')
  }
  const check = () => {
    if (currentActorId() !== actorId) throw failure('ACCOUNT_CHANGED')
  }
  async function call(method, path, body) {
    check()
    const result = await request(method, path, body)
    check()
    return result
  }
  const serial = (fn) => {
    const run = queue.then(() => withLock(`bookmysku:setup:${actorId}`, fn))
    queue = run.catch(() => {})
    return run
  }
  const matches = (record, patch) =>
    Object.entries(patch).every(([key, value]) =>
      key === 'address'
        ? Object.entries(value).every(
            ([k, v]) => (record.address?.[k] ?? '') === v,
          )
        : (record[key] ?? '') === value,
    )
  async function reconcile(error, patch, revision) {
    // Conflicts need user review, never an automatic rebase of unsaved fields.
    if (error.status && error.status < 500) throw error
    const current = await call('GET', '/onboarding/setup')
    if (
      matches(current, patch) &&
      [revision, revision + 1].includes(current.revision)
    ) {
      setup = current
      return current
    }
    throw failure('SETUP_CHANGED', {
      server: current,
      pending: structuredClone(draft),
    })
  }
  async function transition(path) {
    try {
      await call('POST', path, {})
    } catch (error) {
      if (error.status && error.status < 500) throw error
      // A lost provider/provisioning acknowledgment is resolved by status;
      // never invent a new operation or retry the mutation in a loop.
    }
    return call('GET', '/onboarding/journey')
  }
  // A server that does not have the one-request Finish yet answers "route not
  // found". Nothing was saved, so the older three steps are used instead:
  // save, complete, then read the journey. Remove once every server has it.
  async function finishInSteps() {
    await flush()
    if (!setup.complete) {
      const revision = setup.revision
      try {
        setup = await call('POST', '/onboarding/setup/complete', {
          expectedRevision: revision,
        })
      } catch (error) {
        if (error.status && error.status < 500) throw error
        const current = await call('GET', '/onboarding/setup')
        if (!current.complete)
          throw failure('SETUP_CHANGED', {
            server: current,
            pending: structuredClone(draft),
          })
        setup = current
      }
    }
    return { setup, journey: await call('GET', '/onboarding/journey') }
  }
  async function flush() {
    check()
    setup ??= await call('GET', '/onboarding/setup')
    for (let n = 0; n < 5; n++) {
      const patch = structuredClone(draft),
        version = generation
      if (!Object.keys(patch).length || matches(setup, patch)) {
        draft = {}
        return setup
      }
      if (setup.complete || setup.locked)
        throw failure('SETUP_COMPLETED')
      const revision = setup.revision
      try {
        setup = await call('PATCH', '/onboarding/setup', {
          ...patch,
          expectedRevision: revision,
        })
      } catch (error) {
        await reconcile(error, patch, revision)
      }
      if (version === generation) {
        draft = {}
        return setup
      }
      // A newer local edit arrived during save. Retain it and serialize another save.
    }
    throw failure('EDITS_IN_PROGRESS')
  }
  return {
    edit(patch) {
      check()
      unanswered()
      if (sealed || setup?.complete || setup?.locked)
        throw failure('SETUP_COMPLETED')
      draft = {
        ...draft,
        ...structuredClone(patch),
        ...(patch.address
          ? { address: { ...draft.address, ...structuredClone(patch.address) } }
          : {}),
      }
      generation++
    },
    pending: () => structuredClone(draft),
    load: () =>
      serial(async () => {
        // A refresh must not silently rebase an unsaved form onto another
        // tab's newer revision. The caller can present both copies.
        unanswered()
        if (Object.keys(draft).length)
          throw failure('UNSAVED_EDITS', {
            pending: structuredClone(draft),
          })
        setup = await call('GET', '/onboarding/setup')
        return setup
      }),
    save: () =>
      serial(() => {
        unanswered()
        return flush()
      }),
    // One request: the last edits and the revision they were made on. The
    // server saves them, completes the setup when nothing is missing and
    // answers with the saved setup and the next journey, so nothing is read
    // again afterwards. Two quick clicks share the same request.
    finish: () => {
      if (finishInFlight) return finishInFlight
      const run = serial(async () => {
        check()
        setup ??= await call('GET', '/onboarding/setup')
        const input = uncertainFinish ?? {
          ...structuredClone(draft),
          expectedRevision: setup.revision,
        }
        sealed = true
        let result
        try {
          result = await call('POST', '/onboarding/setup/finish', input)
        } catch (error) {
          sealed = Boolean(setup.complete || setup.locked)
          if (error.code === 'ACCOUNT_CHANGED') throw error
          if (error.status === 404 && error.code === 'NOT_FOUND') {
            uncertainFinish = undefined
            result = await finishInSteps()
          } else if (
            error.status &&
            error.status < 500 &&
            ![408, 429].includes(error.status)
          ) {
            // A clear refusal: nothing was saved, so the fields may change.
            uncertainFinish = undefined
            throw error
          } else {
            // No answer, a timeout or a rate limit: the save may have
            // happened. Keep the same revision and fields for the next try.
            uncertainFinish = input
            sealed = true
            throw failure(
              'FINISH_STATUS_REQUIRED',
              {
                pending: structuredClone(draft),
                status: error.status,
                retryAfterMs: error.retryAfterMs || 0,
              },
              error.status === 429 ? MESSAGES.FINISH_RATE_LIMITED : undefined,
            )
          }
        }
        uncertainFinish = undefined
        setup = result.setup
        draft = {}
        sealed = Boolean(setup.complete || setup.locked)
        let state = result.journey
        if (!setup.complete) return state
        // Older accounts (card first, then Start) still take their own next
        // step here. A subscription account needs nothing more: its workspace
        // is prepared and opened by the server.
        const subscriptionCheckout = state.billing?.flowVersion != null
          ? state.billing.flowVersion === 4
          : state.offer?.checkoutMode === 'subscription'
        if (!subscriptionCheckout) {
          if (state.nextAction === 'prepare_workspace')
            state = await transition('/onboarding/setup/prepare')
          if (state.nextAction === 'refresh_billing')
            state = await transition(
              `/applications/${state.application.id}/billing/refresh`,
            )
          if (state.nextAction === 'activate_workspace')
            state = await transition('/onboarding/activate')
        }
        if (['open_workspace', 'choose_workspace'].includes(state.nextAction)) {
          const workspaces = await call('GET', '/organizations')
          check()
          await refreshPermissions(workspaces)
          check()
        }
        return state
      })
      finishInFlight = run.finally(() => {
        finishInFlight = undefined
      })
      return finishInFlight
    },
  }
}
