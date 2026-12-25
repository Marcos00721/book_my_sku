import { useMemo, useState } from 'react'
import { Mail, Phone, Plus, RefreshCw, Search, UserRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { ContactEditor } from '../../components/clients/ContactEditor'
import { contactMatches, phoneHref, phoneLabel, readAllPages } from '../../components/clients/clientText'
import { Badge } from '../../components/common/Badge'
import { SelectField } from '../../components/common/SelectField'
import { TextField } from '../../components/common/TextField'
import { askConfirm } from '../../components/common/confirm'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { screenDefaultView, useListView } from '../../hooks/useListView'
import { Action, Empty, ErrorNotice, ListSkeleton, PermissionDenied } from '../../components/workspace/Elements'
import { OffsetPager } from '../../components/workspace/OffsetPager'
import { MutationRetry } from '../../components/workspace/RecordTools'

const PAGE_SIZE = 25
const ROLES = [
  { key: 'primary', label: 'Primary' },
  { key: 'billing', label: 'Billing' },
]
const statuses = { active: 'Active', inactive: 'Archived', all: 'All contacts' }
const collator = new Intl.Collator(undefined, { sensitivity: 'base' })

// "Elena Ruiz" → "ER": the first letters of the first and last name.
function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  const letters = [words[0], words.length > 1 ? words.at(-1) : ''].map(word => [...(word || '')][0] || '')
  return letters.join('').toUpperCase()
}

export function ClientContacts(props) {
  const workspace = useWorkspace()
  if (!workspace.can('contacts.view')) return <PermissionDenied />
  return <ContactDirectory {...props} />
}

