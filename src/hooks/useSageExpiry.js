import { useEffect, useState } from 'react'

export function useSageExpiry(expiresAt) {
  const [now, setNow] = useState(() => Date.now())
  const deadline = expiresAt ? Date.parse(expiresAt) : Infinity
  useEffect(() => {
    if (!Number.isFinite(deadline) || deadline <= now) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, deadline - Date.now() + 1)))
    return () => clearTimeout(timer)
  }, [deadline, now])
  return deadline <= now
}
