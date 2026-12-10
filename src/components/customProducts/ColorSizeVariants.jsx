import { useState } from 'react'
import { X } from 'lucide-react'
import { Action, ErrorNotice, Field, Loading } from '../workspace/Elements'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import {
  ITEM_UNITS,
  optionKey,
  packagingFix,
  readAllVariants,
  tupleKey,
} from './variantHelpers'

const clean = (value) => value.trim().normalize('NFC')
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase()
const isColor = (label) => /^(color|colour)$/i.test(label.trim())
const isSize = (label) => /^size$/i.test(label.trim())
const PACKAGING_REASON = 'Packaging set to single items'

function savedConfiguration(product) {
  const saved = product.configuration
  const resolved = saved && saved.mode !== 'unresolved'
  return {
    mode: resolved ? saved.mode : 'unresolved',
    dimensions: resolved
      ? saved.dimensions.map(({ id, label, values }) => ({
          id,
          label,
          values: values.map((value) => ({ id: value.id, label: value.label })),
        }))
      : [],
    customIdentification: saved?.customIdentification ?? null,
  }
}

/** Saved options, plus an empty Color and Size so both can always be filled. */
function startGroups(configuration) {
  const groups = structuredClone(configuration.dimensions)
  for (const [name, matches] of [
    ['Color', isColor],
    ['Size', isSize],
  ])
    if (!groups.some((group) => matches(group.label)))
      groups.push({ id: optionKey(name, groups), label: name, values: [] })
  return groups
}

// Accepts one value or several separated by commas, e.g. "S, M, L".
function withValues(group, text, original) {
  const labels = text.split(',').map(clean).filter(Boolean)
  if (!labels.length) throw new Error('Type a value to add.')
  const values = [...group.values]
  for (const label of labels) {
    if (label.length > 80) throw new Error('Use 80 characters or fewer.')
    if (values.some((value) => same(value.label, label))) continue
    // Re-adding a removed value keeps its saved identity.
    const known = original?.values.find((value) => same(value.label, label))
    values.push({
      id:
        known?.id ||
        optionKey(label, [...values, ...(original?.values || [])]),
      label: known?.label || label,
    })
  }
  if (values.length === group.values.length)
    throw new Error(`${labels[0]} is already added.`)
  return { ...group, values }
}

/**
 * What the save must send. Every color comes in every size. A draft adds the
 * missing combinations and retires the ones that no longer exist; an active
 * product keeps its options and only confirms missing packaging.
 */
function buildPlan({ groups, live, initial, draft }) {
  const dimensions = draft
    ? groups
        .filter((group) => group.values.length)
        .map(({ id, label, values }) => ({
          id,
          label: label.trim(),
          values: values.map((value) => ({ id: value.id, label: value.label })),
        }))
    : initial.dimensions
  const configuration = {
    mode: dimensions.length ? 'variants' : 'single',
    dimensions,
    customIdentification: initial.customIdentification,
  }
  const combos = dimensions.reduce(
    (rows, dimension) =>
      rows.flatMap((row) =>
        dimension.values.map((value) => [
          ...row,
          { dimensionId: dimension.id, valueId: value.id },
        ]),
      ),
    [[]],
  )
  const keys = new Set(combos.map((combo) => tupleKey(combo)))
  const kept = []
  // Saved variants that no longer fit must be retired before the options
  // themselves can change.
  const stale = []
  for (const variant of live)
    if (!draft || keys.has(tupleKey(variant.selections))) kept.push(variant)
    else stale.push(variant)
  const keptKeys = new Set(kept.map((variant) => tupleKey(variant.selections)))
  const adds = draft
    ? combos.filter((combo) => !keptKeys.has(tupleKey(combo)))
    : []
  const fixes = kept
    .map((variant) => ({ variant, units: packagingFix(variant.units) }))
    .filter((fix) => fix.units)
  const specifications = [
    ...fixes.map(({ variant, units }) => ({
      action: 'correct',
      variantId: variant.id,
      samePhysicalVariant: true,
      reason: PACKAGING_REASON,
      units,
    })),
    ...adds.map((selections) => ({
      action: 'add',
      selections,
      units: ITEM_UNITS,
    })),
  ]
  const changed =
    draft && JSON.stringify(configuration) !== JSON.stringify(initial)
  return {
    changed,
    stale,
    first: stale.length
      ? {
          specifications: stale.map((variant) => ({
            action: 'archive',
            variantId: variant.id,
          })),
        }
      : null,
    catalog:
      changed || specifications.length
        ? {
            ...(changed ? { configuration } : {}),
            ...(specifications.length ? { specifications } : {}),
          }
        : null,
  }
}

