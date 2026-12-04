import { useEffect } from 'react'
import { CheckCircle2, X } from 'lucide-react'

// Green "done" message. Disappears on its own after 5 seconds.
export function SuccessNotice({ message, onClose }) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onClose, 5000)
    return () => clearTimeout(timer)
  }, [message, onClose])

  if (!message) return null
  return <div className="project-success" role="status">
    <CheckCircle2 size={18} aria-hidden="true" />
    <span>{message}</span>
    <button type="button" onClick={onClose} aria-label="Dismiss message"><X size={16} aria-hidden="true" /></button>
  </div>
}
