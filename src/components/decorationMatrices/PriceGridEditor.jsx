import { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { chargeName, chargeTypes, rateLabel } from '../../utils/decorationRules'
import { Action } from '../workspace/Elements'
import {
  MAX_ROWS, addBreak, breakLabel, cellAt, cellChanged, cellLabel, cleanRate, newRow, pasteBlock, pastedBlock, removeBreak, setBreak, setCell, targets,
} from './matrixForm'

const cleanNumber = value => value.replace(/\D/g, '').slice(0, 7)
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`

/**
 * A price table you fill in like a spreadsheet: quantities down the side, colors or
 * stitches across the top, the client price and your cost in each box.
 *   update(change)       changes this charge
 *   act(text, change)    the same, and says what happened with a way to undo it
 *   problems             Map of place -> what is wrong there
 */
export function PriceGridEditor({ charge, currency, update, act, problems }) {
  const table = useRef(null)
  const focusNext = useRef(null)
  const entered = useRef(null) // the box in use and what it held, so Escape can put it back
  const [active, setActive] = useState(null)
  const { quantities, units, type } = charge
  const unit = chargeTypes[type].unit
  const lower = unit.toLowerCase()
  const symbol = currency === 'USD' ? '$' : currency
  const name = chargeName(charge.id)
  const roomForRow = (quantities.length + 1) * Math.max(units.length, 1) <= MAX_ROWS
  const roomForColumn = (units.length + 1) * Math.max(quantities.length, 1) <= MAX_ROWS

  const box = (row, column, field) => table.current?.querySelector(`[data-r="${row}"][data-c="${column}"][data-f="${field}"]`)
  const focusBox = (row, column, field) => {
    const node = box(row, column, field)
    node?.focus()
    return Boolean(node)
  }
  useEffect(() => {
    if (!focusNext.current) return
    const { row, column, field } = focusNext.current
    focusNext.current = null
    // Focusing a box selects what is in it. The box in use is selected again after Escape.
    if (!focusBox(row, column, field)) return
    box(row, column, field).select()
  })

  // Row -1 is the colors/stitches headings, column -1 the quantity headings.
  function write(row, column, field, value) {
    update(current => {
      if (column < 0) return setBreak(current, 'quantities', current.quantities[row].key, { [field]: value })
      if (row < 0) return setBreak(current, 'units', current.units[column].key, { [field]: value })
      return setCell(current, current.quantities[row], current.units[column], { [field]: value })
    })
  }
  const place = node => ({ row: Number(node.dataset.r), column: Number(node.dataset.c), field: node.dataset.f })
  const isBox = node => node instanceof HTMLInputElement && node.dataset.f != null

  function addQuantity() {
    focusNext.current = { row: quantities.length, column: -1, field: 'from' }
    update(current => addBreak(current, 'quantities'))
  }
  function addColumn() {
    focusNext.current = { row: -1, column: units.length, field: 'from' }
    update(current => addBreak(current, 'units'))
  }

  function onKeyDown(event) {
    if (!isBox(event.target)) return
    const { row, column, field } = place(event.target)
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault()
      if (focusBox(row + 1, column, field)) return
      // Enter on the last quantity starts the next one.
      if (event.key === 'Enter' && column < 0 && event.target.value && roomForRow) addQuantity()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusBox(row - 1, column, field)
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (row < 0 || column < 0) return
      const node = event.target
      const edge = event.key === 'ArrowLeft' ? 0 : node.value.length
      if (node.selectionStart !== node.selectionEnd || node.selectionStart !== edge) return
      if (focusBox(row, column + (event.key === 'ArrowLeft' ? -1 : 1), field)) event.preventDefault()
    } else if (event.key === 'Escape' && entered.current?.node === event.target && entered.current.value !== event.target.value) {
      // Escape puts back what the box held, instead of closing the window.
      event.preventDefault()
      event.stopPropagation()
      focusNext.current = { row, column, field }
      write(row, column, field, entered.current.value)
    }
  }

  function onFocus(event) {
    if (!isBox(event.target)) return
    const { row, column } = place(event.target)
    entered.current = { node: event.target, value: event.target.value }
    event.target.select()
    setActive(row >= 0 && column >= 0 ? { quantity: quantities[row].key, unit: units[column].key } : null)
  }

  function onPaste(event) {
    if (!isBox(event.target)) return
    const { row, column, field } = place(event.target)
    if (row < 0 || column < 0) return
    const pasted = event.clipboardData.getData('text')
    const single = pasted.trim()
    // One plain number goes in as usual. Anything else is read here, so "$1,250.50" and a copied block both work.
    const block = pastedBlock(pasted) || (single !== cleanRate(single) ? [[single]] : null)
    if (!block) return
    event.preventDefault()
    const result = pasteBlock(charge, quantities[row], units[column], field, block)
    const kind = field === 'sale' ? 'client price' : 'cost'
    const said = [
      result.filled ? `Pasted ${count(result.filled, kind)}.` : 'Nothing was pasted.',
      result.unreadable ? `${count(result.unreadable, 'value')} ${result.unreadable === 1 ? 'is' : 'are'} not a price and ${result.unreadable === 1 ? 'was' : 'were'} skipped.` : '',
      result.outside ? `${count(result.outside, 'value')} did not fit. Add rows or columns first, then paste again.` : '',
    ].filter(Boolean).join(' ')
    act(said, () => result.charge)
  }

  const heading = (entry, row, column, label, axis) => {
    const problem = problems?.get(targets.heading(charge, axis, entry))
    const number = (field, placeholder) => <input inputMode="numeric" placeholder={placeholder} value={entry[field]}
      data-r={row} data-c={column} data-f={field} aria-label={`${label}: ${field}`} aria-invalid={problem ? true : undefined}
      onChange={event => write(row, column, field, cleanNumber(event.target.value))} />
    // "From" and "to" sit in one box so each range reads as a single thing: 1 – 99.
    return <div className={`matrix-range${problem ? ' is-invalid' : ''}`} title={problem}>
      {number('from', (row < 0 ? column : row) === 0 ? '1' : '')}
      <span aria-hidden="true">–</span>
      {number('to', 'up')}
    </div>
  }

  const activeQuantity = active && quantities.find(entry => entry.key === active.quantity)
  const activeUnit = active && units.find(entry => entry.key === active.unit)
  const activeCell = activeQuantity && activeUnit ? cellAt(charge, activeQuantity, activeUnit) : null

  return <div className="matrix-grid-block">
    <div className="matrix-grid-scroll is-edit" role="region" aria-label={`${name} prices`}>
      <table ref={table} className="matrix-grid matrix-grid-edit" onKeyDown={onKeyDown} onFocus={onFocus} onPaste={onPaste}>
        <thead>
          <tr>
            <th scope="col" rowSpan={2} className="matrix-grid-corner">Quantity</th>
            <th scope="colgroup" colSpan={units.length} className="matrix-grid-axis">{unit}</th>
            <td rowSpan={2} className="matrix-grid-end">
              <Action variant="text-button" disabled={!roomForColumn} onClick={addColumn} aria-label={`Add ${lower}`}>
                <Plus size={15} aria-hidden="true" />{unit}
              </Action>
            </td>
          </tr>
          <tr>
            {units.map((entry, column) => <th scope="col" key={entry.key}>
              <div className={`matrix-grid-heading${units.length > 1 ? ' has-remove' : ''}`}>
                {heading(entry, -1, column, `${unit} ${column + 1}`, 'units')}
                {units.length > 1 && <button type="button" className="matrix-row-remove" title="Remove this column"
                  aria-label={`Remove ${lower} ${breakLabel(entry)}`}
                  onClick={() => act(`Removed ${lower} ${breakLabel(entry)}.`, current => removeBreak(current, 'units', entry.key))}>
                  <X size={15} aria-hidden="true" />
                </button>}
              </div>
            </th>)}
          </tr>
        </thead>
        <tbody>
          {quantities.map((quantity, row) => <tr key={quantity.key}>
            <th scope="row">{heading(quantity, row, -1, `Quantity ${row + 1}`, 'quantities')}</th>
            {units.map((entry, column) => {
              const cell = cellAt(charge, quantity, entry)
              const label = cellLabel(type, quantity, entry)
              if (!cell.offered) {
                return <td key={entry.key} className="is-unavailable">
                  Not offered
                  <button type="button" className="app-link matrix-cell-offer" aria-label={`${label}: set a price`}
                    onClick={() => {
                      focusNext.current = { row, column, field: 'sale' }
                      update(current => setCell(current, quantity, entry, { offered: true }))
                    }}>Set a price</button>
                </td>
              }
              const rate = (field, said, prefix) => {
                const problem = problems?.get(targets.cell(charge, quantity, entry, field))
                const classes = ['matrix-cell-rate', `is-${field}`, cellChanged(cell, field) && 'is-changed', problem && 'is-invalid'].filter(Boolean).join(' ')
                return <label className={classes} title={problem}>
                  <span aria-hidden="true">{prefix}</span>
                  <input inputMode="decimal" placeholder="0.00" value={cell[field]}
                    data-r={row} data-c={column} data-f={field} aria-label={`${label}: ${said}`} aria-invalid={problem ? true : undefined}
                    onChange={event => write(row, column, field, cleanRate(event.target.value))} />
                </label>
              }
              return <td key={entry.key} className={active?.quantity === quantity.key && active?.unit === entry.key ? 'is-active' : undefined}>
                <div className="matrix-cell">
                  {rate('sale', 'client price', symbol)}
                  {rate('cost', 'your cost', `Cost ${symbol}`)}
                </div>
              </td>
            })}
            <td className="matrix-grid-end">
              {quantities.length > 1 && <button type="button" className="matrix-row-remove" title="Remove this row"
                aria-label={`Remove quantity ${breakLabel(quantity)}`}
                onClick={() => act(`Removed quantity ${breakLabel(quantity)}.`, current => removeBreak(current, 'quantities', quantity.key))}>
                <X size={15} aria-hidden="true" />
              </button>}
            </td>
          </tr>)}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={units.length + 2}>
              <Action variant="text-button" disabled={!roomForRow} onClick={addQuantity} aria-label="Add quantity">
                <Plus size={15} aria-hidden="true" />Quantity
              </Action>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>

    <p className="matrix-grid-note" aria-live="polite">
      {activeCell
        ? <>
            <strong>{cellLabel(type, activeQuantity, activeUnit)}:</strong>{' '}
            {activeCell.offered
              ? <>client price {activeCell.sale ? rateLabel(activeCell.sale, currency) : 'not set'} per piece, your cost {activeCell.cost ? rateLabel(activeCell.cost, currency) : 'not set'}.</>
              : 'not offered.'}{' '}
            <button type="button" className="app-link"
              onClick={() => update(current => setCell(current, activeQuantity, activeUnit, { offered: !activeCell.offered }))}>
              {activeCell.offered ? 'Mark as not offered' : 'Offer it again'}
            </button>
          </>
        : roomForRow && roomForColumn
          ? `Per piece, in ${currency}. Leave “to” empty for “and up”. You can also paste prices copied from a spreadsheet.`
          : `A table can hold up to ${MAX_ROWS} prices.`}
    </p>
  </div>
}

/**
 * The same prices as a plain list, one row per price. Used for saved prices whose
 * ranges cross each other, which can't be shown as a table.
 */
export function PriceListEditor({ charge, currency, update, act, problems }) {
  const list = useRef(null)
  const focusLast = useRef(false)
  const rows = charge.rows
  const lower = chargeTypes[charge.type].unit.toLowerCase()
  useEffect(() => {
    if (!focusLast.current) return
    focusLast.current = false
    list.current?.querySelector('.matrix-row:last-child input')?.focus()
  })
  const changeRow = (key, patch) => update(current => ({ ...current, rows: current.rows.map(row => (row.key === key ? { ...row, ...patch } : row)) }))

  return <div className="matrix-rows">
    <p className="muted matrix-form-hint">
      These prices don’t line up as a table, so each one is a row. Leave the second box empty for “and up”. Prices are per piece.
    </p>
    {rows.length > 0 && <div ref={list} className="matrix-grid-rows" role="group" aria-label="Price rows">
      <div className="matrix-row matrix-row-head" aria-hidden="true">
        <span>Quantity</span>
        <span>{chargeTypes[charge.type].unit}</span>
        <span>Your cost</span>
        <span>Client price</span>
        <span />
      </div>
      {rows.map((row, index) => {
        const n = index + 1
        const problem = problems?.get(targets.row(charge, row))
        const number = (field, label, placeholder) => <input inputMode="numeric" placeholder={placeholder}
          aria-label={`Row ${n}: ${label}`} value={row[field]}
          onChange={event => changeRow(row.key, { [field]: cleanNumber(event.target.value) })} />
        const range = (from, to, label) => <div className="matrix-range">
          {number(from, `${label} from`, '1')}
          <span aria-hidden="true">–</span>
          {number(to, `${label} to`, 'up')}
        </div>
        const rate = (field, label) => <div className="matrix-money">
          <span aria-hidden="true">{currency === 'USD' ? '$' : currency}</span>
          <input inputMode="decimal" aria-label={`Row ${n}: ${label}`} placeholder="0.00"
            value={row[field]} onChange={event => changeRow(row.key, { [field]: cleanRate(event.target.value) })} />
        </div>
        return <div className={`matrix-row${problem ? ' is-invalid' : ''}`} key={row.key} title={problem}>
          {range('qtyFrom', 'qtyTo', 'quantity')}
          {range('unitFrom', 'unitTo', lower)}
          {row.offered
            ? <>{rate('cost', 'your cost')}{rate('sale', 'client price')}</>
            // Rows saved as "not offered" stay that way until the user gives them a price.
            : <p className="matrix-not-offered">
                Not offered · <button type="button" className="app-link" onClick={() => changeRow(row.key, { offered: true })}>Set a price</button>
              </p>}
          <button type="button" className="matrix-row-remove" aria-label={`Remove row ${n}`} title="Remove row"
            onClick={() => act(`Removed row ${n}.`, current => ({ ...current, rows: current.rows.filter(item => item.key !== row.key) }))}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      })}
    </div>}
    <Action variant="secondary" disabled={rows.length >= MAX_ROWS}
      onClick={() => {
        focusLast.current = true
        update(current => ({ ...current, rows: [...current.rows, newRow(current.rows, current.type)] }))
      }}>
      <Plus size={15} aria-hidden="true" />Add row
    </Action>
  </div>
}