/** A product's colors and sizes. Drafts can change them; saving creates every combination. */
export function ColorSizeVariants({ path, product, draft, saved }) {
  const variants = useResource(`${path}/variants?status=selectable`, {
    load: readAllVariants,
  })
  if (!variants.data)
    return variants.loading ? (
      <Loading label="Loading variants…" />
    ) : (
      <ErrorNotice error={variants.error} retry={variants.reload} />
    )
  return (
    <Editor
      path={path}
      product={product}
      draft={draft}
      savedVariants={variants.data.items}
      saved={saved}
    />
  )
}

function Editor({ path, product, draft, savedVariants, saved }) {
  const [initial] = useState(() => savedConfiguration(product))
  const [groups, setGroups] = useState(() => startGroups(initial))
  const [inputs, setInputs] = useState({})
  const [errors, setErrors] = useState({})
  const [revision, setRevision] = useState(product.revision)
  const [retired, setRetired] = useState([])
  // Retiring variants that no longer fit and saving the rest are separate
  // requests, so each keeps its own retry state.
  const retireStep = useMutation()
  const saveStep = useMutation()
  const mutation =
    retireStep.pending || retireStep.uncertain || retireStep.error
      ? retireStep
      : saveStep
  const locked = mutation.pending || mutation.uncertain
  const live = savedVariants.filter((variant) => !retired.includes(variant.id))
  const plan = buildPlan({ groups, live, initial, draft })
  const typing = Object.values(inputs).some((value) => value?.trim())
  const dirty = Boolean(plan.catalog || plan.first || typing)
  const untouched =
    !typing && JSON.stringify(groups) === JSON.stringify(startGroups(initial))
  const original = (id) => initial.dimensions.find((row) => row.id === id)

  const color = groups.find((group) => isColor(group.label))
  const size = groups.find((group) => isSize(group.label))
  const others = groups.filter((group) => group !== color && group !== size)

  function patchGroup(id, change) {
    setGroups((current) =>
      current.map((group) => (group.id === id ? change(group) : group)),
    )
  }
  function add(group) {
    try {
      const next = withValues(group, inputs[group.id] || '', original(group.id))
      patchGroup(group.id, () => next)
      setInputs((current) => ({ ...current, [group.id]: '' }))
      setErrors((current) => ({ ...current, [group.id]: '' }))
    } catch (error) {
      setErrors((current) => ({ ...current, [group.id]: error.message }))
    }
  }
  function remove(group, value) {
    patchGroup(group.id, (row) => ({
      ...row,
      values: row.values.filter((entry) => entry.id !== value.id),
    }))
  }

  async function submit(event) {
    event.preventDefault()
    // Include values that were typed but not added yet.
    let nextGroups = groups
    const nextErrors = {}
    for (const group of groups) {
      if (!inputs[group.id]?.trim()) continue
      try {
        const next = withValues(group, inputs[group.id], original(group.id))
        nextGroups = nextGroups.map((row) => (row.id === group.id ? next : row))
      } catch (error) {
        nextErrors[group.id] = error.message
      }
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    if (nextGroups !== groups) {
      setGroups(nextGroups)
      setInputs({})
    }
    const next = buildPlan({ groups: nextGroups, live, initial, draft })
    let expectedRevision = revision
    if (next.first) {
      const done = await retireStep.run('patch', path, {
        expectedRevision,
        catalog: next.first,
      })
      if (!done) return
      expectedRevision = done.data?.revision ?? expectedRevision + 1
      setRevision(expectedRevision)
      setRetired((current) => [
        ...current,
        ...next.stale.map((variant) => variant.id),
      ])
    }
    if (!next.catalog) return saved()
    if (
      await saveStep.run('patch', path, {
        expectedRevision,
        catalog: next.catalog,
      })
    )
      saved()
  }

  const footer = (draft || plan.catalog || locked) && (
    <div className="color-size-footer">
      {untouched && !plan.changed && plan.catalog && (
        <p className="color-size-hint" role="status">
          Some saved variants need updating. Save to finish.
        </p>
      )}
      <Action
        type="submit"
        disabled={mutation.pending || (!dirty && !mutation.uncertain)}
      >
        {mutation.pending
          ? 'Saving…'
          : mutation.uncertain
            ? 'Retry same request'
            : 'Save variants'}
      </Action>
    </div>
  )

  if (!draft)
    return (
      <form className="color-size-form" onSubmit={submit}>
        <ColorSizeSummary configuration={product.configuration} />
        <p className="color-size-hint">
          Colors and sizes can be changed while the product is a draft.
        </p>
        {footer}
        <ErrorNotice error={mutation.error} />
      </form>
    )

  return (
    <form className="color-size-form" onSubmit={submit}>
      <fieldset disabled={locked} className="color-size-grid">
        {[
          [color, 'Color', 'e.g. Red, Navy'],
          [size, 'Size', 'e.g. S, M, L'],
        ].map(([group, name, placeholder]) => (
          <section className="color-size-option" key={name} aria-label={name}>
            <div className="color-size-input">
              <Field
                label={name}
                placeholder={placeholder}
                value={inputs[group.id] || ''}
                aria-invalid={errors[group.id] ? true : undefined}
                onChange={(event) => {
                  setInputs((current) => ({
                    ...current,
                    [group.id]: event.target.value,
                  }))
                  setErrors((current) => ({ ...current, [group.id]: '' }))
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    add(group)
                  }
                }}
              />
              <Action
                variant="secondary"
                aria-label={`Add ${name.toLowerCase()}`}
                disabled={!inputs[group.id]?.trim()}
                onClick={() => add(group)}
              >
                Add
              </Action>
            </div>
            {errors[group.id] && (
              <p className="color-size-error" role="alert">
                {errors[group.id]}
              </p>
            )}
            <Values group={group} name={name} remove={remove} />
          </section>
        ))}
        {/* Options saved before only colors and sizes were offered. */}
        {others.map((group) => (
          <section
            className="color-size-option"
            key={group.id}
            aria-label={group.label}
          >
            <strong>{group.label}</strong>
            <Values group={group} name={group.label} remove={remove} />
          </section>
        ))}
      </fieldset>
      {footer}
      <ErrorNotice error={mutation.error} />
    </form>
  )
}

function Values({ group, name, remove }) {
  return (
    <ul className="color-size-values" aria-label={`${name} values`}>
      {group.values.map((value) => (
        <li key={value.id}>
          <span>{value.label}</span>
          {remove && (
            <button
              type="button"
              aria-label={`Remove ${name.toLowerCase()} ${value.label}`}
              onClick={() => remove(group, value)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Read-only colors and sizes, for products that cannot be changed here. */
export function ColorSizeSummary({ configuration }) {
  const groups = startGroups(savedConfiguration({ configuration }))
  const color = groups.find((group) => isColor(group.label))
  const size = groups.find((group) => isSize(group.label))
  return (
    <div className="color-size-grid">
      {[
        [color, 'Color'],
        [size, 'Size'],
        ...groups
          .filter((group) => group !== color && group !== size)
          .map((group) => [group, group.label]),
      ].map(([group, name]) => (
        <section className="color-size-option" key={group.id} aria-label={name}>
          <strong>{name}</strong>
          {group.values.length ? (
            <Values group={group} name={name} />
          ) : (
            <p className="color-size-empty">None</p>
          )}
        </section>
      ))}
    </div>
  )
}
