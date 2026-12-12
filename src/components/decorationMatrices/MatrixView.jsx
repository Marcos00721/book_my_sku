import { Brush, Coins, Factory, ListChecks, Palette, Receipt, Wrench } from 'lucide-react'
import { basisLabel, chargeName, chargeTypes, rangeLabel, rateLabel } from '../../utils/decorationRules'
import { Empty } from '../workspace/Elements'
import { chargeIcons } from './chargeIcons'

const isTable = rule => Array.isArray(rule.cells)

/** "1 price table · 2 other charges" */
function chargeCount(rules) {
  if (!rules.length) return 'None yet'
  const tables = rules.filter(isTable).length
  const others = rules.length - tables
  return [
    tables && `${tables} price table${tables === 1 ? '' : 's'}`,
    others && `${others} other charge${others === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ')
}

/** Decorator, method, currency and charge count in one strip. */
export function MatrixSummary({ supplier, method, currency, rules }) {
  const items = [
    { label: 'Decorator', value: supplier, Icon: Factory },
    { label: 'Method', value: method, Icon: Brush },
    { label: 'Currency', value: currency, Icon: Coins },
    { label: 'Charges', value: chargeCount(rules), Icon: ListChecks },
  ]
  return <dl className="panel matrix-summary">
    {items.map(({ label, value, Icon }) => <div key={label} className="matrix-summary-item">
      <span className="matrix-summary-icon" aria-hidden="true"><Icon size={18} /></span>
      <div>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    </div>)}
  </dl>
}

function ChargeHead({ Icon, title, chips, aside }) {
  return <header className="matrix-charge-head">
    <span className="matrix-charge-icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="matrix-charge-title">
      <h3>{title}</h3>
      {chips.length > 0 && <ul className="matrix-chips">
        {chips.map(chip => <li key={chip.text} className={chip.warning ? 'is-warning' : undefined}>{chip.text}</li>)}
      </ul>}
    </div>
    {aside}
  </header>
}

/** Read-only view of every charge in a matrix: price tables first, then setup and extra charges together. */
export function MatrixDefinition({ content }) {
  if (!content.rules.length) {
    return <Empty title="No charges yet" icon={<ListChecks size={22} />}>
      Click Edit to add a price table, a setup charge or an extra charge.
    </Empty>
  }
  const tables = content.rules.filter(isTable)
  const others = content.rules.filter(rule => !isTable(rule))
  return <div className="matrix-charges">
    {tables.map(rule => <PriceTable key={rule.id} rule={rule} currency={content.currency} />)}
    {others.length > 0 && <OtherCharges rules={others} currency={content.currency} />}
  </div>
}

function PriceTable({ rule, currency }) {
  const labels = chargeTypes[rule.type] || { title: rule.type, unit: 'Units' }
  const basis = basisLabel(rule)
  const name = chargeName(rule.id)
  return <article className="panel matrix-charge">
    <ChargeHead Icon={chargeIcons[rule.type] || Palette} title={name}
      chips={[
        { text: labels.title },
        basis ? { text: basis } : { text: 'Pieces charged: not chosen', warning: true },
      ]} />
    {rule.cells.length
      ? <PriceGrid name={name} cells={rule.cells} unit={labels.unit || 'Units'} currency={currency} />
      : <p className="matrix-charge-empty">No prices yet. Click Edit to add price rows.</p>}
  </article>
}

/** Quantity down the side, colors/stitches across the top, client price (and cost) in each box. */
export function PriceGrid({ name, cells, unit, currency }) {
  const key = range => `${range.min}:${range.maxExclusive}`
  const unique = ranges => [...new Map(ranges.map(range => [key(range), range])).values()]
    .sort((a, b) => a.min - b.min || (a.maxExclusive ?? Infinity) - (b.maxExclusive ?? Infinity))
  const quantities = unique(cells.map(cell => cell.quantity))
  const units = unique(cells.map(cell => cell.parameter))
  const find = (quantity, parameter) => cells.find(cell => key(cell.quantity) === key(quantity) && key(cell.parameter) === key(parameter))
  const lower = unit.toLowerCase()

  return <div className="matrix-grid-block">
    <div className="matrix-grid-scroll" role="region" aria-label={`${name} prices`} tabIndex={0}>
      <table className="matrix-grid">
        <thead>
          <tr>
            <th scope="col" rowSpan={2} className="matrix-grid-corner">Quantity</th>
            <th scope="colgroup" colSpan={units.length} className="matrix-grid-axis">{unit}</th>
          </tr>
          <tr>
            {units.map(range => <th scope="col" key={key(range)}>
              {rangeLabel(range)}<span className="sr-only"> {lower}</span>
            </th>)}
          </tr>
        </thead>
        <tbody>
          {quantities.map(quantity => <tr key={key(quantity)}>
            <th scope="row">{rangeLabel(quantity)}<span className="sr-only"> pieces</span></th>
            {units.map(parameter => {
              const cell = find(quantity, parameter)
              if (!cell) return <td key={key(parameter)} className="is-blank"><span aria-label="No price">—</span></td>
              if (!cell.available) return <td key={key(parameter)} className="is-unavailable">Not offered</td>
              if (cell.sale == null && cell.cost == null) return <td key={key(parameter)} className="is-blank">No price yet</td>
              return <td key={key(parameter)}>
                <span className="matrix-price">{rateLabel(cell.sale, currency)}</span>
                <span className="matrix-cost">Cost {rateLabel(cell.cost, currency)}</span>
              </td>
            })}
          </tr>)}
        </tbody>
      </table>
    </div>
    <p className="matrix-grid-note">Per piece. Client price on top, your cost below.</p>
  </div>
}

function OtherCharges({ rules, currency }) {
  const types = new Set(rules.map(rule => rule.type))
  const title = types.size > 1 ? 'Setup and extra charges' : types.has('setup') ? 'Setup charges' : 'Extra charges'
  return <article className="panel matrix-charge">
    <ChargeHead Icon={types.size > 1 || types.has('extra') ? Receipt : Wrench} title={title}
      chips={[{ text: 'Added on top of the price table' }]} />
    <div className="matrix-flat-scroll" role="region" aria-label={title} tabIndex={0}>
      <table className="matrix-flat">
        <thead>
          <tr>
            <th scope="col">Charge</th>
            <th scope="col">How it’s charged</th>
            <th scope="col" className="is-number">Client price</th>
            <th scope="col" className="is-number">Your cost</th>
          </tr>
        </thead>
        <tbody>
          {rules.map(rule => {
            const basis = basisLabel(rule)
            return <tr key={rule.id}>
              <th scope="row">
                <span className="matrix-flat-name">{chargeName(rule.id)}</span>
                <span className="matrix-flat-type">{chargeTypes[rule.type]?.title || rule.type}</span>
              </th>
              <td>{basis
                ? <>{basis}{rule.type === 'extra' && <span className="matrix-flat-type">Per piece</span>}</>
                : <span className="matrix-chip-warning">Not chosen yet</span>}</td>
              <td className="is-number"><span className="matrix-price">{rateLabel(rule.sale, currency)}</span></td>
              <td className="is-number matrix-cost">{rateLabel(rule.cost, currency)}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
  </article>
}
