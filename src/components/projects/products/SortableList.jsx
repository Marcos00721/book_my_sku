import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DndProvider, useDragLayer, useDrop } from 'react-dnd'
import { HTML5Backend } from 'react-dnd-html5-backend'
import { GripVertical } from 'lucide-react'
import { ITEM, SortContext } from './useSortableItem'

/**
 * A list whose items are put in order by dragging them by a handle.
 *
 * While an item is dragged the list shows the new order straight away. When it is dropped,
 * `onReorder` gets the items in their new order; the list keeps showing that order until the
 * promise settles, then shows `items` again (the saved order, or the old one if saving failed).
 * A drop outside the list, or Escape, puts everything back.
 *
 * @template T
 * @param {object} props
 * @param {T[]} props.items                     the items in their saved order
 * @param {(item: T) => string} props.getId     a stable id for each item
 * @param {(item: T) => string} props.getLabel  its name, for the drag preview and screen readers
 * @param {(item: T, index: number) => import('react').ReactNode} props.renderItem  renders one `<li>`; it calls `useSortableItem`
 * @param {(items: T[]) => (Promise<unknown> | unknown)} props.onReorder  called once per drop with the new order
 * @param {boolean} [props.disabled]            nothing can be moved right now (a save is running)
 */
export function SortableList(props) {
  return <DndProvider backend={HTML5Backend}><List {...props} /></DndProvider>
}

function List({ items, getId, getLabel, renderItem, onReorder, disabled = false, className = '', ...rest }) {
  // The ids in the order on screen while an item is dragged or its new place is being saved.
  const [order, setOrder] = useState(null)
  const [saving, setSaving] = useState(false)
  const [sorting, setSorting] = useState(false)
  const [message, setMessage] = useState('')
  // The item whose handle had the keyboard when it moved: it gets the keyboard back in its new place.
  const [focusId, setFocusId] = useState(null)

  const ids = useMemo(() => items.map(getId), [items, getId])
  const valid = order && order.length === ids.length && order.every(id => ids.includes(id))
  const shown = useMemo(() => (valid ? order.map(id => items.find(item => getId(item) === id)) : items), [valid, order, items, getId])
  const live = useRef({ ids, shown: ids, items, getId, getLabel, onReorder })
  useEffect(() => { live.current = { ids, shown: shown.map(getId), items, getId, getLabel, onReorder } })

  const move = useCallback((id, to) => {
    setOrder(current => {
      const list = [...(current || live.current.ids)]
      const from = list.indexOf(id)
      if (from < 0 || from === to) return current
      list.splice(from, 1)
      list.splice(to, 0, id)
      return list
    })
  }, [])

  const save = useCallback(async list => {
    const { ids: before, items: all, getId: idOf, onReorder: reorder } = live.current
    if (list.every((id, index) => id === before[index])) return setOrder(null)
    setSaving(true)
    try {
      await reorder(list.map(id => all.find(item => idOf(item) === id)))
    } finally {
      setSaving(false)
      setOrder(null)
      setFocusId(null)
    }
    return undefined
  }, [])

  const start = useCallback(() => {
    setSorting(true)
    setOrder(live.current.ids)
  }, [])
  const end = useCallback(dropped => {
    setSorting(false)
    if (dropped) save(live.current.shown)
    else setOrder(null)
  }, [save])

  // The keyboard way: arrow keys on the handle move the item one place at a time.
  const nudge = useCallback((id, step) => {
    const list = [...live.current.shown]
    const from = list.indexOf(id)
    const to = from + step
    if (from < 0 || to < 0 || to >= list.length) return
    list.splice(from, 1)
    list.splice(to, 0, id)
    const item = live.current.items.find(entry => live.current.getId(entry) === id)
    setMessage(`${live.current.getLabel(item)} moved to place ${to + 1} of ${list.length}.`)
    setFocusId(id)
    setOrder(list)
    save(list)
  }, [save])

  const indexOf = useCallback(id => live.current.shown.indexOf(id), [])
  const locked = disabled || saving
  const context = useMemo(() => ({ move, start, end, nudge, indexOf, locked, focusId, count: ids.length }),
    [move, start, end, nudge, indexOf, locked, focusId, ids.length])

  // A drop in the gap between two items still counts as a drop on the list.
  const [, drop] = useDrop(() => ({ accept: ITEM }), [])
  const setList = useCallback(node => { drop(node) }, [drop])

  return <SortContext.Provider value={context}>
    <ol ref={setList} className={`${className}${sorting ? ' is-sorting' : ''}`} {...rest}>
      {shown.map((item, index) => renderItem(item, index))}
    </ol>
    <p className="sr-only" role="status">{message}</p>
    <DragChip />
  </SortContext.Provider>
}

/** What follows the pointer while an item is dragged: its name on a small lifted chip. */
function DragChip() {
  const { item, pointer, active } = useDragLayer(monitor => ({
    item: monitor.getItem(), pointer: monitor.getClientOffset(), active: monitor.isDragging() && monitor.getItemType() === ITEM,
  }))
  if (!active || !pointer) return null
  return <div className="sort-drag-layer" aria-hidden="true">
    <div className="sort-drag-chip" style={{ transform: `translate(${pointer.x + 14}px, ${pointer.y - 20}px)` }}>
      <GripVertical size={16} />{item.label}
    </div>
  </div>
}
