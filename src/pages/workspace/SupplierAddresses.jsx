import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, MapPin, Plus, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { useListView } from '../../hooks/useListView'
import { queryPath } from '../../services/workspace'
import { postalLines, readAllPages } from '../../components/clients/clientText'
import { Badge } from '../../components/common/Badge'
import { SelectField } from '../../components/common/SelectField'
import { askConfirm } from '../../components/common/confirm'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { SupplierChildEditor } from '../../components/suppliers/SupplierChildEditor'
import { addressPurpose, addressPurposeList } from '../../components/suppliers/supplierPurposes'
import { addressName, missingText } from '../../components/suppliers/supplierText'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../components/workspace/Elements'
import { MutationRetry } from '../../components/workspace/RecordTools'

const statuses = { active: 'Active', archived: 'Archived', all: 'All addresses' }
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function joinWords(words) {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

function AddressCard({ address, defaults, countries, canEdit, canDelete, busy, view, edit, changeStatus, toggleDefault }) {
  const active = address.status !== 'archived'
  const name = addressName(address)
  const lines = postalLines(address, countries)
  const incomplete = address.readiness?.complete === false
  const serves = addressPurposeList.filter(purpose => (address.purposes || []).includes(purpose.key))
  const held = serves.filter(purpose => defaults?.[purpose.field] === address._id)
  const usage = serves.map(purpose => purpose.label).join(' · ')

  const details = (
    <div className="client-address-details">
      <address className="client-postal">
        {lines.map(line => <span key={line}>{line}</span>)}
        {!lines.length && <span className="muted">No street address yet</span>}
      </address>
      {incomplete && (
        <p className="client-address-missing">
          <AlertTriangle size={14} aria-hidden="true" />
          {missingText(address) ? `Missing ${missingText(address)}` : 'Some details are missing'}
        </p>
      )}
    </div>
  )
  const toggles = canEdit && active && defaults
    ? (
      <div className="default-toggles">
        {serves.map(purpose => {
          const isHeld = held.includes(purpose)
          return (
            <DefaultToggle key={purpose.key} label={purpose.label} active={isHeld} disabled={busy}
              setLabel={`Make ${name} the default ${purpose.label.toLowerCase()} address`}
              clearLabel={`Remove ${name} as the default ${purpose.label.toLowerCase()} address`}
              onClick={() => toggleDefault(purpose, isHeld)} />
          )
        })}
      </div>
    )
    : <DefaultBadges labels={held.map(purpose => purpose.label)} />
  const showStatus = active ? canDelete : canEdit
  const actions = ((canEdit && active) || showStatus) && (
    <div className="actions">
      {canEdit && active && <Action variant="secondary" size="sm" aria-label={`Edit ${name}`} disabled={busy} onClick={edit}>Edit</Action>}
      {showStatus && (
        <Action variant="secondary" size="sm" aria-label={`${active ? 'Archive' : 'Restore'} ${name}`} disabled={busy} onClick={changeStatus}>
          {active ? 'Archive' : 'Restore'}
        </Action>
      )}
    </div>
  )
  const archivedBadge = !active && <Badge>Archived</Badge>

  if (view === 'table') {
    return (
      <tr className={active ? undefined : 'is-archived'}>
        <td>
          <span className="client-contact-name"><strong>{name}</strong>{archivedBadge}</span>
          <small className="muted">{usage}</small>
        </td>
        <td>{details}</td>
        <td>{toggles || <span className="muted">—</span>}</td>
        <td>{actions}</td>
      </tr>
    )
  }
  return (
    <article className={`client-contact-card client-address-card${active ? '' : ' is-archived'}`} aria-label={name}>
      <header className="client-contact-heading">
        <span className="client-contact-icon" aria-hidden="true"><MapPin size={18} /></span>
        <div className="client-contact-identity"><h3>{name}</h3><p>{usage}</p></div>
        {archivedBadge}
      </header>
      {details}
      {(toggles || actions) && <footer className="client-contact-footer">{toggles || <span />}{actions}</footer>}
    </article>
  )
}

/**
 * A supplier's addresses. Each purpose (ordering, receiving, …) can have one default address;
 * purchase orders use the defaults. `autoAdd` ("ordering" or "receiving") opens the add form for that purpose.
 */
export function SupplierAddresses({ path, archived, autoAdd = '', doneAdding }) {
  const workspace = useWorkspace()
  const [status, setStatus] = useState('active')
  const [editing, setEditing] = useState(null)
  const [flash, setFlash] = useState('')
  const [warning, setWarning] = useState('')
  const [view, setView] = useListView('supplier-addresses-view', 'cards')
  const command = useMutation()
  const resource = useResource(queryPath(`${path}/addresses`, { status: 'all', limit: 50 }), { load: readAllPages })
  const defaultsResource = useResource(`${path}/defaults`)
  const defaults = defaultsResource.data?.defaults || null
  const countries = useResource('/reference/countries')
  const canCreate = !archived && workspace.canWrite('suppliers.add')
  const canEdit = !archived && workspace.canWrite('suppliers.edit')
  const canDelete = !archived && workspace.canWrite('suppliers.delete')
  const busy = command.pending || command.uncertain

  const all = resource.data?.items
  const labelOf = useCallback(id => {
    const found = all?.find(address => address._id === id)
    return found ? addressName(found) : ''
  }, [all])
  const items = useMemo(() => {
    const held = new Set(addressPurposeList.map(purpose => defaults?.[purpose.field]).filter(Boolean))
    return (all || [])
      .filter(address => status === 'all' || address.status === status)
      .sort((a, b) => Number(held.has(b._id)) - Number(held.has(a._id)) || collator.compare(addressName(a), addressName(b)))
  }, [all, status, defaults])

  // "Add an ordering address" from the overview opens the form with that purpose chosen.
  const requestedPurpose = addressPurpose(autoAdd) ? autoAdd : ''
  const requested = requestedPurpose && canCreate && defaultsResource.data
    ? { purposes: [requestedPurpose], defaultFor: canEdit ? [requestedPurpose] : [] }
    : null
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

  async function toggleDefault(address, purpose, held) {
    if (!defaults || busy) return
    const previous = !held && defaults[purpose.field] ? labelOf(defaults[purpose.field]) : ''
    const result = await command.run('put', `${path}/defaults`, {
      expectedRevision: defaults.revision,
      [purpose.key]: held ? null : { id: address._id, expectedRevision: address.revision },
    })
    if (!result) return
    const word = purpose.label.toLowerCase()
    changed(held
      ? `No default ${word} address now.`
      : `${addressName(address)} is now the default ${word} address${previous ? ` instead of ${previous}` : ''}.`)
  }

  async function changeStatus(address) {
    const restoring = address.status === 'archived'
    const held = addressPurposeList.filter(purpose => defaults?.[purpose.field] === address._id).map(purpose => purpose.label.toLowerCase())
    const name = addressName(address)
    if (!await askConfirm({
      title: restoring ? 'Restore address?' : 'Archive address?',
      message: restoring
        ? `Restore ${name}? It won’t become a default again by itself.`
        : held.length
          ? `Archive ${name}? It is the default ${joinWords(held)} address, so ${held.length > 1 ? 'those defaults' : 'that default'} will be cleared.`
          : `Archive ${name}? You can restore it later.`,
      confirmLabel: restoring ? 'Restore' : 'Archive',
      tone: restoring ? 'primary' : 'danger',
    })) return
    if (await command.run('post', `${path}/addresses/${address._id}/${restoring ? 'restore' : 'archive'}`, {
      expectedRevision: address.revision,
    })) changed(restoring ? `${name} restored.` : `${name} archived.`)
  }

  const countryList = countries.data?.countries || []
  const records = items.map(address => (
    <AddressCard key={address._id} address={address} defaults={defaults} countries={countryList} view={view}
      canEdit={canEdit} canDelete={canDelete} busy={busy}
      edit={() => setEditing(address)}
      changeStatus={() => changeStatus(address)}
      toggleDefault={(purpose, held) => toggleDefault(address, purpose, held)} />
  ))
  const addButton = canCreate && <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add address</Action>

  return (
    <section className="panel client-tab-section" aria-labelledby="supplier-addresses-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="supplier-addresses-title">Addresses</h2>
          <p>The default ordering address goes on purchase orders. Decorators also need a receiving address, where blank goods are delivered.</p>
        </div>
        {addButton}
      </header>
      {archived && <p className="notice">Restore this supplier before changing its addresses.</p>}
      {(all?.length > 0 || status !== 'active') && (
        <div className="client-tab-toolbar">
          <SelectField aria-label="Address status" value={status} searchable={false} onChange={event => setStatus(event.target.value)}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <ListViewSwitch view={view} onChange={setView} label="Address view" />
          <Action variant="secondary" aria-label="Refresh addresses" title="Refresh addresses" disabled={resource.loading}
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
        <ListSkeleton label="Loading addresses…" variant={view === 'cards' ? 'cards' : 'table'} columns={['Address', 'Street address', 'Default for', 'Actions']} rows={4} />
      ) : items.length ? (
        view === 'cards' ? <div className="client-contact-cards">{records}</div> : (
          <div className="table-scroll directory-table-scroll" role="region" aria-label="Addresses table" tabIndex={0}>
            <table className="data-table directory-table client-contact-table">
              <caption className="sr-only">Supplier addresses</caption>
              <thead><tr><th scope="col">Address</th><th scope="col">Street address</th><th scope="col">Default for</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{records}</tbody>
            </table>
          </div>
        )
      ) : !resource.error && (
        <Empty
          icon={<MapPin size={24} aria-hidden="true" />}
          title={status === 'archived' ? 'No archived addresses' : all?.length && status === 'active' ? 'No active addresses' : 'No addresses yet'}
          action={status !== 'active'
            ? <Action variant="secondary" onClick={() => setStatus('active')}>Show active addresses</Action>
            : canCreate && <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add your first address</Action>}
        >
          {status !== 'active' ? 'Try another status.' : 'Add the supplier’s ordering address. It goes on your purchase orders.'}
        </Empty>
      )}
      {resource.data && !resource.data.complete && <p className="client-form-note">Showing the first {all.length} addresses.</p>}
      {open && (open._id ? canEdit : canCreate) && (
        <SupplierChildEditor
          key={open._id || `new-${requestedPurpose}`}
          kind="addresses"
          base={path}
          record={open}
          defaults={canEdit ? defaults : null}
          holderName={field => labelOf(defaults?.[field])}
          onDefaultsConflict={defaultsResource.reload}
          close={closeEditor}
          saved={({ warning: problem } = {}) => {
            closeEditor()
            changed(open._id ? 'Address saved.' : 'Address added.', problem)
          }}
        />
      )}
    </section>
  )
}
