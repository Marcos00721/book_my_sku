import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Settings } from 'lucide-react'
import { Button } from '../common/Button'
import '../../styles/settings-menu.css'

/** Topbar dropdown for workspace administration pages; the caller filters sections by permission. */
export function SettingsMenu({ sections, scope }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const trigger = useRef(null)
  const menu = useRef(null)
  const menuId = useId()
  const visible = sections.filter((section) => section.items.length)
  const current = visible.some((section) => section.items.some((item) => item.active))

  useEffect(() => {
    if (!open) return
    const items = menu.current?.querySelectorAll('[role="menuitem"]')
    const active = menu.current?.querySelector('[aria-current="page"]')
    ;(active || items?.[0])?.focus()
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  if (!visible.length) return null

  return (
    <div
      className="settings-menu"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <Button
        ref={trigger}
        variant="icon"
        className={`settings-menu-trigger ${current ? 'is-current' : ''}`}
        aria-label="Settings"
        title={open ? undefined : 'Settings'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <Settings size={19} aria-hidden="true" />
      </Button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          className="settings-menu-panel"
          role="menu"
          aria-label="Settings"
          onKeyDown={(event) => {
            const items = [...menu.current.querySelectorAll('[role="menuitem"]')]
            const index = items.indexOf(document.activeElement)
            let next
            if (event.key === 'ArrowDown') next = (index + 1) % items.length
            if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
            if (event.key === 'Home') next = 0
            if (event.key === 'End') next = items.length - 1
            if (next !== undefined) {
              event.preventDefault()
              items[next].focus()
            }
          }}
        >
          <div className="settings-menu-header" role="presentation">
            <span className="settings-menu-header-icon" aria-hidden="true"><Settings size={18} /></span>
            <span className="settings-menu-header-text">
              <strong>Settings</strong>
              <span>{scope}</span>
            </span>
          </div>
          {visible.map((section) => (
            <div className="settings-menu-section" role="group" aria-label={section.label} key={section.label}>
              <p className="settings-menu-section-label" role="presentation">{section.label}</p>
              {section.items.map(({ to, label, description, Icon, active }) => (
                <Link
                  key={to}
                  to={to}
                  role="menuitem"
                  tabIndex={-1}
                  className="settings-menu-item"
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  <span className="settings-menu-item-icon" aria-hidden="true"><Icon size={18} /></span>
                  <span className="settings-menu-item-text">
                    <strong>{label}</strong>
                    <span>{description}</span>
                  </span>
                  <ChevronRight className="settings-menu-item-arrow" size={16} aria-hidden="true" />
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