function ContactDirectory({ path, archived, reloadClient, autoAdd = '', doneAdding }) {
  const workspace = useWorkspace()
  const [editing, setEditing] = useState(null)
  const [state, setState] = useState('active')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [flash, setFlash] = useState('')
  const [warning, setWarning] = useState('')
  const [view, setView] = useListView('client-contacts-view', screenDefaultView())
  const lifecycle = useMutation()
  // Every contact at once: search then matches any part of a name, email or phone, in any case.
  const resource = useResource(queryPath(path, { state: 'all', limit: 50 }), { load: readAllPages })
  // Which contact is the client's primary / billing contact.
  const defaults = useResource(`${path}/defaults`)
  const editable = !archived && workspace.canWrite('contacts.edit')
  const canCreate = !archived && workspace.canWrite('contacts.add')
  const canDelete = !archived && workspace.canWrite('contacts.delete')
  const canSetRoles = !archived && (workspace.canWrite('contacts.edit') || workspace.canWrite('contacts.delete') || workspace.canWrite('clients.edit'))
  const locked = lifecycle.pending || lifecycle.uncertain
  const roleHolder = key => defaults.data?.[`${key}ContactId`] || null

  // "Add a billing contact" from the client overview opens the form straight away.
  // The request stays in the URL until the form closes.
  const primaryHolder = defaults.data?.primaryContactId || null
  const requested = useMemo(
    () => (autoAdd && canCreate && defaults.data ? { contact: {}, roles: { primary: !primaryHolder, billing: autoAdd === 'billing' } } : null),
    [autoAdd, canCreate, defaults.data, primaryHolder],
  )
  const open = editing || requested

  function closeEditor() {
    setEditing(null)
    if (requested) doneAdding?.()
  }

  const all = resource.data?.items
  const filtered = useMemo(() => {
    const rank = contact => (contact._id === defaults.data?.primaryContactId ? 0 : contact._id === defaults.data?.billingContactId ? 1 : 2)
    return (all || [])
      .filter(contact => state === 'all' || (state === 'active' ? contact.active !== false : contact.active === false))
      .filter(contact => contactMatches(contact, search))
      .sort((a, b) => rank(a) - rank(b) || collator.compare(a.name || '', b.name || ''))
  }, [all, state, search, defaults.data])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const items = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)
  const narrowed = Boolean(search.trim()) || state !== 'active'

  function changed(message = '', problem = '') {
    setFlash(message)
    setWarning(problem)
    resource.reload()
    defaults.reload()
    reloadClient()
  }

  async function changeStatus(contact) {
    const restoring = contact.active === false
    if (!await askConfirm({
      title: restoring ? 'Restore contact?' : 'Archive contact?',
      message: restoring
        ? `Restore ${contact.name}? They won’t become the primary or billing contact again by themselves.`
        : `Archive ${contact.name}? If they are the primary or billing contact, that role is cleared.`,
      confirmLabel: restoring ? 'Restore' : 'Archive',
      tone: restoring ? 'primary' : 'danger',
    })) return
    if (await lifecycle.run('post', `${path}/${contact._id}/${restoring ? 'restore' : 'archive'}`, {
      expectedVersion: contact.__v,
    })) changed(restoring ? `${contact.name} restored.` : `${contact.name} archived.`)
  }

  // Make this contact the primary/billing contact, or clear it if it already is.
  async function toggleRole(contact, role) {
    if (!defaults.data || locked) return
    const held = roleHolder(role.key) === contact._id
    if (await lifecycle.run('patch', `${path}/defaults`, {
      expectedClientVersion: defaults.data.clientVersion,
      [role.key]: held ? null : { contactId: contact._id, expectedVersion: contact.__v },
    })) changed(held ? `${contact.name} is no longer the ${role.key} contact.` : `${contact.name} is now the ${role.key} contact.`)
  }

  const startAdding = () => setEditing({ contact: {}, roles: { primary: !roleHolder('primary'), billing: false } })
  const create = canCreate && <Action onClick={startAdding}><Plus size={16} aria-hidden="true" />Add contact</Action>

  function renderContact(contact) {
    const active = contact.active !== false
    const details = (
      <div className="client-contact-details">
        {contact.email && <p><Mail size={15} aria-hidden="true" /><a className="app-link" href={`mailto:${contact.email}`}>{contact.email}</a></p>}
        {contact.phone && <p><Phone size={15} aria-hidden="true" /><a className="app-link" href={phoneHref(contact.phone)}>{phoneLabel(contact.phone)}</a></p>}
        {!contact.email && !contact.phone && <p className="muted">No email or phone</p>}
      </div>
    )
    const held = ROLES.filter(role => roleHolder(role.key) === contact._id)
    const roles = canSetRoles && active && defaults.data
      ? (
        <div className="default-toggles">
          {ROLES.map(role => {
            const isHeld = held.includes(role)
            // Quotes and invoices go by email, so a billing contact needs one.
            const needsEmail = role.key === 'billing' && !isHeld && !contact.email
            return (
              <DefaultToggle key={role.key} label={role.label} active={isHeld} disabled={locked || needsEmail}
                title={needsEmail ? 'Add an email first. Quotes and invoices are sent by email.' : undefined}
                setLabel={`Make ${contact.name} the ${role.key} contact`} clearLabel={`Remove ${contact.name} as the ${role.key} contact`}
                onClick={() => toggleRole(contact, role)} />
            )
          })}
        </div>
      )
      : <DefaultBadges labels={held.map(role => role.label)} />
    const showEdit = editable && active
    const showStatus = active ? canDelete : editable
    const actions = (showEdit || showStatus) && (
      <div className="actions">
        {showEdit && (
          <Action variant="secondary" size="sm" aria-label={`Edit ${contact.name}`} disabled={locked}
            onClick={() => setEditing({ contact, roles: canSetRoles ? { primary: held.some(r => r.key === 'primary'), billing: held.some(r => r.key === 'billing') } : undefined })}>
            Edit
          </Action>
        )}
        {showStatus && (
          <Action variant="secondary" size="sm" aria-label={`${active ? 'Archive' : 'Restore'} ${contact.name}`} disabled={locked} onClick={() => changeStatus(contact)}>
            {active ? 'Archive' : 'Restore'}
          </Action>
        )}
      </div>
    )
    const archivedBadge = !active && <Badge>Archived</Badge>
    if (view !== 'cards') {
      return (
        <tr key={contact._id} className={active ? undefined : 'is-archived'}>
          <td>
            <div className="client-row-identity">
              <span className="client-contact-icon" aria-hidden="true"><UserRound size={17} /></span>
              <div>
                <span className="client-contact-name"><strong>{contact.name}</strong>{archivedBadge}</span>
                {contact.jobTitle && <small className="muted">{contact.jobTitle}</small>}
              </div>
            </div>
          </td>
          <td>{details}</td>
          <td>{roles || <span className="muted">—</span>}</td>
          <td>{actions}</td>
        </tr>
      )
    }
    return (
      <article className={`client-contact-card${active ? '' : ' is-archived'}`} key={contact._id} aria-label={contact.name}>
        <header className="client-contact-heading">
          <span className="client-contact-icon client-contact-initials" aria-hidden="true">{initials(contact.name) || <UserRound size={18} />}</span>
          <div className="client-contact-identity"><h3>{contact.name}</h3>{contact.jobTitle && <p>{contact.jobTitle}</p>}</div>
          {archivedBadge}
        </header>
        {details}
        {(roles || actions) && <footer className="client-contact-footer">{roles || <span />}{actions}</footer>}
      </article>
    )
  }

  return (
    <section className="panel client-tab-section" aria-labelledby="client-contacts-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="client-contacts-title">Contacts</h2>
          <p>The people you deal with. The billing contact gets quotes and invoices.</p>
        </div>
        {create}
      </header>
      {(all?.length > 0 || narrowed) && (
        <div className="client-tab-toolbar" role="search" aria-label="Filter contacts">
          <TextField className="client-tab-search" aria-label="Search contacts" type="search" value={search} maxLength={80}
            icon={<Search size={16} aria-hidden="true" />} placeholder="Name, email or phone"
            onChange={event => {
              setSearch(event.target.value)
              setPage(0)
            }} />
          <SelectField aria-label="Contact status" value={state} searchable={false} onChange={event => {
            setState(event.target.value)
            setPage(0)
          }}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <ListViewSwitch view={view} onChange={setView} label="Contact view" />
          <Action variant="secondary" aria-label="Refresh contacts" title="Refresh contacts" disabled={resource.loading}
            onClick={() => { resource.reload(); defaults.reload() }}>
            <RefreshCw size={16} aria-hidden="true" />
          </Action>
        </div>
      )}
      {flash && <p className="notice client-inline-flash" role="status">{flash}</p>}
      {warning && <p className="client-inline-warning" role="alert">{warning}</p>}
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <ErrorNotice error={defaults.error} retry={defaults.reload} />
      <ErrorNotice error={lifecycle.error} />
      <MutationRetry mutation={lifecycle} saved={() => changed()} />
      {resource.loading ? (
        <ListSkeleton label="Loading contacts…" variant={view === 'cards' ? 'cards' : 'table'} columns={['Contact', 'Email and phone', 'Role', 'Actions']} />
      ) : items.length ? (
        view === 'cards' ? (
          <div className="client-contact-cards">{items.map(renderContact)}</div>
        ) : (
          <div className="table-scroll directory-table-scroll" role="region" aria-label="Contacts table" tabIndex={0}>
            <table className="data-table directory-table client-contact-table">
              <caption className="sr-only">Client contacts</caption>
              <thead><tr><th scope="col">Contact</th><th scope="col">Email and phone</th><th scope="col">Role</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{items.map(renderContact)}</tbody>
            </table>
          </div>
        )
      ) : !resource.error && (
        <Empty
          icon={<UserRound size={24} aria-hidden="true" />}
          title={search.trim() ? `No contacts match “${search.trim()}”` : state === 'inactive' ? 'No archived contacts' : state === 'all' || !all?.length ? 'No contacts yet' : 'No active contacts'}
          action={narrowed
            ? <Action variant="secondary" onClick={() => { setSearch(''); setState('active'); setPage(0) }}>Show active contacts</Action>
            : create}
        >
          {search.trim()
            ? 'Check the spelling, or search by email or phone.'
            : narrowed ? 'Try another status.' : 'Add the people you deal with at this client, starting with whoever gets quotes and invoices.'}
        </Empty>
      )}
      {filtered.length > PAGE_SIZE && (
        <OffsetPager total={filtered.length} page={safePage} pageCount={pageCount} onPageChange={setPage} label="contact" />
      )}
      {resource.data && !resource.data.complete && (
        <p className="client-form-note">Showing the first {all.length} contacts.</p>
      )}
      {open && (open.contact._id ? editable : canCreate) && (
        <ContactEditor
          key={open.contact._id || 'new'}
          path={path}
          contact={open.contact}
          roles={canSetRoles ? open.roles : undefined}
          close={closeEditor}
          saved={(contact, { warning: problem } = {}) => {
            closeEditor()
            changed(open.contact._id ? 'Contact saved.' : `${contact?.name || 'Contact'} added.`, problem)
          }}
        />
      )}
    </section>
  )
}
