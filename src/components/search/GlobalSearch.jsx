import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { SearchDialog } from './SearchDialog'
import { SEARCH_GRANTS } from './searchResults'
import '../../styles/global-search.css'

const shortcut = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K'

/** The search button in the top bar, its Ctrl+K shortcut and the search window. */
export function GlobalSearch({ pages, mainRef }) {
  const workspace = useWorkspace()
  // Open on one page: leaving it closes the search, also when an unsaved-changes prompt held the click back.
  const { pathname } = useLocation()
  const [openedOn, setOpenedOn] = useState(null)
  const open = openedOn === pathname
  const cameFrom = useRef(null)

  // After the window is gone: until then the page behind it cannot take focus.
  function closeTo(element) {
    setOpenedOn(null)
    requestAnimationFrame(() => element?.focus({ preventScroll: true }))
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'k') return
      // Ctrl+K adds a link in the text editor, and other windows keep their own keys.
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      event.preventDefault()
      cameFrom.current = document.activeElement
      setOpenedOn(pathname)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pathname])

  return (
    <>
      <button type="button" className="search-trigger" aria-label="Search" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"
        onClick={(event) => {
          cameFrom.current = event.currentTarget
          setOpenedOn(pathname)
        }}>
        <Search size={18} aria-hidden="true" />
        <span className="search-trigger-label">Search…</span>
        <kbd aria-hidden="true">{shortcut}</kbd>
      </button>
      {open && (
        <SearchDialog
          base={workspace.base}
          pages={pages}
          searchRecords={SEARCH_GRANTS.some(workspace.can)}
          close={() => closeTo(cameFrom.current)}
          // Continue on the page that opened, not back on the search button.
          opened={() => closeTo(mainRef.current)}
        />
      )}
    </>
  )
}
