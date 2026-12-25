import { useMemo, useState } from 'react'
import { AlertTriangle, MapPin, Plus, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { AddressEditor } from '../../components/clients/AddressEditor'
import { addressPurposes, canServe, postalLines, readAllPages, suggestedUsage, usageLabels } from '../../components/clients/clientText'
import { Badge } from '../../components/common/Badge'
import { SelectField } from '../../components/common/SelectField'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { askConfirm } from '../../components/common/confirm'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { screenDefaultView, useListView } from '../../hooks/useListView'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../components/workspace/Elements'
import { MutationRetry } from '../../components/workspace/RecordTools'
import { addressFieldLabel } from '../../utils/format'

const statuses = { active: 'Active', inactive: 'Archived', all: 'All addresses' }
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function AddressCard({ address, client, countries, editable, busy, edit, duplicate, toggleDefault, setBoth, changeStatus, view }) {
  const name = address.label || 'Untitled address'
  const lines = postalLines(address, countries)
  const missing = (address.readiness?.missingFields || []).map(addressFieldLabel)
  const incomplete = address.readiness?.complete === false
  // Only the purposes this address type can serve.
  const purposes = addressPurposes.filter(purpose => canServe(address, purpose.key))
  const held = addressPurposes.filter(purpose => client[purpose.field] === address.id)
  const completeFirst = 'Complete this address before making it a default.'

  const details = (
    <div className="client-address-details">
      <address className="client-postal">
        {address.companyName && <strong>{address.companyName}</strong>}
        {lines.map(line => <span key={line}>{line}</span>)}
        {!lines.length && <span className="muted">No street address yet</span>}
      </address>
      {incomplete && (
        <p className="client-address-missing">
          <AlertTriangle size={14} aria-hidden="true" />
          {missing.length ? `Missing ${missing.join(', ').toLowerCase()}` : 'Some details are missing'}
        </p>
      )}
    </div>
  )
  const defaults = editable && address.active
    ? (
      <div className="default-toggles">
        {purposes.map(purpose => {
          const active = held.includes(purpose)
          return (
            <DefaultToggle key={purpose.key} label={purpose.label} active={active} disabled={busy || (!active && incomplete)}
              title={!active && incomplete ? completeFirst : undefined}
              setLabel={`Make ${name} the default ${purpose.key} address`} clearLabel={`Remove ${name} as the default ${purpose.key} address`}
              onClick={() => toggleDefault(purpose, active)} />
          )
        })}
      </div>
    )
    : <DefaultBadges labels={held.map(purpose => purpose.label)} />
  const actions = editable && (
    <div className="actions">
      {address.active && <Action variant="secondary" size="sm" aria-label={`Edit ${name}`} disabled={busy} onClick={edit}>Edit</Action>}
      {address.active && (
        <Action variant="secondary" size="sm" aria-label={`Duplicate ${name}`} title="Make a copy to change, for example another floor in the same building."
          disabled={busy} onClick={duplicate}>Duplicate</Action>
      )}
      {address.active && address.usage === 'both' && held.length < 2 && (
        <Action variant="secondary" size="sm" aria-label={`Use ${name} for billing and shipping`} disabled={busy || incomplete} title={incomplete ? completeFirst : 'Make this the default billing and shipping address.'} onClick={setBoth}>
          Use for both
        </Action>
      )}
      {/* An archived address is restored first, then changed. */}
      <Action variant="secondary" size="sm" aria-label={`${address.active ? 'Archive' : 'Restore'} ${name}`} disabled={busy} onClick={changeStatus}>
        {address.active ? 'Archive' : 'Restore'}
      </Action>
    </div>
  )
  const offBadge = !address.active && <Badge>Archived</Badge>

  if (view === 'table') {
    return (
      <tr className={address.active ? undefined : 'is-archived'}>
        <td>
          <div className="client-row-identity">
            <span className="client-contact-icon" aria-hidden="true"><MapPin size={17} /></span>
            <div>
              <span className="client-contact-name"><strong>{name}</strong>{offBadge}</span>
              <small className="muted">{usageLabels[address.usage]}</small>
            </div>
          </div>
        </td>
        <td>{details}</td>
        <td>{defaults || <span className="muted">—</span>}</td>
        <td>{actions}</td>
      </tr>
    )
  }
  return (
    <article className={`client-contact-card client-address-card${address.active ? '' : ' is-archived'}`} aria-label={name}>
      <header className="client-contact-heading">
        <span className="client-contact-icon" aria-hidden="true"><MapPin size={18} /></span>
        <div className="client-contact-identity"><h3>{name}</h3><p>{usageLabels[address.usage]}</p></div>
        {offBadge}
      </header>
      {details}
      {(defaults || actions) && <footer className="client-contact-footer">{defaults || <span />}{actions}</footer>}
    </article>
  )
}

export function ClientAddresses({ path, client, reloadClient, autoAdd = '', doneAdding }) {
  const workspace = useWorkspace()
  const [state, setState] = useState('active')
  const [editing, setEditing] = useState(null)
  const [flash, setFlash] = useState('')
  const [warning, setWarning] = useState('')
  const [view, setView] = useListView('client-addresses-view', screenDefaultView())
  const command = useMutation()
  const resource = useResource(queryPath(`${path}/addresses`, { state: 'all', limit: 50 }), { load: readAllPages })
  const countries = useResource('/reference/countries')
  const editable = workspace.canWrite('clients.edit') && client.status !== 'archived'
  const canCreate = workspace.canWrite('clients.add') && client.status !== 'archived'
  const busy = command.pending || command.uncertain

  // "Add a billing address" links (client overview, quote step) open the form straight away.
  // The request stays in the URL until the form closes.
  // A new address starts as the kind the client is still missing.
  const { defaultBillingAddressId, defaultShippingAddressId } = client
  const requested = useMemo(
    () => (autoAdd && canCreate
      ? { usage: suggestedUsage({ defaultBillingAddressId, defaultShippingAddressId }, autoAdd === 'shipping' ? 'shipping' : 'billing') }
      : null),
    [autoAdd, canCreate, defaultBillingAddressId, defaultShippingAddressId],
  )
  const open = editing || requested

  function closeEditor() {
    setEditing(null)
    if (requested) doneAdding?.()
  }

  const all = resource.data?.items
  const items = useMemo(() => {
    const rank = address => [client.defaultBillingAddressId, client.defaultShippingAddressId].includes(address.id) ? 0 : 1
    return (all || [])
      .filter(address => state === 'all' || (state === 'active' ? address.active : !address.active))
      .sort((a, b) => rank(a) - rank(b) || collator.compare(a.label || '', b.label || ''))
  }, [all, state, client.defaultBillingAddressId, client.defaultShippingAddressId])

  function changed(message = '', problem = '') {
    closeEditor()
    setFlash(message)
    setWarning(problem)
    resource.reload()
    reloadClient()
  }

  async function setDefaults(changes, message) {
    if (await command.run('put', `${path}/address-defaults`, { expectedVersion: client.__v, ...changes })) changed(message)
  }

  async function duplicate(address) {
    const result = await command.run('post', `${path}/addresses/${address.id}/copy`, { expectedSourceRevision: address.revision })
    if (!result) return
    changed(`Copy of ${address.label || 'the address'} added. Change what is different and save.`)
    // Open the copy, since the point of duplicating is to change something.
    if (result.data?.id) setEditing(result.data)
  }

  // Archiving clears the address as a default; restoring does not bring the default back.
  async function changeStatus(address) {
    const name = address.label || 'this address'
    const restoring = !address.active
    const isDefault = [client.defaultBillingAddressId, client.defaultShippingAddressId].includes(address.id)
    if (!restoring && !await askConfirm({
      title: 'Archive address?',
      message: `Archive ${name}? ${isDefault ? 'It stops being a default address. ' : ''}It can’t be chosen for new quotes and orders until it is restored.`,
      confirmLabel: 'Archive',
      tone: 'danger',
    })) return
    if (await command.run('patch', `${path}/addresses/${address.id}`, { expectedRevision: address.revision, active: restoring })) {
      changed(restoring ? `${address.label || 'Address'} restored.` : `${address.label || 'Address'} archived.`)
    }
  }

  const countryList = countries.data?.countries || []
  const records = items.map(address => (
    <AddressCard key={address.id} address={address} client={client} countries={countryList} editable={editable} busy={busy} view={view}
      edit={() => setEditing(address)}
      duplicate={() => duplicate(address)}
      changeStatus={() => changeStatus(address)}
      toggleDefault={(purpose, active) => setDefaults(
        { [purpose.key]: active ? null : { addressId: address.id, expectedRevision: address.revision } },
        active ? `No default ${purpose.key} address now.` : `${address.label || 'Address'} is now the default ${purpose.key} address.`,
      )}
      setBoth={() => {
        const pointer = { addressId: address.id, expectedRevision: address.revision }
        setDefaults({ billing: pointer, shipping: pointer }, `${address.label || 'Address'} is now the default billing and shipping address.`)
      }}
    />
  ))
  const addButton = canCreate && <Action onClick={() => setEditing({ usage: suggestedUsage(client) })}><Plus size={16} aria-hidden="true" />Add address</Action>

  return (
    <section className="panel client-tab-section" aria-labelledby="client-addresses-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="client-addresses-title">Addresses</h2>
          <p>The default billing address goes on quotes and invoices. The default shipping address is where orders go.</p>
        </div>
        {addButton}
      </header>
      {(all?.length > 0 || state !== 'active') && (
        <div className="client-tab-toolbar">
          <SelectField aria-label="Address status" value={state} searchable={false} onChange={event => setState(event.target.value)}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <ListViewSwitch view={view} onChange={setView} label="Address view" />
          <Action variant="secondary" aria-label="Refresh addresses" title="Refresh addresses" disabled={resource.loading}
            onClick={() => { resource.reload(); reloadClient() }}>
            <RefreshCw size={16} aria-hidden="true" />
          </Action>
        </div>
      )}
      {flash && <p className="notice client-inline-flash" role="status">{flash}</p>}
      {warning && <p className="client-inline-warning" role="alert">{warning}</p>}
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <ErrorNotice error={command.error} />
      <MutationRetry mutation={command} saved={() => changed()} />
      {resource.loading ? (
        <ListSkeleton label="Loading addresses…" variant={view === 'cards' ? 'cards' : 'table'} columns={['Address', 'Street address', 'Default for', 'Actions']} rows={4} />
      ) : items.length ? (
        view === 'cards' ? <div className="client-contact-cards">{records}</div> : (
          <div className="table-scroll directory-table-scroll" role="region" aria-label="Addresses table" tabIndex={0}>
            <table className="data-table directory-table client-contact-table">
              <caption className="sr-only">Client addresses</caption>
              <thead><tr><th scope="col">Address</th><th scope="col">Street address</th><th scope="col">Default for</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{records}</tbody>
            </table>
          </div>
        )
      ) : !resource.error && (
        <Empty
          icon={<MapPin size={24} aria-hidden="true" />}
          title={state === 'inactive' ? 'No archived addresses' : all?.length ? 'No active addresses' : 'No addresses yet'}
          action={state !== 'active'
            ? <Action variant="secondary" onClick={() => setState('active')}>Show active addresses</Action>
            : addButton}
        >
          {state !== 'active' ? 'Try another status.' : 'Add a billing address to send quotes, and a shipping address for orders.'}
        </Empty>
      )}
      {resource.data && !resource.data.complete && <p className="client-form-note">Showing the first {all.length} addresses.</p>}
      {open && (open.id ? editable : canCreate) && (
        <AddressEditor
          key={open.id || `new-${open.usage || ''}`}
          path={path}
          address={open}
          client={client}
          close={closeEditor}
          saved={({ warning: problem } = {}) => changed(open.id ? 'Address saved.' : 'Address added.', problem)}
        />
      )}
    </section>
  )
}
