import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, Mail, Phone, Plus, RefreshCw, Search, UserRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { useListView } from '../../hooks/useListView'
import { queryPath } from '../../services/workspace'
import { contactMatches, phoneHref, phoneLabel, readAllPages } from '../../components/clients/clientText'
import { Badge } from '../../components/common/Badge'
import { SelectField } from '../../components/common/SelectField'
import { TextField } from '../../components/common/TextField'
import { askConfirm } from '../../components/common/confirm'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { SupplierChildEditor } from '../../components/suppliers/SupplierChildEditor'
import { purposeLabel } from '../../components/suppliers/supplierPurposes'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../components/workspace/Elements'
import { OffsetPager } from '../../components/workspace/OffsetPager'
import { MutationRetry } from '../../components/workspace/RecordTools'

const PAGE_SIZE = 25
const statuses = { active: 'Active', archived: 'Archived', all: 'All contacts' }
const collator = new Intl.Collator(undefined, { sensitivity: 'base' })

/**
 * The people at a supplier. The primary contact is who purchase orders are emailed to.
 * `autoAdd` ("contact") opens the add form straight away; it stays in the URL until the form closes.
 */
export function SupplierContacts({ path, archived, autoAdd = '', doneAdding }) {
  const workspace = useWorkspace()
  const [editing, setEditing] = useState(null)
  const [status, setStatus] = useState('active')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [flash, setFlash] = useState('')
  const [warning, setWarning] = useState('')
  const [view, setView] = useListView('supplier-contacts-view', 'cards')
  const command = useMutation()
  // Every contact at once, so search matches any part of a name, email or phone.
  const resource = useResource(queryPath(`${path}/contacts`, { status: 'all', limit: 50 }), { load: readAllPages })
  const defaultsResource = useResource(`${path}/defaults`)
  const defaults = defaultsResource.data?.defaults || null
  const canCreate = !archived && workspace.canWrite('suppliers.add')
  const canEdit = !archived && workspace.canWrite('suppliers.edit')
  const canDelete = !archived && workspace.canWrite('suppliers.delete')
  const busy = command.pending || command.uncertain
  const primaryId = defaults?.primaryContactId || null

  const all = resource.data?.items
  const nameOf = useCallback(id => all?.find(contact => contact._id === id)?.name || '', [all])
  const filtered = useMemo(() => (all || [])
    .filter(contact => status === 'all' || contact.status === status)
    .filter(contact => contactMatches(contact, search))
    .sort((a, b) => (a._id === primaryId ? -1 : b._id === primaryId ? 1 : 0) || collator.compare(a.name || '', b.name || '')),
  [all, status, search, primaryId])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const items = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)
  const narrowed = Boolean(search.trim()) || status !== 'active'

  // "Add a contact" from the overview opens the form once the defaults are known.
  const requested = autoAdd && canCreate && defaultsResource.data ? {} : null
  const open = editing || requested

  function closeEditor() {
    setEditing(null)
    if (requested) doneAdding?.()
  }

  function changed(message = '', problem = '') {
    setFlash(message)
    setWarning(problem)
    resource.reload()
    defaultsResource.reload()
  }

  async function togglePrimary(contact) {
    if (!defaults || busy) return
    const held = contact._id === primaryId
    const previous = !held && primaryId ? nameOf(primaryId) : ''
    const result = await command.run('put', `${path}/defaults`, {
      expectedRevision: defaults.revision,
      primaryContact: held ? null : { id: contact._id, expectedRevision: contact.revision },
    })
    if (!result) return
    changed(held
      ? `${contact.name} is no longer the primary contact. Choose another before sending purchase orders.`
      : `${contact.name} is now the primary contact${previous ? ` instead of ${previous}` : ''}. Purchase orders are emailed to them.`)
  }

  async function changeStatus(contact) {
    const restoring = contact.status === 'archived'
    const isPrimary = contact._id === primaryId
    if (!await askConfirm({
      title: restoring ? 'Restore contact?' : 'Archive contact?',
      message: restoring
        ? `Restore ${contact.name}? They won’t become the primary contact again by themselves.`
        : isPrimary
          ? `Archive ${contact.name}? They are the primary contact, so purchase orders can’t be emailed until you choose another.`
          : `Archive ${contact.name}? You can restore them later.`,
      confirmLabel: restoring ? 'Restore' : 'Archive',
      tone: restoring ? 'primary' : 'danger',
    })) return
    // Old contacts saved without an email need one before they can be restored.
    if (restoring && !contact.email) {
      setEditing(contact)
      return
    }
    if (await command.run('post', `${path}/contacts/${contact._id}/${restoring ? 'restore' : 'archive'}`, {
      expectedRevision: contact.revision,
    })) changed(restoring ? `${contact.name} restored.` : `${contact.name} archived.`)
  }

  const create = canCreate && <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add contact</Action>

  function renderContact(contact) {
    const active = contact.status !== 'archived'
    const isPrimary = contact._id === primaryId
    const name = contact.name || 'Unnamed contact'
    const details = (
      <div className="client-contact-details">
        {contact.email
          ? <p><Mail size={15} aria-hidden="true" /><a className="app-link" href={`mailto:${contact.email}`}>{contact.email}</a></p>
          : <p className="client-address-missing"><AlertTriangle size={14} aria-hidden="true" />No email. Add one before editing or making them primary.</p>}
        {contact.phone && <p><Phone size={15} aria-hidden="true" /><a className="app-link" href={phoneHref(contact.phone)}>{phoneLabel(contact.phone)}</a></p>}
        {contact.purposes?.length > 0 && (
          <ul className="supplier-contact-purposes" aria-label={`What ${name} handles`}>
            {contact.purposes.map(value => <li key={value}>{purposeLabel(value)}</li>)}
          </ul>
        )}
      </div>
    )
    const role = canEdit && active && defaults
      ? (
        <div className="default-toggles">
          <DefaultToggle label="Primary" active={isPrimary} disabled={busy || (!isPrimary && !contact.email)}
            title={!isPrimary && !contact.email ? 'Add an email first. Purchase orders are sent by email.' : undefined}
            setLabel={`Make ${name} the primary contact`} clearLabel={`Remove ${name} as the primary contact`}
            onClick={() => togglePrimary(contact)} />
        </div>
      )
      : <DefaultBadges labels={isPrimary ? ['Primary'] : []} />
    const showEdit = canEdit && active
    const showStatus = active ? canDelete : canEdit
    const actions = (showEdit || showStatus) && (
      <div className="actions">
        {showEdit && (
          <Action variant="secondary" size="sm" aria-label={`Edit ${name}`} disabled={busy} onClick={() => setEditing(contact)}>Edit</Action>
        )}
        {showStatus && (
          <Action variant="secondary" size="sm" aria-label={`${active ? 'Archive' : 'Restore'} ${name}`} disabled={busy} onClick={() => changeStatus(contact)}>
            {active ? 'Archive' : 'Restore'}
          </Action>
        )}
      </div>
    )
    const archivedBadge = !active && <Badge>Archived</Badge>
    if (view === 'table') {
      return (
        <tr key={contact._id} className={active ? undefined : 'is-archived'}>
          <td>
            <span className="client-contact-name"><strong>{name}</strong>{archivedBadge}</span>
            {contact.jobTitle && <small className="muted">{contact.jobTitle}</small>}
          </td>
          <td>{details}</td>
          <td>{role || <span className="muted">—</span>}</td>
          <td>{actions}</td>
        </tr>
      )
    }
    return (
      <article className={`client-contact-card${active ? '' : ' is-archived'}`} key={contact._id} aria-label={name}>
        <header className="client-contact-heading">
          <span className="client-contact-icon" aria-hidden="true"><UserRound size={18} /></span>
          <div className="client-contact-identity"><h3>{name}</h3>{contact.jobTitle && <p>{contact.jobTitle}</p>}</div>
          {archivedBadge}
        </header>
        {details}
        {(role || actions) && <footer className="client-contact-footer">{role || <span />}{actions}</footer>}
      </article>
    )
  }

  return (
    <section className="panel client-tab-section" aria-labelledby="supplier-contacts-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="supplier-contacts-title">Contacts</h2>
          <p>The people you work with here. Purchase orders are emailed to the primary contact.</p>
        </div>
        {create}
      </header>
      {archived && <p className="notice">Restore this supplier before changing its contacts.</p>}
      {(all?.length > 0 || narrowed) && (
        <div className="client-tab-toolbar" role="search" aria-label="Filter contacts">
          <TextField className="client-tab-search" aria-label="Search contacts" type="search" value={search} maxLength={80}
            icon={<Search size={16} aria-hidden="true" />} placeholder="Name, email or phone"
            onChange={event => {
              setSearch(event.target.value)
              setPage(0)
            }} />
          <SelectField aria-label="Contact status" value={status} searchable={false} onChange={event => {
            setStatus(event.target.value)
            setPage(0)
          }}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <ListViewSwitch view={view} onChange={setView} label="Contact view" />
          <Action variant="secondary" aria-label="Refresh contacts" title="Refresh contacts" disabled={resource.loading}
            onClick={() => { resource.reload(); defaultsResource.reload() }}>
            <RefreshCw size={16} aria-hidden="true" />
          </Action>
        </div>
      )}
      {flash && <p className="notice client-inline-flash" role="status">{flash}</p>}
      {warning && <p className="client-inline-warning" role="alert">{warning}</p>}
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <ErrorNotice error={defaultsResource.error} retry={defaultsResource.reload} />
      <ErrorNotice error={command.error} />
      <MutationRetry mutation={command} saved={() => changed()} />
      {resource.loading ? (
        <ListSkeleton label="Loading contacts…" variant={view === 'cards' ? 'cards' : 'table'} columns={['Contact', 'Email and phone', 'Role', 'Actions']} rows={4} />
      ) : items.length ? (
        view === 'cards' ? (
          <div className="client-contact-cards">{items.map(renderContact)}</div>
        ) : (
          <div className="table-scroll directory-table-scroll" role="region" aria-label="Contacts table" tabIndex={0}>
            <table className="data-table directory-table client-contact-table">
              <caption className="sr-only">Supplier contacts</caption>
              <thead><tr><th scope="col">Contact</th><th scope="col">Email and phone</th><th scope="col">Role</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{items.map(renderContact)}</tbody>
            </table>
          </div>
        )
      ) : !resource.error && (
        <Empty
          icon={<UserRound size={24} aria-hidden="true" />}
          title={search.trim() ? `No contacts match “${search.trim()}”` : status === 'archived' ? 'No archived contacts' : all?.length && status === 'active' ? 'No active contacts' : 'No contacts yet'}
          action={narrowed
            ? <Action variant="secondary" onClick={() => { setSearch(''); setStatus('active'); setPage(0) }}>Show active contacts</Action>
            : canCreate && <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add your first contact</Action>}
        >
          {search.trim()
            ? 'Check the spelling, or search by email or phone.'
            : narrowed ? 'Try another status.' : 'Add the person who takes your orders. Purchase orders are emailed to them.'}
        </Empty>
      )}
      {filtered.length > PAGE_SIZE && (
        <OffsetPager total={filtered.length} page={safePage} pageCount={pageCount} onPageChange={setPage} label="contact" />
      )}
      {resource.data && !resource.data.complete && (
        <p className="client-form-note">Showing the first {all.length} contacts.</p>
      )}
      {open && (open._id ? canEdit : canCreate) && (
        <SupplierChildEditor
          key={open._id || 'new'}
          kind="contacts"
          base={path}
          record={open}
          defaults={canEdit ? defaults : null}
          holderName={field => (field === 'primaryContactId' ? nameOf(defaults?.primaryContactId) : '')}
          onDefaultsConflict={defaultsResource.reload}
          close={closeEditor}
          saved={({ record, warning: problem } = {}) => {
            closeEditor()
            const label = record?.name || 'Contact'
            changed(open._id ? (open.status === 'archived' ? `${label} restored.` : 'Contact saved.') : `${label} added.`, problem)
          }}
        />
      )}
    </section>
  )
}
