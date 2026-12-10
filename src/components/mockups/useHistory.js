import { useCallback, useState } from 'react'

const LIMIT = 60
const MERGE_MS = 800

/**
 * Undo/redo for a value. Changes sharing a `mergeKey` within a short time (a slider
 * being dragged, a word being typed) become one undo step.
 */
export function useHistory(initial) {
  const [state, setState] = useState({ past: [], present: initial, future: [], mergeKey: null, at: 0 })

  const set = useCallback((update, mergeKey = null) => {
    setState((current) => {
      const next = typeof update === 'function' ? update(current.present) : update
      if (next === current.present) return current
      const now = Date.now()
      const merge = mergeKey && mergeKey === current.mergeKey && now - current.at < MERGE_MS
      return {
        past: merge ? current.past : [...current.past, current.present].slice(-LIMIT),
        present: next,
        future: [],
        mergeKey,
        at: now,
      }
    })
  }, [])

  const undo = useCallback(() => {
    setState((current) => current.past.length
      ? { past: current.past.slice(0, -1), present: current.past.at(-1), future: [current.present, ...current.future], mergeKey: null, at: 0 }
      : current)
  }, [])

  const redo = useCallback(() => {
    setState((current) => current.future.length
      ? { past: [...current.past, current.present], present: current.future[0], future: current.future.slice(1), mergeKey: null, at: 0 }
      : current)
  }, [])

  return {
    present: state.present,
    set,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  }
}
