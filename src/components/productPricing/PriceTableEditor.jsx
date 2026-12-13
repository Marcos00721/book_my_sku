import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { Button } from '../common/Button'
import { TextField } from '../common/TextField'
import { Empty, ErrorNotice, Loading } from '../workspace/Elements'
import {
  buildPriceTables,
  newPriceBreak,
  priceTablesToEditor,
  priceTableValues,
  roundedDecimal,
} from '../../utils/priceTable'
import './price-tables.css'

const blockerMessage = (blocker) =>
  ({
    NET_UNKNOWN: 'Enter the missing cost.',
    SALE_UNKNOWN: 'Enter a price or margin %.',
    PROCUREMENT_UNCONFIRMED:
      'Open the Variants tab and save your variants before making pricing current.',
    PUBLISH_PERMISSION_REQUIRED:
      'Someone with pricing publish access must save to make these prices current.',
  })[blocker.code || blocker] ||
  'Review product setup and pricing before making these prices current.'

export function PriceTableEditor(props) {
  const [generation, setGeneration] = useState(0)
  const [receipt, setReceipt] = useState(null)
  return (
    <PriceTableWorkspace
      {...props}
      key={generation}
      receipt={receipt}
      setReceipt={setReceipt}
      reload={() => setGeneration((value) => value + 1)}
    />
  )
}

