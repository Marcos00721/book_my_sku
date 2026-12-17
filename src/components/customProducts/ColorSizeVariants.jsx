import { useRef, useState } from 'react'
import { Layers, Palette, Plus, Ruler, Tag, X } from 'lucide-react'
import {
  Action,
  ErrorNotice,
  Field,
  Loading,
  SectionHeading,
} from '../workspace/Elements'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { colorSwatch } from './colorSwatch'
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
    added: adds.length,
    total: kept.length + adds.length,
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

  const footer = (
    <div className="color-size-footer">
      <VariantSummary groups={draft ? groups : initial.dimensions} plan={plan}>
        {untouched && !plan.changed && plan.catalog
          ? 'Some saved variants need updating. Save to finish.'
          : null}
      </VariantSummary>
      {(draft || plan.catalog || locked) && (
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
      )}
    </div>
  )

  if (!draft)
    return (
      <form className="color-size-form" onSubmit={submit}>
        {/* The server only changes colors and sizes on drafts, so say why and what to do instead. */}
        <ColorSizeSummary
          configuration={product.configuration}
          description="Colors and sizes are locked while the product is active, so quotes stay correct. To change them, archive the product and restore it as a draft, or make a copy."
        />
        {footer}
        <ErrorNotice error={mutation.error} />
      </form>
    )

  return (
    <form className="color-size-form" onSubmit={submit}>
      <SectionHeading
        title="Colors and sizes"
        description="Type a name and press Enter. Use commas to add several at once."
      />
      <fieldset disabled={locked} className="color-size-grid">
        {[
          [color, 'Color', 'e.g. Red, Navy'],
          [size, 'Size', 'e.g. S, M, L'],
        ].map(([group, name, placeholder]) => (
          <OptionCard key={name} group={group} name={name} remove={remove}>
            <OptionInput
              name={name}
              placeholder={placeholder}
              value={inputs[group.id] || ''}
              error={errors[group.id]}
              onChange={(value) => {
                setInputs((current) => ({ ...current, [group.id]: value }))
                setErrors((current) => ({ ...current, [group.id]: '' }))
              }}
              onAdd={() => add(group)}
            />
          </OptionCard>
        ))}
        {/* Options saved before only colors and sizes were offered. */}
        {others.map((group) => (
          <OptionCard
            key={group.id}
            group={group}
            name={group.label}
            remove={remove}
          />
        ))}
      </fieldset>
      {footer}
      <ErrorNotice error={mutation.error} />
    </form>
  )
}

function OptionInput({ name, placeholder, value, error, onChange, onAdd }) {
  const input = useRef(null)
  return (
    <div className="color-size-input">
      <Field
        ref={input}
        aria-label={name}
        placeholder={placeholder}
        autoComplete="off"
        value={value}
        error={error}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onAdd()
          }
        }}
      />
      <Action
        variant="secondary"
        aria-label={`Add ${name.toLowerCase()}`}
        disabled={!value.trim()}
        onClick={() => {
          onAdd()
          // Adding disables this button, so typing carries on in the box.
          input.current?.focus()
        }}
      >
        <Plus size={16} aria-hidden="true" />
        Add
      </Action>
    </div>
  )
}

/** One option and its values. Read-only when `remove` is not given. */
function OptionCard({ group, name, remove, children }) {
  const isColorCard = isColor(group.label)
  const Icon = isColorCard ? Palette : isSize(group.label) ? Ruler : Tag
  return (
    <section className="color-size-option" aria-label={name}>
      <div className="color-size-head">
        <span className="color-size-icon">
          <Icon size={18} aria-hidden="true" />
        </span>
        <h3>{name}</h3>
        {group.values.length > 0 && (
          <span className="color-size-count">{group.values.length}</span>
        )}
      </div>
      {children}
      {group.values.length ? (
        <ul className="color-size-values" aria-label={`${name} values`}>
          {group.values.map((value) => (
            <li key={value.id}>
              {isColorCard && <Swatch label={value.label} />}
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
      ) : (
        <p className="color-size-empty">
          {remove ? 'None added yet' : 'None'}
        </p>
      )}
    </section>
  )
}

function Swatch({ label }) {
  const color = colorSwatch(label)
  return (
    <span
      className={color ? 'color-size-swatch' : 'color-size-swatch is-unknown'}
      style={color ? { '--swatch': color } : undefined}
      aria-hidden="true"
    />
  )
}

const count = (total, noun) => `${total} ${noun}${total === 1 ? '' : 's'}`

/** How many variants the options make, and what saving will change. */
function VariantSummary({ groups, plan, children }) {
  const parts = groups
    .filter((group) => group.values.length)
    .map((group) =>
      count(
        group.values.length,
        isColor(group.label)
          ? 'color'
          : isSize(group.label)
            ? 'size'
            : `${group.label.toLowerCase()} option`,
      ),
    )
  const changes = [
    plan.added && `adds ${plan.added}`,
    plan.stale.length && `removes ${plan.stale.length}`,
  ].filter(Boolean)
  return (
    <div className="color-size-summary" role="status">
      <span className="color-size-icon">
        <Layers size={18} aria-hidden="true" />
      </span>
      <div>
        <strong>{count(plan.total, 'variant')}</strong>
        <p>
          {parts.length > 1
            ? parts.join(' × ')
            : parts[0] || 'No colors or sizes, so it is one standard item'}
        </p>
        {children ? (
          <p>{children}</p>
        ) : (
          changes.length > 0 && <p>Saving {changes.join(' and ')}</p>
        )}
      </div>
    </div>
  )
}

/** Read-only colors and sizes, for products that cannot be changed here. */
export function ColorSizeSummary({ configuration, description }) {
  const groups = startGroups(savedConfiguration({ configuration }))
  const color = groups.find((group) => isColor(group.label))
  const size = groups.find((group) => isSize(group.label))
  return (
    <div className="color-size-form">
      <SectionHeading title="Colors and sizes" description={description} />
      <div className="color-size-grid">
        <OptionCard group={color} name="Color" />
        <OptionCard group={size} name="Size" />
        {groups
          .filter((group) => group !== color && group !== size)
          .map((group) => (
            <OptionCard key={group.id} group={group} name={group.label} />
          ))}
      </div>
    </div>
  )
}
