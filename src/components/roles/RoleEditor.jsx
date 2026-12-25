import { useEffect, useRef, useState } from 'react'
import { Info, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { askConfirm } from '../common/confirm'
import { ButtonLink } from '../common/ButtonLink'
import { Action, Dialog, Field, SaveFooter } from '../workspace/Elements'
import {
  addEntries,
  describeAccess,
  descriptionFor,
  joinList,
  keptGrants,
  labelFor,
  levelLabels,
  levelOf,
  missingNeeds,
  orderedGrants,
  selectedActions,
  sensitiveAccess,
  sensitiveIn,
  visibleGrants,
  withActions,
} from '../../services/roleAccess'

const sameGrants = (a, b) => a.length === b.length && a.every((grant) => b.some((other) => other.key === grant.key && other.scope === grant.scope))
const peopleText = (count) => `${count} ${count === 1 ? 'person has' : 'people have'}`

/** One area: a simple level, and tick boxes only when the level is Custom. */
function AccessRow({ module, modules, grants, custom, autoView, locked, setLevel, toggle, addNeeds }) {
  const chosen = selectedActions(module, grants)
  const level = custom ? 'custom' : levelOf(module, grants)
  const titleId = `role-area-${module.id}`
  if (!module.available.length) {
    return (
      <div className="role-area is-off" role="group" aria-labelledby={titleId}>
        <div className="role-area-name"><strong id={titleId}>{module.title}</strong><small>{module.hint}</small></div>
        <p className="role-area-off">Not available right now</p>
      </div>
    )
  }
  const options = [...module.levels.map((item) => item.id), ...(module.available.length > 1 || level === 'custom' ? ['custom'] : [])]
  const sensitive = module.available
    .filter((entry) => chosen.includes(entry.action))
    .map((entry) => sensitiveAccess[`${module.id}.${entry.action}`])
    .filter(Boolean)
  const needs = missingNeeds(modules, module, grants)
  const view = module.available.find((entry) => entry.action === 'view')
  const needsView = view && chosen.length > 0 && !chosen.includes('view')
  return (
    <div className={`role-area${chosen.length ? ' is-on' : ''}`} role="group" aria-labelledby={titleId}>
      <div className="role-area-name"><strong id={titleId}>{module.title}</strong><small>{module.hint}</small></div>
      <div className="role-levels" role="radiogroup" aria-label={`${module.title} access`}>
        {options.map((id) => (
          <label key={id} className="role-level">
            <input type="radio" name={`role-level-${module.id}`} value={id} checked={level === id} disabled={locked} onChange={() => setLevel(module, id)} />
            <span>{levelLabels[id]}</span>
          </label>
        ))}
      </div>
      {level === 'custom' && (
        <div className="role-custom">
          {module.entries.map((entry) => {
            const risky = sensitiveAccess[`${module.id}.${entry.action}`]
            return (
              <label key={entry.key} className={`role-custom-item${entry.usable ? '' : ' is-off'}`}>
                <input type="checkbox" disabled={locked || !entry.usable} checked={entry.usable && chosen.includes(entry.action)} onChange={(event) => toggle(module, entry, event.target.checked)} />
                <span>
                  <strong>{labelFor(entry)}</strong>
                  {risky && entry.usable && <em className="role-sensitive-tag"><TriangleAlert size={12} aria-hidden="true" />Sensitive</em>}
                  <small>{entry.usable ? descriptionFor(entry) : 'Switched off for now'}</small>
                </span>
              </label>
            )
          })}
        </div>
      )}
      {autoView && !needsView && <p className="role-area-note"><Info size={15} aria-hidden="true" />{labelFor(view)} was turned on too. The others need it.</p>}
      {needsView && (
        <p className="role-area-note is-warning">
          <TriangleAlert size={15} aria-hidden="true" />
          <span>Without “{labelFor(view)}” the rest does nothing.</span>
          <Action variant="text-button" disabled={locked} onClick={() => addNeeds([view])}>Turn on</Action>
        </p>
      )}
      {needs && (
        <p className="role-area-note">
          <Info size={15} aria-hidden="true" />
          <span>{needs.why} Still missing: {joinList(needs.entries.map(labelFor))}.</span>
          <Action variant="text-button" disabled={locked} onClick={() => addNeeds(needs.entries)}>Turn on</Action>
        </p>
      )}
      {sensitive.length > 0 && level !== 'custom' && <p className="role-area-note is-warning"><TriangleAlert size={15} aria-hidden="true" /><span>Sensitive: can {joinList(sensitive)}.</span></p>}
    </div>
  )
}

/**
 * Create, edit or copy a role in one window.
 *   role       {} for a new role, a saved role to edit, or { name, grants, copyOf } for a copy
 *   modules    areas from buildAccessModules
 *   rawCatalog the unfiltered catalog, to keep permissions this screen does not show
 *   roles      saved roles a new role can start from
 *   people     how many members have this role, or null when unknown
 *   saved(name)
 */
export function RoleEditor({ role, modules, rawCatalog, roles, people, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const isNew = !role.id
  const [initial] = useState(() => visibleGrants(modules, role.grants))
  const [kept] = useState(() => (isNew ? [] : keptGrants(modules, rawCatalog, role.grants)))
  const [name, setName] = useState(role.name || '')
  const [grants, setGrants] = useState(initial)
  const [startFrom, setStartFrom] = useState(role.copyOf || '')
  const [custom, setCustom] = useState(() => new Set())
  const [autoView, setAutoView] = useState(() => new Set())
  const nameRef = useRef(null)
  const suggestedName = useRef(role.copyOf ? role.name : '')
  useEffect(() => {
    nameRef.current?.focus()
    if (role.copyOf) nameRef.current?.select()
  }, [role.copyOf])

  const without = (set, id) => { const next = new Set(set); next.delete(id); return next }
  const grantsChanged = !sameGrants(grants, initial)
  const changed = grantsChanged || name !== (role.name || '')

  function setLevel(module, id) {
    setAutoView((current) => without(current, module.id))
    if (id === 'custom') return setCustom((current) => new Set(current).add(module.id))
    setCustom((current) => without(current, module.id))
    setGrants((current) => withActions(module, current, module.levels.find((level) => level.id === id).actions))
  }

  function toggle(module, entry, checked) {
    setCustom((current) => new Set(current).add(module.id))
    let actions = selectedActions(module, grants).filter((action) => action !== entry.action)
    if (checked) actions = [...actions, entry.action]
    const canView = module.available.some((item) => item.action === 'view')
    // Add, Edit and Archive do nothing without View. Turn it on and say so.
    const addView = checked && entry.action !== 'view' && canView && !actions.includes('view')
    if (addView) actions.push('view')
    setAutoView((current) => (addView ? new Set(current).add(module.id) : entry.action === 'view' ? without(current, module.id) : current))
    setGrants((current) => withActions(module, current, actions))
  }

  function chooseStart(id) {
    setStartFrom(id)
    setCustom(new Set())
    setAutoView(new Set())
    const source = roles.find((item) => item.id === id)
    setGrants(source ? visibleGrants(modules, source.grants) : [])
    // Suggest a name only while the user has not typed their own.
    if (name.trim() && name !== suggestedName.current) return
    suggestedName.current = source ? `${source.name} copy` : ''
    setName(suggestedName.current)
  }

  async function submit(event) {
    event.preventDefault()
    if (!mutation.uncertain) {
      const before = isNew ? [] : sensitiveIn(modules, initial)
      const added = sensitiveIn(modules, grants).filter((item) => !before.includes(item))
      const many = !isNew && people > 1 && grantsChanged
      if (added.length || many) {
        const affected = !isNew && people > 0 && grantsChanged ? ` ${peopleText(people)} this role and will get the change right away.` : ''
        const ok = await askConfirm({
          title: added.length ? 'Allow sensitive actions?' : `Change access for ${people} people?`,
          message: added.length ? `This role will be able to ${joinList(added)}.${affected}` : affected.trim(),
          confirmLabel: 'Save role',
          cancelLabel: 'Go back',
        })
        if (!ok) return
      }
    }
    const payload = { name: name.trim(), grants: orderedGrants(modules, grants, kept), ...(isNew ? {} : { expectedRevision: role.revision }) }
    if (await mutation.run(isNew ? 'post' : 'put', `${workspace.base}/roles${isNew ? '' : `/${role.id}`}`, payload)) saved(name.trim())
  }

  return (
    <Dialog
      size="lg"
      className="role-editor-dialog"
      title={isNew ? 'Create role' : 'Edit role'}
      description={!isNew && people > 0 ? `${peopleText(people)} this role. Changes reach them right away.` : 'Pick what this role can do in each area.'}
      close={close}
      locked={locked}
      hasUnsavedChanges={changed}
    >
      <form className="role-editor-form" onSubmit={submit}>
        <div className="role-editor-scroll" role="region" aria-label="Role details" tabIndex={0}>
          <div className={`role-editor-top${isNew ? ' has-start' : ''}`}>
            <Field ref={nameRef} label="Role name" maxLength={80} required disabled={locked} placeholder="e.g. Account manager" value={name} onChange={(event) => setName(event.target.value)} />
            {isNew && (
              <Field label="Start from" disabled={locked} searchable={roles.length > 6} value={startFrom} onChange={(event) => chooseStart(event.target.value)}>
                <option value="">Blank (no access)</option>
                {roles.map((item) => <option key={item.id} value={item.id}>Copy of {item.name}</option>)}
              </Field>
            )}
          </div>

          <div className="role-summary" aria-live="polite">
            <ShieldCheck size={20} aria-hidden="true" />
            <p>{describeAccess(modules, grants, { withRest: true })}</p>
          </div>

          <div className="role-areas">
            {modules.map((module) => (
              <AccessRow
                key={module.id}
                module={module}
                modules={modules}
                grants={grants}
                custom={custom.has(module.id)}
                autoView={autoView.has(module.id)}
                locked={locked}
                setLevel={setLevel}
                toggle={toggle}
                addNeeds={(entries) => setGrants((current) => addEntries(current, entries))}
              />
            ))}
            {!modules.length && <p className="role-area-off">No permissions are available yet. You can save the role and add access later.</p>}
          </div>

          <p className="role-kept"><Info size={15} aria-hidden="true" />Only the owner can manage the team, roles, billing, connections and product costs. No role can give these.</p>
          {kept.length > 0 && (
            <p className="role-kept"><Info size={15} aria-hidden="true" />This role also has {kept.length} other {kept.length === 1 ? 'permission' : 'permissions'} that this screen does not show. Saving keeps {kept.length === 1 ? 'it' : 'them'} as {kept.length === 1 ? 'it is' : 'they are'}.</p>
          )}
        </div>
        <SaveFooter mutation={mutation} close={close} label="Save role" disabled={!name.trim()} clearable={false} arrow={false} />
      </form>
    </Dialog>
  )
}

/** Archive a role. A role still in use explains who must move first. */
export function ArchiveRole({ role, usage, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const people = usage?.people || 0
  const invited = usage?.invited || 0
  const inUse = people + invited > 0
  const who = [people && `${peopleText(people)} this role`, invited && `${invited} ${invited === 1 ? 'invitation uses' : 'invitations use'} it`].filter(Boolean)
  return (
    <Dialog size="sm" className="role-archive-dialog" title={inUse ? 'This role is in use' : 'Archive role'} close={close} locked={mutation.pending || mutation.uncertain}>
      <form onSubmit={async (event) => {
        event.preventDefault()
        if (await mutation.run('post', `${workspace.base}/roles/${role.id}/archive`, { expectedRevision: role.revision })) saved(role.name)
      }}>
        {inUse ? (
          <>
            <p className="role-archive-text">{joinList(who)}. Give them another role on the Team page, then archive “{role.name}”.</p>
            <div className="dialog-footer">
              <Action variant="secondary" onClick={close}>Close</Action>
              <ButtonLink to="/app/team">Open Team</ButtonLink>
            </div>
          </>
        ) : (
          <>
            <p className="role-archive-text">Archive “{role.name}”? It stays in your history, but it can no longer be given to anyone.</p>
            <SaveFooter mutation={mutation} close={close} label="Archive role" clearable={false} arrow={false} />
          </>
        )}
      </form>
    </Dialog>
  )
}
