import { useState } from 'react'

// A wide table needs sideways scrolling on a phone, so a list that was never switched opens as cards there.
export function screenDefaultView() {
  try { return window.matchMedia('(max-width: 640px)').matches ? 'cards' : 'table' }
  catch { return 'table' }
}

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
