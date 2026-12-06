import { useState } from 'react'
import { Action, Dialog, Field } from '../../workspace/Elements'
import { selectionLabel } from '../lineLabels'
import { optionLabel } from './quoteHelpers'
import { chargeName, chargeTypes } from '../../../utils/decorationRules'

/**
 * Collects one decoration choice ("print 2 colors on the front of the Crew tee").
 * Returns a plain "placement intent"; server versions are added at calculate time.
 */
export function AddDecorationDialog({ lines, options, locations, close, add }) {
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
  const [problem, setProblem] = useState('')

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
    if (!selectionIds.length) return setProblem('Choose at least one option to decorate.')
    if (!option) return setProblem('Choose a decoration.')
    if (!locationId) return setProblem('Choose where it goes.')
    if (!runRule) return setProblem('Choose the decoration type.')
    if (!Number.isInteger(count) || count < 1) return setProblem(`Enter the ${runRule.type === 'stitch' ? 'stitch count' : 'number of colors'}.`)
    add({
      placementId: crypto.randomUUID(),
      designKey: crypto.randomUUID(),
      designRevision: 1,
      lineId, selectionIds, matrixId, locationId, runRuleId,
      parameter: count,
      extraRuleId: extraRuleId || undefined,
      setupRuleId: setupRuleId || undefined,
      occurrenceId: setupRuleId ? crypto.randomUUID() : undefined,
    })
  }

  const extraRules = supportedRules(option, ['extra'])
  const setupRules = supportedRules(option, ['setup'])

  return <Dialog title="Add decoration" description="Choose the product, the decoration and where it goes." size="lg" close={close}>
    <form onSubmit={submit} className="project-line-form" noValidate>
      <Field label="Product" value={lineId} required onChange={event => changeLine(event.target.value)}>
        {lines.map(item => <option key={item._id} value={item._id}>{item.catalog.productName}</option>)}
      </Field>

      {line && <fieldset className="quote-fieldset">
        <legend>Options to decorate</legend>
        {line.selections.map(selection => <label key={selection.id} className="quote-check">
          <input type="checkbox" checked={selectionIds.includes(selection.id)} onChange={() => toggleSelection(selection.id)}
            disabled={!selection.demandEach} />
          <span>{selectionLabel(selection)} · {selection.demandEach ? `${selection.demandEach.toLocaleString()} pcs` : 'no quantity'}</span>
        </label>)}
      </fieldset>}

      <div className="quote-form-grid">
        <Field label="Decoration" value={matrixId} required onChange={event => changeDecoration(event.target.value)}>
          <option value="">Choose a decoration</option>
          {options.map(item => <option key={item.matrixId} value={item.matrixId}>{optionLabel(item)}</option>)}
        </Field>
        <Field label="Location" value={locationId} required onChange={event => setLocationId(event.target.value)}>
          <option value="">Choose a location</option>
          {locations.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </Field>
        {option && <Field label="Decoration type" value={runRuleId} required onChange={event => setRunRuleId(event.target.value)}>
          <option value="">Choose a type</option>
          {runRules.map(rule => <option key={rule.id} value={rule.id}>{chargeTypes[rule.type].short} · {chargeName(rule.id)}</option>)}
        </Field>}
        {runRule && <Field label={runRule.type === 'stitch' ? 'Stitch count' : 'Number of colors'} type="number" min={1} step={1}
          value={parameter} required onChange={event => setParameter(event.target.value)} />}
        {setupRules.length > 0 && <Field label="Setup charge" value={setupRuleId} onChange={event => setSetupRuleId(event.target.value)}>
          <option value="">No setup charge</option>
          {setupRules.map(rule => <option key={rule.id} value={rule.id}>{chargeName(rule.id)}</option>)}
        </Field>}
        {extraRules.length > 0 && <Field label="Extra charge" value={extraRuleId} onChange={event => setExtraRuleId(event.target.value)}>
          <option value="">No extra charge</option>
          {extraRules.map(rule => <option key={rule.id} value={rule.id}>{chargeName(rule.id)}</option>)}
        </Field>}
      </div>

      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close}>Cancel</Action>
        <Action type="submit">Add decoration</Action>
      </div>
    </form>
  </Dialog>
}


function supportedRules(option, types) {
  return (option?.rules || []).filter(rule => rule.supported && types.includes(rule.type))
}

function defaultSelections(line) {
  return (line?.selections || []).filter(selection => selection.demandEach > 0).map(selection => selection.id)
}
