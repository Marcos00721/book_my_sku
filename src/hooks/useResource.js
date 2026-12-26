import { useCallback, useEffect, useRef, useState } from 'react'
import { readData } from '../services/workspace'

// initialData: an answer the caller already has for this path. It is shown at
// once and the first request is skipped; reload() still asks the server.
export function useResource(path, { retainDataOnError = false, load = readData, initialData = null } = {}) {
  const activeRequest = useRef(null)
  const [version, setVersion] = useState(0)
  const [seededPath] = useState(() => (initialData && path ? path : null))
  const [state, setState] = useState(() =>
    seededPath
      ? { path: seededPath, data: initialData, error: null, loading: false }
      : { path: null, data: null, error: null, loading: true },
  )
  const reload = useCallback(() => setVersion((value) => value + 1), [])
  const accept = useCallback(
    (data) => {
      activeRequest.current?.abort()
      setState({ path, data, error: null, loading: false })
    },
    [path],
  )
  useEffect(() => {
    if (!path) return
    // Already answered by the caller: nothing to fetch until a reload.
    if (version === 0 && path === seededPath) return
    const controller = new AbortController()
    activeRequest.current = controller
    load(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setState({ path, data, loading: false, error: null })
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState((previous) => ({
            path,
            data:
              retainDataOnError &&
              previous.path === path &&
              ![401, 403].includes(error.status)
                ? previous.data
                : null,
            loading: false,
            error,
          }))
      })
    return () => controller.abort()
  }, [path, version, retainDataOnError, load, seededPath])
  // A changed URL never exposes data from the previous organization or filter.
  return {
    ...(!path
      ? { data: null, error: null, loading: false }
      : state.path === path
        ? state
        : { data: null, error: null, loading: Boolean(path) }),
    reload,
    accept,
  }
}