function PriceTableWorkspace({
  path,
  product,
  edit,
  preview,
  cost,
  legacy,
  receipt,
  setReceipt,
  reload,
  onSaved,
}) {
  const workspace = useWorkspace()
  const resource = useResource(
    preview && product.status !== 'archived' ? `${path}/pricing/tables` : null,
  )
  if (product.status === 'archived')
    return (
      <Empty title="Pricing is unavailable for archived products">
        Restore the product to view its pricing.
      </Empty>
    )
  // Existing records retain the established editor until their terms are explicitly adopted.
  if (!preview) return legacy
  if (resource.data?.blocker === 'PRICE_TABLE_ADOPTION_REQUIRED')
    return (
      <>
        <p className="notice">
          This product has pricing saved in the previous format. Review it
          below; it needs to be converted before using the simple price tables.
        </p>
        {legacy}
      </>
    )
  if (resource.loading) return <Loading label="Loading pricing…" />
  if (resource.error)
    return <ErrorNotice error={resource.error} retry={reload} />
  if (!Array.isArray(resource.data?.eligibleVariantIds))
    return (
      <ErrorNotice
        error={{ message: 'Pricing could not be loaded. Reload to try again.' }}
        retry={reload}
      />
    )
  const editable =
    edit && cost && workspace.canWrite('products.edit')
  return (
    <div className="product-pricing simple-pricing">
      {receipt && (
        <div className="notice" role="status">
          <p>
            {receipt.outcome === 'current'
              ? receipt.current
                ? 'Pricing saved and current.'
                : 'Pricing removed.'
              : receipt.outcome === 'draft'
                ? 'Draft saved. Current prices have not changed.'
                : 'Pricing is already saved. Review any remaining requirements below.'}
          </p>
          {receipt.blockers?.length > 0 && (
            <ul>
              {receipt.blockers.map((blocker, i) => (
                <li key={i}>
                  {blockerMessage(blocker)}
                  {blocker.from ? ` (Qty ${blocker.from}+)` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!resource.data.eligibleVariantIds.length && (
        <p className="notice">Save your variants in the Variants tab first.</p>
      )}
      <PriceTablesForm
        key={JSON.stringify([path, resource.data, editable])}
        path={path}
        data={resource.data}
        editable={editable}
        cost={cost}
        reload={reload}
        saved={(result) => {
          setReceipt(result)
          reload()
          onSaved?.(result)
        }}
      />
    </div>
  )
}

/** One price list for every variant, starting with a single empty row. */
function freshTable() {
  return {
    key: crypto.randomUUID(),
    name: 'Standard',
    mode: 'all',
    variantIds: [],
    breaks: [newPriceBreak()],
  }
}

function PriceTablesForm({ path, data, editable, cost, reload, saved }) {
  const eligible = data.eligibleVariantIds
  const initial = editable && data.draft !== null ? data.draft : data.current
  const [startingTables] = useState(() => {
    const loaded = initial?.length ? priceTablesToEditor(initial, editable ? eligible : null) : []
    return loaded.length ? loaded : editable && eligible.length ? [freshTable()] : []
  })
  const [tables, setTables] = useState(startingTables)
  const [validation, setValidation] = useState('')
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const dirty = JSON.stringify(tables) !== JSON.stringify(startingTables)
  const conflict = [
    'STALE_SOURCES',
    'PRICE_TABLE_VARIANT_UNAVAILABLE',
    'PRICE_TABLE_ADOPTION_REQUIRED',
    'IDEMPOTENCY_CONFLICT',
  ].includes(mutation.error?.code)

  function update(key, change) {
    mutation.reset()
    setValidation('')
    setTables((current) =>
      current.map((table) =>
        table.key === key ? { ...table, ...change } : table,
      ),
    )
  }
  async function save(event) {
    event.preventDefault()
    if (locked || conflict) return
    let payload
    try {
      payload = {
        productRevision: data.productRevision,
        source: data.source,
        tables: buildPriceTables(tables, eligible),
      }
      setValidation('')
    } catch (error) {
      setValidation(error.message)
      return
    }
    const result = await mutation.run('post', path + '/pricing/tables', payload)
    if (result) saved(result.data)
  }
  function addRow(table) {
    update(table.key, {
      breaks: [
        ...table.breaks,
        newPriceBreak((Number(table.breaks.at(-1)?.from) || 0) + 1),
      ],
    })
  }
  const addButton = (table) => (
    <Button
      className="simple-price-add"
      variant="ghost"
      disabled={locked || conflict}
      onClick={() => addRow(table)}
    >
      <Plus size={16} aria-hidden="true" />
      Add row
    </Button>
  )
  return (
    <form className="simple-pricing-form" onSubmit={save}>
      <fieldset disabled={!editable || locked || conflict}>
        {tables.map((table, index) => (
          <section
            className="simple-price-table"
            key={table.key}
            aria-label={'Price table ' + (index + 1)}
          >
            {/* Products priced before one list covered every variant. */}
            {tables.length > 1 && (
              <h3 className="simple-price-table-name">{table.name}</h3>
            )}
            <PriceGrid
              table={table}
              index={index}
              editable={editable}
              cost={cost}
              change={(breaks) => update(table.key, { breaks })}
            />
            {editable && tables.length > 1 && addButton(table)}
          </section>
        ))}
        {!tables.length && !editable && (
          <Empty title="No prices yet">
            Prices will appear here once they are saved.
          </Empty>
        )}
      </fieldset>
      {validation && (
        <p className="notice error-notice" role="alert">
          {validation}
        </p>
      )}
      <ErrorNotice
        error={mutation.error}
        retry={conflict ? reload : undefined}
      />
      {mutation.uncertain && (
        <div className="notice">
          <p>The save could not be confirmed.</p>
          <Button
            variant="secondary"
            disabled={mutation.pending}
            onClick={async () => {
              const result = await mutation.run()
              if (result) saved(result.data)
            }}
          >
            Retry save
          </Button>
        </div>
      )}
      {editable && eligible.length > 0 && (
        <div className="simple-pricing-footer">
          {tables.length === 1 && addButton(tables[0])}
          <Button type="submit" disabled={locked || conflict || !dirty}>
            {mutation.pending ? 'Saving…' : 'Save pricing'}
          </Button>
        </div>
      )}
    </form>
  )
}

/** Margin per item as money, e.g. $8.00 or -$0.50. */
function money(value) {
  if (value === '') return '—'
  const rounded = roundedDecimal(value)
  const [whole, fraction = ''] = rounded.replace('-', '').split('.')
  return `${rounded.startsWith('-') ? '-' : ''}$${whole}.${fraction.padEnd(2, '0')}`
}

function PriceGrid({ table, index, editable, cost, change }) {
  const label = (field, position) =>
    field + ', table ' + (index + 1) + ', break ' + (position + 1)
  function updateRow(key, fields) {
    change(
      table.breaks.map((row) =>
        row.key === key ? { ...row, ...fields } : row,
      ),
    )
  }
  const columns = cost
    ? ['Qty', 'Cost', 'Margin', 'Margin %', 'Price']
    : ['Qty', 'Price']
  return (
    <div
      className={'simple-price-grid' + (cost ? '' : ' simple-price-grid-sale')}
      role="group"
      aria-label={'Quantity pricing for table ' + (index + 1)}
    >
      {/* Fields carry their own labels; these headings are visual only. */}
      <div className="simple-price-head" aria-hidden="true">
        {columns.map((name) => (
          <span key={name}>{name}</span>
        ))}
        <span />
      </div>
      <div className="simple-price-rows">
        {table.breaks.map((row, position) => {
          const values = priceTableValues(row)
          const margin = money(values.marginAmount)
          const editIntent = (driver) => (event) =>
            updateRow(row.key, { driver, value: event.target.value })
          return (
            <div className="simple-price-row" key={row.key}>
              <TextField
                label="Qty"
                aria-label={label('Qty', position)}
                inputMode="numeric"
                value={row.from}
                onChange={(event) =>
                  updateRow(row.key, { from: event.target.value })
                }
              />
              {cost && (
                <TextField
                  label="Cost"
                  aria-label={label('Cost', position)}
                  inputMode="decimal"
                  prefix="$"
                  placeholder="0.00"
                  value={row.cost}
                  onChange={(event) =>
                    updateRow(row.key, { cost: event.target.value })
                  }
                />
              )}
              {cost && (
                <div className="simple-price-margin">
                  <span className="simple-price-margin-label" aria-hidden="true">
                    Margin
                  </span>
                  <output
                    aria-label={label('Margin amount', position)}
                    className={
                      'simple-price-margin-value' +
                      (values.marginAmount === ''
                        ? ' is-empty'
                        : margin.startsWith('-')
                          ? ' is-loss'
                          : '')
                    }
                  >
                    {margin}
                  </output>
                </div>
              )}
              {cost && (
                <TextField
                  label="Margin %"
                  aria-label={label('Margin %', position)}
                  inputMode="decimal"
                  placeholder="Auto"
                  value={
                    row.driver === 'margin'
                      ? row.value
                      : roundedDecimal(values.marginPercent)
                  }
                  onInput={editIntent('margin')}
                  onChange={editIntent('margin')}
                />
              )}
              <TextField
                label="Price"
                aria-label={label('Price', position)}
                inputMode="decimal"
                prefix="$"
                placeholder="0.00"
                value={row.driver === 'price' ? row.value : values.price}
                onInput={editIntent('price')}
                onChange={editIntent('price')}
              />
              <div className="simple-price-remove">
                {editable && table.breaks.length > 1 && (
                  <Button
                    variant="ghost"
                    aria-label={label('Remove row', position)}
                    title="Remove row"
                    onClick={() =>
                      change(
                        table.breaks.filter((item) => item.key !== row.key),
                      )
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    <span className="simple-price-remove-text">Remove</span>
                  </Button>
                )}
              </div>
              {values.error && (
                <p className="simple-price-row-error" role="alert">
                  {values.error}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
