import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, ChevronDown, Maximize2, Minimize2, Minus, X } from 'lucide-react'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { identityKey, identityLabel } from '../../hooks/useSendingIdentities'
import { addChips, RECIPIENT_FIELDS } from './recipients'
import '../../styles/mail.css'

/**
 * The window every email is written in, Gmail-style: docked bottom-right, it can be
 * minimised or made full screen, and the page stays usable behind it.
 *   note            one sentence for screen readers on what the buttons do
 *   locked          a request is running: the window can't be closed
 *   dirty           something is typed that closing would lose
 *   confirmLeave()  asks before that is lost; resolves true to go on
 *   discard()       the Close button and Escape
 *   submit()        Enter in the form, and Ctrl+Enter anywhere in the window
 */
export function ComposeWindow({ title, note, locked, dirty, confirmLeave, discard, submit, children }) {
  const titleId = useId()
  const noteId = useId()
  const root = useRef(null)
  const bypassTab = useRef(false)
  const leave = useRef(confirmLeave)
  const [view, setView] = useState('docked') // docked | minimized | full
  useEffect(() => { leave.current = confirmLeave })

  useDraftGuard(dirty)

  // Switching project tabs would close this window; ask first, as leaving the page does.
  useEffect(() => {
    if (!dirty) return undefined
    const guard = (event) => {
      const tab = event.target.closest?.('[role="tab"]')
      if (!tab || bypassTab.current || root.current?.contains(tab)) return
      event.preventDefault()
      event.stopPropagation()
      void leave.current().then((ok) => {
        if (!ok) return
        bypassTab.current = true
        tab.click()
        bypassTab.current = false
      })
    }
    document.addEventListener('click', guard, true)
    return () => document.removeEventListener('click', guard, true)
  }, [dirty])

  function keyDown(event) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      if (view === 'full') setView('docked')
      else discard()
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && view !== 'minimized') {
      event.preventDefault()
      submit()
    }
  }

  const toggle = () => setView(view === 'minimized' ? 'docked' : 'minimized')
  return createPortal(<div className={`mail-composer is-${view}`}>
    {view === 'full' && <div className="mail-composer-scrim" aria-hidden="true" onClick={() => setView('docked')} />}
    <section ref={root} role="dialog" aria-labelledby={titleId} aria-describedby={noteId} className="mail-composer-window" onKeyDown={keyDown}>
      <header className="mail-composer-bar">
        <h2 id={titleId}>
          <button type="button" className="mail-composer-title" aria-expanded={view !== 'minimized'} onClick={toggle}>{title}</button>
        </h2>
        <IconButton label={view === 'minimized' ? 'Restore' : 'Minimize'} onClick={toggle}><Minus size={16} /></IconButton>
        <IconButton className="mail-composer-full-toggle" label={view === 'full' ? 'Exit full screen' : 'Full screen'}
          onClick={() => setView(view === 'full' ? 'docked' : 'full')}>
          {view === 'full' ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </IconButton>
        <IconButton label="Close" disabled={locked} onClick={discard}><X size={17} /></IconButton>
      </header>
      <p id={noteId} className="sr-only">{note}</p>
      <form className="mail-composer-form" hidden={view === 'minimized'} noValidate
        onSubmit={(event) => { event.preventDefault(); submit() }}>
        {children}
      </form>
    </section>
  </div>, document.body)
}

export function IconButton({ label, pressed, className = '', children, ...props }) {
  return <button type="button" className={`mail-icon-button ${className}`} aria-label={label} title={label} aria-pressed={pressed} {...props}>
    {children}
  </button>
}

/** "From": the user's own mailboxes that can send. */
export function FromRow({ id, identities, value, onChange }) {
  const none = !identities.items.length
  return <div className="mail-compose-row">
    <label className="mail-compose-label" htmlFor={id}>From</label>
    <span className="mail-compose-select-wrap">
      <select id={id} className="mail-compose-select" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{identities.loading && none ? 'Loading your accounts…' : none ? 'No account connected' : 'Choose an account'}</option>
        {identities.items.map((item) => <option key={identityKey(item)} value={identityKey(item)}>{identityLabel(item)}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </span>
  </div>
}

/**
 * To, with Cc and Bcc one click away.
 *   value   { to, cc, bcc }: the chips of each line
 *   typing  { to, cc, bcc }: text not yet turned into a chip
 *   inputs  a ref whose `.current[field]` gets each text box, for focusing
 */
export function RecipientFields({ id, value, typing, setChips, setTyping, inputs }) {
  const [shown, setShown] = useState(() => ({ cc: value.cc.length > 0, bcc: value.bcc.length > 0 }))
  function reveal(field) {
    setShown((current) => ({ ...current, [field]: true }))
    requestAnimationFrame(() => inputs.current[field]?.focus())
  }
  return RECIPIENT_FIELDS.filter((field) => field === 'to' || shown[field]).map((field) => <RecipientRow key={field} id={`${id}-${field}`}
    label={field === 'to' ? 'To' : field === 'cc' ? 'Cc' : 'Bcc'} hint={field === 'bcc' ? 'Hidden from other recipients' : ''}
    chips={value[field]} text={typing[field]} inputRef={(node) => { inputs.current[field] = node }}
    setChips={(chips) => setChips(field, chips)} setText={(text) => setTyping(field, text)}
    trailing={field === 'to' && (!shown.cc || !shown.bcc) && <span className="mail-compose-toggles">
      {!shown.cc && <button type="button" onClick={() => reveal('cc')}>Cc</button>}
      {!shown.bcc && <button type="button" onClick={() => reveal('bcc')}>Bcc</button>}
    </span>} />)
}

/** One recipient line: addresses become chips as you type a comma, press Enter or leave the field. */
function RecipientRow({ id, label, hint, chips, text, setChips, setText, inputRef, trailing }) {
  function commit(value = text) {
    if (!value.trim()) return setText('')
    setChips(addChips(chips, value))
    setText('')
  }
  function change(event) {
    const value = event.target.value
    const cut = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'), value.lastIndexOf('\n'))
    if (cut < 0) return setText(value)
    setChips(addChips(chips, value.slice(0, cut)))
    setText(value.slice(cut + 1).trimStart())
  }
  function keyDown(event) {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      commit()
    } else if (event.key === 'Backspace' && !text && chips.length) {
      // Bring the last address back for editing rather than deleting it outright.
      event.preventDefault()
      setText(chips.at(-1).raw)
      setChips(chips.slice(0, -1))
    }
  }

  return <div className="mail-compose-row">
    <label className="mail-compose-label" htmlFor={id}>{label}</label>
    <div className="mail-chips">
      {chips.map((chip, index) => <span key={`${chip.raw}:${index}`} className={`mail-chip ${chip.valid ? '' : 'is-invalid'}`}
        title={chip.valid ? chip.address : 'Not a valid email address'}>
        {chip.valid
          ? <span className="mail-chip-avatar" aria-hidden="true">{chip.displayName.trim().charAt(0)}</span>
          : <AlertCircle size={15} aria-hidden="true" />}
        <span className="mail-chip-text">{chip.valid ? chip.displayName : chip.raw}</span>
        <button type="button" aria-label={`Remove ${chip.valid ? chip.address : chip.raw}`}
          onClick={() => setChips(chips.filter((_, other) => other !== index))}><X size={13} /></button>
      </span>)}
      <input ref={inputRef} id={id} className="mail-compose-input" type="text" autoComplete="off" spellCheck={false}
        placeholder={chips.length ? '' : hint || ''} value={text} onChange={change} onKeyDown={keyDown} onBlur={() => commit()} />
    </div>
    {trailing}
  </div>
}
