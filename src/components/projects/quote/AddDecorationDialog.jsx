import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { readData } from '../../../services/workspace'
import { Action, Dialog, Field } from '../../workspace/Elements'
import { ReferenceEntryEditor } from '../../masterData/ReferenceEntryEditor'
import { MatrixEditor } from '../../decorationMatrices/MatrixEditor'
import { selectionLabel } from '../lineLabels'
import { optionLabel } from './quoteHelpers'
import { chargeName, chargeTypes } from '../../../utils/decorationRules'

// Positions are stored as "decoration locations" in master data.
const locationCategory = {
  label: 'Decoration locations',
  singular: 'position',
  article: 'a',
}

/**
 * Collects one customization ("print 2 colors on the front of the Crew tee").
 * Returns a plain "placement intent" plus a short label for the confirmation;
 * server versions are added at calculate time.
 */
export function AddDecorationDialog({ lines, options, locations, optionsBusy = false, reloadOptions, reloadLocations, close, add }) {
  const [lineId, setLineId] = useState(lines[0]?._id || '')
  const line = lines.find(item => item._id === lineId)
  const [selectionIds, setSelectionIds] = useState(() => defaultSelections(lines[0]))
  const [matrixId, setMatrixId] = useState(options.length === 1 ? options[0].matrixId : '')
  const option = options.find(item => item.matrixId === matrixId)
  const runRules = supportedRules(option, ['color', 'stitch'])
  const [runRuleId, setRunRuleId] = useState(runRules.length === 1 ? runRules[0].id : '')
  const runRule = runRules.find(rule => rule.id === runRuleId)
  const [parameter, setParameter] = useState('1')
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : '')
  const [extraRuleId, setExtraRuleId] = useState('')
  const [setupRuleId, setSetupRuleId] = useState('')
  const workspace = useWorkspace()
  const [problem, setProblem] = useState('')
  const [note, setNote] = useState('')
  const [creating, setCreating] = useState(null)
  const [matrix, setMatrix] = useState(null)
  const [addedLocations, setAddedLocations] = useState([])
  const [refreshing, setRefreshing] = useState('')
  const canCreate = workspace.owner && workspace.writesAllowed
  const locationChoices = [
    ...addedLocations.filter(item => !locations.some(location => location.id === item.id)),
    ...locations,
  ]

  function changeLine(value) {
    setLineId(value)
    setSelectionIds(defaultSelections(lines.find(item => item._id === value)))
  }

  function changeDecoration(value) {
    setMatrixId(value)
    const rules = supportedRules(options.find(item => item.matrixId === value), ['color', 'stitch'])
    setRunRuleId(rules.length === 1 ? rules[0].id : '')
    setExtraRuleId('')
    setSetupRuleId('')
  }

  function toggleSelection(id) {
    setSelectionIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  }

  function submit(event) {
    event.preventDefault()
    const count = Number(parameter)
    if (!line) return setProblem('Choose a product.')
    if (!selectionIds.length) return setProblem('Choose at least one size or color to customize.')
    if (!locationId) return setProblem('Choose where on the product it goes.')
    if (!option) return setProblem('Choose the printing or embroidery method.')
    if (!runRule) return setProblem('Choose how it is priced.')
    if (!Number.isInteger(count) || count < 1) return setProblem(`Enter the ${runRule.type === 'stitch' ? 'stitch count' : 'number of colors'}.`)
    const location = locationChoices.find(item => item.id === locationId)
    const amount = runRule.type === 'stitch' ? `${count.toLocaleString()} stitches` : `${count} color${count === 1 ? '' : 's'}`
    add({
      placementId: crypto.randomUUID(),
      designKey: crypto.randomUUID(),
      designRevision: 1,
      lineId, selectionIds, matrixId, locationId, runRuleId,
      parameter: count,
      extraRuleId: extraRuleId || undefined,
      setupRuleId: setupRuleId || undefined,
      occurrenceId: setupRuleId ? crypto.randomUUID() : undefined,
    }, `${line.catalog.productName} · ${location?.label || 'position'} (${option.method?.label || option.name}, ${amount})`)
  }

  const extraRules = supportedRules(option, ['extra'])
  const setupRules = supportedRules(option, ['setup'])

  async function refresh(kind) {
    setRefreshing(kind)
    setNote('')
    try {
      if (kind === 'options') await reloadOptions()
      else await reloadLocations()
    } catch (error) {
      setNote(error?.message || 'Could not refresh. Try again.')
    } finally {
      setRefreshing('')
    }
  }

  async function openMatrix(matrixId) {
    setNote('')
    setRefreshing('matrix')
    try {
      const current = matrixId ? await readData(`${workspace.base}/decoration-matrices/${matrixId}`) : null
      setMatrix(current)
      setCreating(matrixId ? 'type' : 'decoration')
    } catch (error) {
      setNote(error?.message || 'Could not open that decoration.')
    } finally {
      setRefreshing('')
    }
  }

  function matrixSaved() {
    setCreating(null)
    setMatrix(null)
    setNote('Saved. Publish it under Decoration matrices, then click the refresh icon next to “Method” to use it here.')
    reloadOptions()
  }

  return <Dialog title="Add printing or embroidery" description="Pick the product, where the design goes, and how it’s applied." size="lg" close={close}>
    <form onSubmit={submit} className="project-line-form" noValidate>
      <Field label="Product" value={lineId} required onChange={event => changeLine(event.target.value)}>
        {lines.map(item => <option key={item._id} value={item._id}>{item.catalog.productName}</option>)}
      </Field>

      {line && <fieldset className="quote-fieldset">
        <legend>Sizes and colors to customize</legend>
        {line.selections.map(selection => <label key={selection.id} className="quote-check">
          <input type="checkbox" checked={selectionIds.includes(selection.id)} onChange={() => toggleSelection(selection.id)}
            disabled={!selection.demandEach} />
          <span>{selectionLabel(selection)} · {selection.demandEach ? `${selection.demandEach.toLocaleString()} pcs` : 'no quantity'}</span>
        </label>)}
      </fieldset>}

      <div className="quote-form-grid">
        <ChoiceField label="Where on the product" required value={locationId} onChange={event => setLocationId(event.target.value)}
          hint="For example: left chest, full back."
          canAdd={canCreate} addLabel="Add a new position" onAdd={() => setCreating('location')}
          refreshLabel="Refresh positions" refreshing={refreshing === 'locations'} onRefresh={() => refresh('locations')}>
          <option value="">Choose a position</option>
          {locationChoices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </ChoiceField>
        <ChoiceField label="Method" required value={matrixId} onChange={event => changeDecoration(event.target.value)}
          hint="Printing, embroidery or another method from your price lists."
          canAdd={canCreate} addLabel="Add a new method" onAdd={() => openMatrix(null)}
          refreshLabel="Refresh methods" refreshing={optionsBusy || refreshing === 'options'} onRefresh={() => refresh('options')}>
          <option value="">Choose a method</option>
          {options.map(item => <option key={item.matrixId} value={item.matrixId}>{optionLabel(item)}</option>)}
        </ChoiceField>
        {option && <ChoiceField label="Priced by" required value={runRuleId} onChange={event => setRunRuleId(event.target.value)}
          canAdd={canCreate} addLabel="Add a new price option" onAdd={() => openMatrix(option.matrixId)}
          adding={refreshing === 'matrix'}
          refreshLabel="Refresh price options" refreshing={optionsBusy || refreshing === 'options'} onRefresh={() => refresh('options')}>
          <option value="">Choose how it’s priced</option>
          {runRules.map(rule => <option key={rule.id} value={rule.id}>{chargeTypes[rule.type].short} · {chargeName(rule.id)}</option>)}
        </ChoiceField>}
        {runRule && <Field label={runRule.type === 'stitch' ? 'Stitch count' : 'Number of colors'} type="number" min={1} step={1}
          value={parameter} required onChange={event => setParameter(event.target.value)}
          hint={runRule.type === 'stitch' ? 'Your decorator can tell you this from the logo file.' : 'Count each ink color in the design.'} />}
        {setupRules.length > 0 && <Field label="Setup fee" value={setupRuleId} onChange={event => setSetupRuleId(event.target.value)}
          hint="Optional · A one-time charge, for example for screens or digitizing.">
          <option value="">No setup fee</option>
          {setupRules.map(rule => <option key={rule.id} value={rule.id}>{chargeName(rule.id)}</option>)}
        </Field>}
        {extraRules.length > 0 && <Field label="Extra charge" value={extraRuleId} onChange={event => setExtraRuleId(event.target.value)} hint="Optional">
          <option value="">No extra charge</option>
          {extraRules.map(rule => <option key={rule.id} value={rule.id}>{chargeName(rule.id)}</option>)}
        </Field>}
      </div>

      {note && <p className="muted quote-field-note" role="status">{note}</p>}
      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close}>Cancel</Action>
        <Action type="submit">Add customization</Action>
      </div>
    </form>
    {creating === 'location' && createPortal(
      <ReferenceEntryEditor
        base={`${workspace.base}/master-data/decoration_location`}
        entry={{}}
        category={locationCategory}
        close={() => setCreating(null)}
        saved={entry => {
          setCreating(null)
          if (entry?.id) {
            setAddedLocations(current => [{ id: entry.id, label: entry.label, revision: entry.revision ?? 0 }, ...current])
            setLocationId(entry.id)
            setNote(`“${entry.label}” was added and selected.`)
          }
          reloadLocations().catch(() => {})
        }}
      />,
      document.body,
    )}
    {(creating === 'decoration' || creating === 'type') && createPortal(
      <MatrixEditor
        base={`${workspace.base}/decoration-matrices`}
        matrix={creating === 'type' ? matrix : null}
        close={() => { setCreating(null); setMatrix(null) }}
        saved={matrixSaved}
      />,
      document.body,
    )}
  </Dialog>
}

function ChoiceField({ label, canAdd, addLabel, onAdd, adding = false, refreshLabel, onRefresh, refreshing, children, ...fieldProps }) {
  return <div className={canAdd ? 'quote-field has-add' : 'quote-field'}>
    <div className="quote-field-tools">
      {canAdd && <Action className="quote-field-tool" variant="icon-button" aria-label={addLabel} title={addLabel}
        disabled={adding || refreshing} onClick={onAdd}>
        <Plus size={15} aria-hidden="true" />
      </Action>}
      <Action className="quote-field-tool" variant="icon-button" aria-label={refreshLabel} title={refreshLabel}
        disabled={refreshing} onClick={onRefresh}>
        <RefreshCw size={14} className={refreshing ? 'spin' : ''} aria-hidden="true" />
      </Action>
    </div>
    <Field label={label} {...fieldProps}>{children}</Field>
  </div>
}


function supportedRules(option, types) {
  return (option?.rules || []).filter(rule => rule.supported && types.includes(rule.type))
}

function defaultSelections(line) {
  return (line?.selections || []).filter(selection => selection.demandEach > 0).map(selection => selection.id)
}
