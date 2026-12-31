import { useCallback, useEffect, useRef, useState } from 'react'
import { queryPath, readData } from '../services/workspace'
import { useDebouncedValue } from './useDebouncedValue'

export const SEARCH_MIN = 2
const EMPTY = { query: '', groups: [], unavailable: [], error: null }

/**
 * Records that match what is typed. One request per pause in typing; a newer text cancels
 * the older request. The last answer stays while the next one loads, so the list never blinks.
 *   enabled  false when the person may not open any searchable record
 */
export function useGlobalSearch(base, text, enabled = true) {
  const typed = text.trim().slice(0, 80)
  const wanted = enabled && typed.length >= SEARCH_MIN ? typed : ''
  const query = useDebouncedValue(wanted, 250)
  const [answer, setAnswer] = useState(EMPTY)
  const [attempt, setAttempt] = useState(0)
  // Lives as long as the open search window: deleting a letter needs no new request.
  const answers = useRef(new Map())

  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    const known = answers.current.get(query)
    const read = known
      ? Promise.resolve(known)
      : readData(queryPath(`${base}/search`, { q: query }), { signal: controller.signal })
    read.then(
      (data) => {
        if (controller.signal.aborted) return
        const { groups = [], unavailable = [] } = data
        // An incomplete answer is asked again next time.
        if (!unavailable.length) answers.current.set(query, data)
        setAnswer({ query, groups, unavailable, error: null })
      },
      (error) => { if (!controller.signal.aborted) setAnswer({ ...EMPTY, query, error }) },
    )
    return () => controller.abort()
  }, [base, query, attempt])

  const retry = useCallback(() => {
    setAnswer(EMPTY)
    setAttempt((value) => value + 1)
  }, [])

  if (!wanted) return { ...EMPTY, loading: false, retry }
  return { ...answer, loading: answer.query !== wanted, retry }
}
