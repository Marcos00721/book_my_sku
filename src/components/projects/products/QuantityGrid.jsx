import { useState } from 'react'
import { X } from 'lucide-react'
import { Action, Field } from '../../workspace/Elements'
import { cleanQuantity } from './productHelpers'

// With more colors than this, only the ones in use are shown and the rest can be added.
const MAX_OPEN_ROWS = 6

/**
 * Boxes to type quantities in: colors down the side and sizes across the top, one row
 * of boxes, or a single box, depending on the product. Read-only shows plain numbers.
 */
export function QuantityGrid({ productName, grid, quantities, onChange, disabled, readOnly, invalid }) {
  const [opened, setOpened] = useState([])
  const [everywhere, setEverywhere] = useState('')
  const hasQuantity = row => row.cells.some(cell => cell && quantities[cell.variantId])
  const collapses = grid.kind === 'table' && grid.rows.length > MAX_OPEN_ROWS
  const rows = readOnly ? grid.rows.filter(hasQuantity)
    : collapses ? grid.rows.filter(row => opened.includes(row.id) || hasQuantity(row)) : grid.rows
  const closedRows = collapses && !readOnly ? grid.rows.filter(row => !rows.includes(row)) : []
  const boxes = rows.flatMap(row => row.cells).filter(Boolean)
  const rowName = (grid.rowLabel || 'option').toLowerCase()

  function change(cells, value) {
    onChange({ ...quantities, ...Object.fromEntries(cells.map(cell => [cell.variantId, cleanQuantity(value)])) })
  }

  function closeRow(row) {
    setOpened(current => current.filter(id => id !== row.id))
    change(row.cells.filter(Boolean), '')
  }

  function fill() {
    if (!everywhere) return
    change(boxes, everywhere)
    setEverywhere('')
  }

  function box(cell, label) {
    if (!cell) return <span className="quantity-none" aria-hidden="true">–</span>
    if (readOnly) return <span className="quantity-value">{Number(quantities[cell.variantId] || 0).toLocaleString()}</span>
    return <input className="quantity-input" inputMode="numeric" autoComplete="off" placeholder="0" maxLength={7}
      aria-label={`Quantity for ${grid.kind === 'single' ? productName : cell.name}`} aria-invalid={invalid || undefined}
      title={label} value={quantities[cell.variantId] || ''} disabled={disabled}
      onFocus={event => event.target.select()}
      onChange={event => change([cell], event.target.value)} />
  }

  return <div className={`quantity-grid is-${grid.kind}`}>
    {grid.kind === 'single' && <label className="quantity-single"><span>How many?</span>{box(grid.rows[0].cells[0])}</label>}

    {grid.kind === 'boxes' && <div className="quantity-boxes">
      {rows.flatMap(row => row.cells.map((cell, index) => (readOnly && !quantities[cell?.variantId]) ? null
        : <label key={grid.columns[index].id}><span>{grid.columns[index].label}</span>{box(cell)}</label>))}
    </div>}

    {grid.kind === 'table' && rows.length > 0 && <div className="quantity-scroll">
      <table className="quantity-table">
        <thead><tr>
          <th scope="col">{grid.rowLabel || <span className="sr-only">Option</span>}</th>
          {grid.columns.map(column => <th key={column.id} scope="col">{column.label}</th>)}
          <th scope="col" className="quantity-sum">Total</th>
        </tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.id}>
            <th scope="row">
              <span>{row.label}</span>
              {collapses && !readOnly && <button type="button" className="quantity-row-remove" disabled={disabled}
                aria-label={`Remove ${row.label}`} onClick={() => closeRow(row)}><X size={14} aria-hidden="true" /></button>}
            </th>
            {row.cells.map((cell, index) => <td key={grid.columns[index].id}>{box(cell, `${row.label} / ${grid.columns[index].label}`)}</td>)}
            <td className="quantity-sum">{row.cells.reduce((sum, cell) => sum + (Number(cell && quantities[cell.variantId]) || 0), 0).toLocaleString()}</td>
          </tr>)}
        </tbody>
      </table>
    </div>}

    {!readOnly && (closedRows.length > 0 || boxes.length > 2) && <div className="quantity-tools">
      {closedRows.length > 0 && <Field className="quantity-add-row" label={`Add a ${rowName}`} value="" disabled={disabled}
        onChange={event => event.target.value && setOpened(current => [...current, event.target.value])}>
        <option value="">{rows.length ? `${closedRows.length} more to choose from` : `Choose a ${rowName}`}</option>
        {closedRows.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
      </Field>}
      {boxes.length > 2 && <div className="quantity-fill">
        <label>
          <span>Same in every box</span>
          <input className="quantity-input" inputMode="numeric" autoComplete="off" placeholder="0" maxLength={7} value={everywhere} disabled={disabled}
            aria-label={`Same quantity in every box for ${productName}`}
            onChange={event => setEverywhere(cleanQuantity(event.target.value))}
            onKeyDown={event => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              fill()
            }} />
        </label>
        <Action variant="secondary" disabled={disabled || !everywhere} onClick={fill}>Fill</Action>
      </div>}
    </div>}

    {grid.retired.length > 0 && <div className="quantity-retired">
      {!readOnly && <p>No longer sold. Clear these and choose another option:</p>}
      <div className="quantity-boxes">
        {grid.retired.map(cell => <label key={cell.variantId}><span>{cell.name}</span>{box(cell)}</label>)}
      </div>
    </div>}
  </div>
}
