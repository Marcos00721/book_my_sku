import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react'
import { useDrag, useDrop } from 'react-dnd'
import { getEmptyImage } from 'react-dnd-html5-backend'

export const ITEM = 'sortable-list-item'
/** What a `SortableList` shares with its items. */
export const SortContext = createContext(null)

/**
 * For one item of a `SortableList`.
 *   attach        the `ref` of the item's `<li>`
 *   attachHandle  the `ref` of the `<button>` the item is dragged by
 *   handleProps   the rest of that button's props (its name, arrow keys)
 *   dragging      the item is being dragged: it marks where it will land
 *   sortable      there is more than one item, so a handle makes sense
 * @param {string} id
 * @param {string} label
 */
export function useSortableItem(id, label) {
  const sort = useContext(SortContext)
  const node = useRef(null)
  const grip = useRef(null)
  const { move, start, end, nudge, indexOf, locked, focusId, count } = sort

  const [{ dragging }, drag, preview] = useDrag(() => ({
    type: ITEM,
    item: () => {
      start()
      return { id, label }
    },
    canDrag: () => !locked,
    // The item is found by its id, because its `<li>` moves while it is dragged.
    isDragging: monitor => monitor.getItem().id === id,
    collect: monitor => ({ dragging: monitor.isDragging() }),
    end: (_, monitor) => end(monitor.didDrop()),
  }), [id, label, locked, start, end])

  const [, drop] = useDrop(() => ({
    accept: ITEM,
    hover(item, monitor) {
      const pointer = monitor.getClientOffset()
      if (!node.current || !pointer || item.id === id) return
      const from = indexOf(item.id)
      const to = indexOf(id)
      // Swap only once the pointer is past the middle of this item. Without it two items
      // of different heights would swap back and forth under a pointer that doesn't move.
      const box = node.current.getBoundingClientRect()
      const middle = box.top + box.height / 2
      if (from < to && pointer.y < middle) return
      if (from > to && pointer.y > middle) return
      move(item.id, to)
    },
  }), [id, indexOf, move])

  // The small chip that follows the pointer replaces the browser's own picture of the item.
  useEffect(() => { preview(getEmptyImage(), { captureDraggingState: true }) }, [preview])

  const position = indexOf(id)
  useLayoutEffect(() => {
    if (focusId !== id || !grip.current) return
    const active = document.activeElement
    // Only when moving the item took the keyboard away from it.
    if (!active || active === document.body) grip.current.focus({ preventScroll: true })
  }, [focusId, id, position, locked])

  const setNode = useCallback(element => {
    node.current = element
    drop(element)
  }, [drop])
  const setGrip = useCallback(element => {
    grip.current = element
    drag(element)
  }, [drag])

  return {
    attach: setNode,
    attachHandle: setGrip,
    dragging,
    sortable: count > 1,
    handleProps: {
      type: 'button',
      'aria-label': `Move ${label}. Drag it, or press the up or down arrow key.`,
      'aria-disabled': locked || undefined,
      title: 'Drag to change the order',
      onKeyDown: event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        if (!locked) nudge(id, event.key === 'ArrowUp' ? -1 : 1)
      },
    },
  }
}
