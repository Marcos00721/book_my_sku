import { useState } from 'react'

export function useListView(storageKey, defaultView = 'table') {
  const [view, setView] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      return saved === 'table' || saved === 'cards' ? saved : defaultView
    } catch { return defaultView }
  })

  function changeView(value) {
    setView(value)
    try { localStorage.setItem(storageKey, value) }
    catch { /* Switching still works when browser storage is unavailable. */ }
  }

  return [view, changeView]
}
