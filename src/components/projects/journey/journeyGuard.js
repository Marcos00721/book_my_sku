import { createContext, useContext, useEffect } from 'react'

// Lets a step say "I have changes that aren't saved yet", so moving to another
// step asks first instead of silently dropping the user's work.
export const JourneyGuardContext = createContext(() => {})

export function useUnsavedChanges(dirty) {
  const mark = useContext(JourneyGuardContext)
  useEffect(() => {
    mark(Boolean(dirty))
    return () => mark(false)
  }, [dirty, mark])
}
