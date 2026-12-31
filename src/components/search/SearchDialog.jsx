import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CornerDownLeft, LoaderCircle, Search, X } from 'lucide-react'
import { SEARCH_MIN, useGlobalSearch } from '../../hooks/useGlobalSearch'
import { Badge } from '../common/Badge'
import { Button } from '../common/Button'
import { isDialogBackdropEvent } from '../common/dialogEvents'
import { Skeleton } from '../ui/Skeleton'
import { pageGroup, recordGroups, splitMatch, typeLabel } from './searchResults'

function Row({ row, id, active, text, onActive, onOpen }) {
  const [before, match, after] = row.all ? [row.title, '', ''] : splitMatch(row.title, text)
  const Icon = row.all ? ArrowRight : row.Icon
  return (
    <Link
      id={id}
      to={row.to}
      role="option"
      tabIndex={-1}
      aria-selected={active}
      className={`search-row ${row.all ? 'search-row--all' : ''}`}
      // Moving, not entering: a list that scrolls under a resting mouse must not steal the selection.
      onPointerMove={active ? undefined : onActive}
      onClick={(event) => {
        // Ctrl, Cmd or Shift opens a new tab; the search stays open for the next one.
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onOpen()
      }}
    >
      <span className="search-row-icon" aria-hidden="true"><Icon size={18} /></span>
      <span className="search-row-text">
        <span className="search-row-title">{before}{match && <mark>{match}</mark>}{after}</span>
        {row.detail && <span className="search-row-detail">{row.detail}</span>}
      </span>
      {row.badge && <Badge tone={row.badge.tone}>{row.badge.label}</Badge>}
      <CornerDownLeft className="search-row-enter" size={15} aria-hidden="true" />
    </Link>
  )
}

function SearchProblem({ error, retry }) {
  // A server from before this search answers 404 for the route.
  if (error.code === 'NOT_FOUND') {
    return <p className="search-note" role="status">Record search isn’t available on this server yet. You can still find pages.</p>
  }
  return (
    <div className="search-note" role="alert">
      <span>{error.message}</span>
      <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>
    </div>
  )
}

/**
 * The search window: type, use the arrow keys, press Enter.
 *   pages   the pages this person may open
 *   opened  called when a result is followed in this tab
 */
export function SearchDialog({ base, pages, searchRecords, close, opened }) {
  const dialog = useRef(null)
  const list = useRef(null)
  const id = useId()
  const [text, setText] = useState('')
  const [activeKey, setActiveKey] = useState(null)
  const { query, groups: found, unavailable, error, loading, retry } = useGlobalSearch(base, text, searchRecords)

  const typed = text.trim()
  const groups = useMemo(
    () => [...pageGroup(pages, typed), ...recordGroups(found, query)],
    [pages, typed, found, query],
  )
  const rows = groups.flatMap((group) => group.rows)
  const active = Math.max(0, rows.findIndex((row) => row.key === activeKey))
  const optionId = (index) => `${id}-option-${index}`
  const waiting = loading && !found.length
  const nothing = Boolean(typed) && !rows.length && !loading && !error && !unavailable.length

  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])

  function move(index) {
    if (!rows.length) return
    const next = (index + rows.length) % rows.length
    setActiveKey(rows[next].key)
    list.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: 'nearest' })
  }

  function onKeyDown(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') move(active + 1)
    else if (event.key === 'ArrowUp') move(active - 1)
    else if (event.key === 'Enter') {
      // A real click on the link, so unsaved-changes checks and Ctrl+Enter keep working.
      list.current?.querySelectorAll('[role="option"]')[active]?.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: event.ctrlKey, metaKey: event.metaKey }),
      )
    } else return
    event.preventDefault()
  }

  let position = -1
  return (
    <dialog
      ref={dialog}
      className="app-dialog search-dialog"
      aria-label="Search"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => { if (isDialogBackdropEvent(event)) close() }}
    >
      <div className="search-box">
        {loading
          ? <LoaderCircle className="search-spinner" size={20} aria-hidden="true" />
          : <Search size={20} aria-hidden="true" />}
        <input
          autoFocus
          type="text"
          inputMode="search"
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          role="combobox"
          aria-label="Search"
          aria-autocomplete="list"
          aria-expanded={rows.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={rows.length ? optionId(active) : undefined}
          placeholder={searchRecords ? 'Search clients, projects, products, numbers…' : 'Find a page…'}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setActiveKey(null)
            list.current?.scrollTo({ top: 0 })
          }}
          onKeyDown={onKeyDown}
        />
        <Button variant="icon" aria-label="Close search" onClick={close}><X size={18} aria-hidden="true" /></Button>
      </div>

      <div className="search-results" ref={list}>
        <div id={`${id}-list`} role="listbox" aria-label="Search results" aria-busy={loading}>
          {groups.map((group) => (
            <div role="group" aria-labelledby={`${id}-${group.key}`} className="search-group" key={group.key}>
              <p id={`${id}-${group.key}`} role="presentation" className="search-group-label">
                {group.label}
                {group.narrow && <span>More found. Keep typing to narrow it down.</span>}
              </p>
              {group.rows.map((row) => {
                position += 1
                return (
                  <Row key={row.key} row={row} id={optionId(position)} active={position === active} text={query || typed}
                    onActive={() => setActiveKey(row.key)} onOpen={opened} />
                )
              })}
            </div>
          ))}
        </div>
        {waiting && (
          <div className="search-loading" aria-hidden="true">
            {[0, 1, 2].map((key) => <Skeleton key={key} className="search-loading-row" />)}
          </div>
        )}
        {error && !loading && <SearchProblem error={error} retry={retry} />}
        {unavailable.length > 0 && (
          <div className="search-note" role="status">
            <span>These took too long to search: {unavailable.map(typeLabel).join(', ')}.</span>
            <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>
          </div>
        )}
        {nothing && (
          <div className="search-empty">
            <strong>{typed.length < SEARCH_MIN && searchRecords ? 'Type one more letter' : `Nothing found for “${typed}”`}</strong>
            {typed.length >= SEARCH_MIN && searchRecords && <span>Check the spelling, or try a name, email or number.</span>}
          </div>
        )}
      </div>

      <p className="sr-only" role="status">{typed && !loading && !error ? `${rows.length} result${rows.length === 1 ? '' : 's'}` : ''}</p>
      <div className="search-keys" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> Move</span>
        <span><kbd>Enter</kbd> Open</span>
        <span><kbd>Esc</kbd> Close</span>
      </div>
    </dialog>
  )
}
