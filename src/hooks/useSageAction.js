import { useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import { sageError } from '../services/sage'

// Provider reads are explicit and never automatically retried. Writes retain one
// exact in-memory body and UUID until their outcome is known.
export function useSageAction({ idempotent = true } = {}) {
  const saved = useRef(null)
  const locked = useRef(false)
  const active = useRef(true)
  const controller = useRef(null)
  const [state, setState] = useState({ pending: false, uncertain: false, error: null })
  useEffect(() => {
    active.current = true
    return () => { active.current = false; controller.current?.abort(); saved.current = null }
  }, [])

  async function execute(intent) {
    if (locked.current) return null
    locked.current = true
    controller.current = new AbortController()
    setState({ pending: true, uncertain: false, error: null })
    try {
      const options = {
        signal: controller.current.signal,
        ...(intent.key ? { idempotencyKey: intent.key } : {}),
      }
      const result = intent.method === 'get'
        ? await api.get(intent.path, options)
        : await api.post(intent.path, intent.body, options)
      if (!result || !Object.hasOwn(result, 'data')) throw new Error('Invalid response')
      if (!active.current) return null
      saved.current = null
      setState({ pending: false, uncertain: false, error: null })
      return result.data
    } catch (cause) {
      if (!active.current) return null
      const error = sageError(cause)
      const uncertain = idempotent && (!error.status || error.status >= 500 || error.status === 429)
      if (saved.current && error.retryAfterMs) saved.current.retryAt = Date.now() + error.retryAfterMs
      if (!uncertain) saved.current = null
      setState({ pending: false, uncertain, error })
      return null
    } finally { locked.current = false }
  }
  function run(path, body, method = 'post') {
    if (locked.current || saved.current) return Promise.resolve(null)
    const intent = { path, method, body: structuredClone(body), ...(idempotent ? { key: crypto.randomUUID() } : {}) }
    saved.current = intent
    return execute(intent)
  }
  function retry() {
    if (!saved.current || locked.current) return Promise.resolve(null)
    if (saved.current.retryAt > Date.now()) return Promise.resolve(null)
    return execute(saved.current)
  }
  function reset() {
    if (locked.current || saved.current) return
    setState({ pending: false, uncertain: false, error: null })
  }
  return { ...state, run, retry, reset, blocked: state.pending || state.uncertain }
}
