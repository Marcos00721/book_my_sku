import { useState } from 'react'
import { MapPin, Plus, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { AddressEditor } from '../../components/clients/AddressEditor'
import { SelectField } from '../../components/common/SelectField'
import { CursorPager } from '../../components/workspace/CursorPager'
import { Action, Dialog, Empty, ErrorNotice, ListSkeleton, SaveFooter, Status } from '../../components/workspace/Elements'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { useListView } from '../../hooks/useListView'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { addressFieldLabel } from '../../utils/format'

const usageLabel = usage => usage === 'both' ? 'Billing & shipping' : usage === 'shipping' ? 'Shipping' : 'Billing'
const PURPOSES = [{ key: 'billing', label: 'Billing', field: 'defaultBillingAddressId' }, { key: 'shipping', label: 'Shipping', field: 'defaultShippingAddressId' }]

function AddressCard({ address, client, countries, editable, edit, copy, toggleDefault, setBoth, view }) {
  const postal = address.address || {}
  const name = address.label || 'Untitled address'
  const country = postal.countryName || countries.find(item => item.code === postal.country)?.name || postal.country
  const location = [postal.city, postal.region || postal.stateName || postal.stateCode?.split('-').at(-1), postal.postalCode].filter(Boolean).join(', ')
  const missing = (address.readiness?.missingFields || []).map(addressFieldLabel)
  const incomplete = address.readiness?.complete === false
  // Only the purposes this address type can serve.
  const purposes = PURPOSES.filter(purpose => address.usage === 'both' || address.usage === purpose.key)
  const held = PURPOSES.filter(purpose => client[purpose.field] === address.id)

  const details = <div className="supplier-address-details">
    <address className="client-address-postal">
      {address.companyName && <strong>{address.companyName}</strong>}
      {postal.line1 && <span>{postal.line1}</span>}
      {postal.line2 && <span>{postal.line2}</span>}
      {location && <span>{location}</span>}
      {country && <span>{country}</span>}
      {!postal.line1 && !location && !country && <span className="muted">No postal details yet</span>}
    </address>
    {incomplete && <p className="supplier-address-readiness">{missing.length ? `Missing: ${missing.join(', ')}` : 'Incomplete address'}</p>}
  </div>
  const status = <Status value={address.active ? 'active' : 'inactive'} />
  const defaults = editable && address.active
    ? <div className="default-toggles">{purposes.map(purpose => {
      const active = held.includes(purpose)
      return <DefaultToggle key={purpose.key} label={purpose.label} active={active} disabled={!active && incomplete}
        title={!active && incomplete ? 'Complete this address before setting it as a default.' : undefined}
        setLabel={`Use ${name} for ${purpose.key}`} clearLabel={`Clear ${name} as ${purpose.key} default`}
        onClick={() => toggleDefault(purpose, active)} />
    })}</div>
    : <DefaultBadges labels={held.map(purpose => purpose.label)} />
  const actions = editable && <div className="actions">
    <Action variant="secondary" aria-label={`Edit ${name}`} onClick={edit}>Edit</Action>
    {address.active && <Action variant="secondary" aria-label={`Copy ${name}`} onClick={copy}>Copy</Action>}
    {address.active && address.usage === 'both' && held.length < 2 && <Action variant="secondary" disabled={incomplete} title={incomplete ? 'Complete this address before setting it as a default.' : undefined} onClick={setBoth}>Use for both</Action>}
  </div>

  if (view === 'table') return <tr>
    <td><strong>{name}</strong><small className="muted">{usageLabel(address.usage)}</small></td>
    <td>{details}</td><td>{defaults || <span className="muted">None</span>}</td><td>{status}</td><td>{actions}</td>
  </tr>

  return <article className="supplier-address-card" aria-label={name}>
    <header className="supplier-address-heading">
      <span className="supplier-address-icon" aria-hidden="true"><MapPin size={18} /></span>
      <div className="supplier-contact-identity"><h3>{name}</h3><p>{usageLabel(address.usage)}</p></div>
      {status}
    </header>
    {details}
    {(defaults || actions) && <footer className="supplier-address-footer">{defaults}{actions}</footer>}
  </article>
}

export function ClientAddresses({ path, client, reloadClient }) {
  const workspace = useWorkspace()
  const [state, setState] = useState('active')
  const [history, setHistory] = useState([])
  const [editing, setEditing] = useState(null)
  const [command, setCommand] = useState(null)
  const [view, setView] = useListView('client-addresses-view', 'cards')
  const resource = useResource(queryPath(`${path}/addresses`, { state, after: history.at(-1), limit: 25 }))
  const countries = useResource('/reference/countries')
  const items = resource.data?.items || []
  const editable = workspace.canWrite('clients.edit') && client.status !== 'archived'
  const canCreate = workspace.canWrite('clients.add') && client.status !== 'archived'

  function saved() {
    setEditing(null)
    setCommand(null)
    resource.reload()
    reloadClient()
  }

  // One step for an address that serves both purposes.
  function setBoth(address) {
    const pointer = { addressId: address.id, expectedRevision: address.revision }
    setCommand({
      title: 'Set billing and shipping default',
      description: `Use ${address.label || 'this address'} for billing and shipping? Changes to this address will apply to both.`,
      method: 'put', path: `${path}/address-defaults`,
      payload: { expectedVersion: client.__v, billing: pointer, shipping: pointer },
    })
  }

  // Set this address as the billing/shipping default, or clear it if it already is.
  function toggleDefault(address, purpose, active) {
    setCommand({
      title: `${active ? 'Clear' : 'Set'} ${purpose.key} default`,
      description: active
        ? 'The saved address will remain available.'
        : `Use ${address.label || 'this address'} as the ${purpose.key} default?`,
      method: 'put', path: `${path}/address-defaults`,
      payload: {
        expectedVersion: client.__v,
        [purpose.key]: active ? null : { addressId: address.id, expectedRevision: address.revision },
      },
    })
  }

  const records = items.map(address => <AddressCard key={address.id} address={address} client={client} countries={countries.data?.countries || []} editable={editable} view={view}
    edit={() => setEditing(address)}
    copy={() => setCommand({
      title: 'Copy address', description: 'Create a separate address. Future edits will not affect the original.',
      method: 'post', path: `${path}/addresses/${address.id}/copy`,
      payload: { expectedSourceRevision: address.revision }, label: 'Copy',
    })}
    toggleDefault={(purpose, active) => toggleDefault(address, purpose, active)}
    setBoth={() => setBoth(address)}
  />)

  return <div className="client-addresses">
    <div className="client-addresses-heading">
      <h2>Addresses</h2>
      {canCreate && <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add address</Action>}
    </div>
    <div className="client-addresses-toolbar">
      <SelectField aria-label="Status" title="Address status" value={state} searchable={false} onChange={event => {
        setState(event.target.value)
        setHistory([])
      }}>
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
        <option value="all">All addresses</option>
      </SelectField>
      <ListViewSwitch view={view} onChange={setView} label="Address view" />
      <Action variant="secondary" className="client-address-refresh" aria-label="Refresh addresses" title="Refresh addresses" disabled={resource.loading} onClick={() => {
        resource.reload()
        reloadClient()
      }}><RefreshCw size={17} aria-hidden="true" /></Action>
    </div>
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {resource.loading ? <ListSkeleton label="Loading addresses…" variant={view === 'cards' ? 'cards' : 'table'} columns={['Address', 'Postal details', 'Default for', 'Status', 'Actions']} rows={4} /> : items.length ? view === 'cards' ? <div className="supplier-address-grid">{records}</div> : (
      <div className="table-scroll directory-table-scroll" role="region" aria-label="Addresses table" tabIndex={0}>
        <table className="data-table directory-table">
          <caption className="sr-only">Client addresses</caption>
          <thead><tr><th scope="col">Address</th><th scope="col">Postal details</th><th scope="col">Default for</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{records}</tbody>
        </table>
      </div>
    ) : !resource.error && <Empty title={history.length ? 'No addresses on this page' : state === 'active' ? 'No addresses yet' : 'No matching addresses'}>
      {state === 'active' ? 'Add a billing or shipping address.' : 'Try a different status.'}
    </Empty>}
    {resource.data && (items.length > 0 || history.length > 0) && <CursorPager count={items.length} label={items.length === 1 ? 'address' : 'addresses'} pages={history} setPages={setHistory} next={resource.data.next} />}
    {editing && (editing.id ? editable : canCreate) && <AddressEditor path={path} address={editing} close={() => setEditing(null)} saved={saved} />}
    {command && editable && <AddressCommand command={command} close={() => setCommand(null)} saved={saved} />}
  </div>
}

function AddressCommand({ command, close, saved }) {
  const mutation = useMutation()
  return <Dialog title={command.title} close={close} locked={mutation.pending || mutation.uncertain}>
    <p className="muted">{command.description}</p>
    <form onSubmit={async event => {
      event.preventDefault()
      if (await mutation.run(command.method, command.path, command.payload)) saved()
    }}>
      <SaveFooter mutation={mutation} close={close} label={command.label || 'Confirm'} />
    </form>
  </Dialog>
}
