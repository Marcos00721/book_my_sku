import { useEffect, useState } from 'react'
import { createNoteImageStore } from '../services/noteImages'

/**
 * Pictures for one client's notes (upload and show). Pass the client's files path, or null when the
 * client isn't saved yet. The pictures are freed when the screen closes.
 */
export function useNoteImages(filesPath) {
  const [entry, setEntry] = useState(() => (filesPath ? { path: filesPath, store: createNoteImageStore(filesPath) } : null))
  let current = entry
  if ((entry?.path || null) !== (filesPath || null)) {
    current = filesPath ? { path: filesPath, store: createNoteImageStore(filesPath) } : null
    setEntry(current)
  }
  const store = current?.store || null
  useEffect(() => {
    store?.retain()
    return () => store?.release()
  }, [store])
  return store
}
