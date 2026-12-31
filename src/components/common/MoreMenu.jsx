import { useEffect, useId, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'

/**
 * The less-used actions of a card, behind one "More" button.
 *   items  [{ label, icon, onClick, disabled, danger }] (empty entries are left out)
 */
export function MoreMenu({ items, label = 'More', name }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const button = useRef(null)
  const menuId = useId()
  const choices = items.filter(Boolean)

  useEffect(() => {
    if (!open) return undefined
    box.current.querySelector('[role="menuitem"]:not(:disabled)')?.focus()
    const outside = event => { if (!box.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  if (!choices.length) return null

  function onKeyDown(event) {
    if (!open) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      setOpen(false)
      button.current.focus()
      return
    }
    if (event.key === 'Tab') return setOpen(false)
    const entries = [...box.current.querySelectorAll('[role="menuitem"]:not(:disabled)')]
    const at = entries.indexOf(document.activeElement)
    const next = { ArrowDown: (at + 1) % entries.length, ArrowUp: (at - 1 + entries.length) % entries.length, Home: 0, End: entries.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    entries[next]?.focus()
  }

  return <div className="more-menu" ref={box} onKeyDown={onKeyDown}>
    <button ref={button} type="button" className="more-menu-button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      aria-label={name ? `${label}: ${name}` : undefined} onClick={() => setOpen(value => !value)}>
      <MoreHorizontal size={17} aria-hidden="true" />{label}
    </button>
    {open && <div className="more-menu-list" role="menu" id={menuId} aria-label={name ? `${label}: ${name}` : label}>
      {choices.map(({ label: text, icon: Icon, onClick, disabled, danger }) => <button key={text} type="button" role="menuitem" tabIndex={-1}
        className={danger ? 'is-danger' : undefined} disabled={disabled}
        onClick={() => { setOpen(false); button.current.focus(); onClick() }}>
        {Icon && <Icon size={16} aria-hidden="true" />}{text}
      </button>)}
    </div>}
  </div>
}
