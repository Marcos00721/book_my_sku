import { useState } from 'react'
import { Mail, Phone, Plus, RefreshCw, Search, UserRound, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { ContactEditor } from '../../components/clients/ContactEditor'
import { SelectField } from '../../components/common/SelectField'
import { TextField } from '../../components/common/TextField'
import { askConfirm } from '../../components/common/confirm'
import { Action, Empty, ErrorNotice, ListSkeleton, PermissionDenied, Status } from '../../components/workspace/Elements'
import { CursorPager } from '../../components/workspace/CursorPager'
import { MutationRetry } from '../../components/workspace/RecordTools'
import { formatNumber, stripPhoneFormatting } from '../../utils/phone'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { useListView } from '../../hooks/useListView'
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback'

const ROLES = [{ key: 'primary', label: 'Primary' }, { key: 'billing', label: 'Billing' }]

export function ClientContacts(props) {
  const workspace = useWorkspace()
  if (!workspace.can('contacts.view')) return <PermissionDenied />
  return <ContactDirectory {...props} />
}

function ContactDirectory({ path, archived, reloadClient }) {
  const workspace = useWorkspace()
  const [editing, setEditing] = useState(null)
  const [state, setState] = useState('active')
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [pages, setPages] = useState([])
  const updateSearch = useDebouncedCallback(value => {
    setSearch(value.trim())
    setPages([])
  }, 500)
  const [view, setView] = useListView('client-contacts-view')
  const lifecycle = useMutation()
  const resource = useResource(queryPath(path, { state, search, limit: 25, after: pages.at(-1) }))
  // Which contact is the client's primary / billing contact.
  const defaults = useResource(`${path}/defaults`)
  const items = resource.data?.items || []
  const editable = !archived && workspace.canWrite('contacts.edit')
  const canCreate = !archived && workspace.canWrite('contacts.add')
  const canDelete = !archived && workspace.canWrite('contacts.delete')
  const locked = lifecycle.pending || lifecycle.uncertain

  function changed() {
    resource.reload()
    defaults.reload()
    reloadClient()
  }

  async function changeStatus(contact) {
    const restoring = contact.active === false
    if (!await askConfirm({
      title: restoring ? 'Restore contact?' : 'Archive contact?',
      message: restoring
        ? `Restore ${contact.name}? Previous defaults will stay cleared.`
        : `Archive ${contact.name}? Any primary or billing assignment will be cleared.`,
      confirmLabel: restoring ? 'Restore' : 'Archive',
      tone: restoring ? 'primary' : 'danger',
    })) return
    if (await lifecycle.run('post', `${path}/${contact._id}/${restoring ? 'restore' : 'archive'}`, {
      expectedVersion: contact.__v,
    })) changed()
  }

  // Make this contact the primary/billing contact, or clear it if it already is.
  async function toggleRole(contact, role) {
    if (!defaults.data || locked) return
    const held = defaults.data[`${role.key}ContactId`] === contact._id
    if (await lifecycle.run('patch', `${path}/defaults`, {
      expectedClientVersion: defaults.data.clientVersion,
      [role.key]: held ? null : { contactId: contact._id, expectedVersion: contact.__v },
    })) changed()
  }

  const create = canCreate && <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add contact</Action>

  function renderContact(contact) {
    const active = contact.active !== false
    const details = <div className="supplier-contact-details">
      {contact.email && <p><Mail size={15} aria-hidden="true" /><a className="app-link" href={`mailto:${contact.email}`}>{contact.email}</a></p>}
      {contact.phone && <p><Phone size={15} aria-hidden="true" /><a className="app-link" href={`tel:+1${stripPhoneFormatting(formatNumber(contact.phone))}`}>{formatNumber(contact.phone)}</a></p>}
      {!contact.email && !contact.phone && <p className="muted">No contact details</p>}
    </div>
    const status = <Status value={active ? 'active' : 'archived'} />
    const held = ROLES.filter(role => defaults.data?.[`${role.key}ContactId`] === contact._id)
    const roles = editable && active && defaults.data
      ? <div className="default-toggles">{ROLES.map(role => <DefaultToggle key={role.key} label={role.label} active={held.includes(role)} disabled={locked}
        setLabel={`Set ${contact.name} as ${role.label.toLowerCase()} contact`} clearLabel={`Clear ${contact.name} as ${role.label.toLowerCase()} contact`}
        onClick={() => toggleRole(contact, role)} />)}</div>
      : <DefaultBadges labels={held.map(role => role.label)} />
    const showEdit = editable && active
    const showStatus = active ? canDelete : editable
    const actions = (showEdit || showStatus) && <div className="actions">
      {showEdit && <Action variant="secondary" aria-label={`Edit ${contact.name}`} disabled={locked} onClick={() => setEditing(contact)}>Edit</Action>}
      {showStatus && <Action variant="secondary" aria-label={`${active ? 'Archive' : 'Restore'} ${contact.name}`} disabled={locked} onClick={() => changeStatus(contact)}>{active ? 'Archive' : 'Restore'}</Action>}
    </div>
    if (view !== 'cards') return <tr key={contact._id}>
      <td><strong>{contact.name}</strong>{contact.jobTitle && <small className="muted">{contact.jobTitle}</small>}</td>
      <td>{details}</td><td>{roles || <span className="muted">None</span>}</td><td>{status}</td><td>{actions}</td>
    </tr>
    return <article className="supplier-contact-card" key={contact._id} aria-label={contact.name}>
      <header className="supplier-contact-heading">
        <span className="supplier-contact-icon" aria-hidden="true"><UserRound size={18} /></span>
        <div className="supplier-contact-identity"><h3>{contact.name}</h3>{contact.jobTitle && <p>{contact.jobTitle}</p>}</div>
        {status}
      </header>
      {details}
      {(roles || actions) && <footer className="supplier-contact-footer">{roles || <span />}{actions}</footer>}
    </article>
  }

  return (
    <div className="client-contacts">
      <div className="client-contacts-heading">
        <h2>Contacts</h2>
        {create}
      </div>
      <div className="client-contacts-toolbar">
        <form className="client-contacts-filter-search" role="search" aria-label="Contact search" onSubmit={event => {
          event.preventDefault()
          updateSearch.flush(draft)
        }}>
          <TextField aria-label="Search contacts" aria-description="Search by name prefix. Search is case-sensitive." type="search" value={draft} maxLength={80} placeholder="Search contacts by name…" onChange={event => {
            setDraft(event.target.value)
            updateSearch(event.target.value)
          }}
            trailing={(draft || search) && <Action className="client-contact-search-clear" variant="text-button" aria-label="Clear search" title="Clear search" onClick={() => {
              updateSearch.cancel()
              setSearch('')
              setDraft('')
              setPages([])
            }}><X size={16} aria-hidden="true" /></Action>}
          />
          <Action className="client-contact-search-submit" type="submit" variant="text-button" aria-label="Search contacts" title="Search contacts"><Search size={17} aria-hidden="true" /></Action>
        </form>
        <SelectField className="client-contact-status-filter" aria-label="Status" title="Contact status" value={state} searchable={false} onChange={event => {
          setState(event.target.value)
          setPages([])
        }}>
          <option value="active">Active</option>
          <option value="inactive">Archived</option>
          <option value="all">All contacts</option>
        </SelectField>
        <div className="client-contact-display-controls">
          <ListViewSwitch view={view} onChange={setView} label="Contact view" />
          <Action className="client-contact-refresh" variant="secondary" aria-label="Refresh contacts" title="Refresh contacts" disabled={resource.loading} onClick={resource.reload}><RefreshCw size={17} aria-hidden="true" /></Action>
        </div>
      </div>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <ErrorNotice error={defaults.error} retry={defaults.reload} />
      <ErrorNotice error={lifecycle.error} />
      <MutationRetry mutation={lifecycle} saved={changed} />
      {resource.loading ? <ListSkeleton label="Loading contacts…" variant={view === 'cards' ? 'cards' : 'table'} columns={['Contact', 'Contact details', 'Default for', 'Status', 'Actions']} /> : items.length ? view === 'cards' ? (
        <div className="supplier-contact-cards">{items.map(renderContact)}</div>
      ) : (
        <div className="table-scroll directory-table-scroll" role="region" aria-label="Contacts table" tabIndex={0}>
          <table className="data-table directory-table">
            <caption className="sr-only">Client contacts</caption>
            <thead><tr><th scope="col">Contact</th><th scope="col">Contact details</th><th scope="col">Default for</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{items.map(renderContact)}</tbody>
          </table>
        </div>
      ) : !resource.error && <Empty title={search || state !== 'active' ? 'No matching contacts' : 'No contacts yet'}>
        {search ? 'Try another name prefix. Search is case-sensitive.' : state !== 'active' ? 'Try a different status.' : 'Add a contact to this client.'}
      </Empty>}
      {resource.data && (items.length > 0 || pages.length > 0) && <CursorPager count={items.length} label="contact" pages={pages} setPages={setPages} next={resource.data.next} />}
      {editing && (editing._id ? editable : canCreate) && <ContactEditor path={path} contact={editing} close={() => setEditing(null)} saved={() => {
        setEditing(null)
        changed()
      }} />}
    </div>
  )
}
