import { useState } from 'react'
import { Mail, MapPin, Phone, Plus, UserRound } from 'lucide-react'
import { useMutation } from '../../hooks/useMutation'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { MutationRetry, Pager } from '../workspace/RecordTools'
import { SectionHeading } from '../workspace/SectionHeading'
import {
  Action,
  Empty,
  ErrorNotice,
  ListSkeleton,
  Status,
} from '../workspace/Elements'
import { formatNumber } from '../../utils/phone'
import { addressFieldLabel } from '../../utils/format'
import { askConfirm } from '../common/confirm'
import { SelectField } from '../common/SelectField'
import { purposeLabel } from './supplierPurposes'
import { SupplierChildEditor } from './SupplierChildEditor'
import { ListViewSwitch } from '../common/ListViewSwitch'
import { useListView } from '../../hooks/useListView'

function SupplierContactCard({ contact, actions, view }) {
  const details = <div className="supplier-contact-details">
    <p><Mail size={15} aria-hidden="true" /><span>{contact.email || 'Email required before editing or restoring'}</span></p>
    {contact.phone && <p><Phone size={15} aria-hidden="true" /><span>{formatNumber(contact.phone)}</span></p>}
  </div>
  const purposes = contact.purposes?.length > 0 && <ul className="supplier-contact-purposes" aria-label="Contact responsibilities">
    {contact.purposes.map(value => <li key={value}>{purposeLabel(value)}</li>)}
  </ul>
  if (view === 'table') return <tr>
    <td><strong>{contact.name || 'Saved contact'}</strong>{contact.jobTitle && <small className="muted">{contact.jobTitle}</small>}</td>
    <td>{details}</td><td>{purposes || <span className="muted">None assigned</span>}</td>
    <td><Status value={contact.status} /></td><td>{actions}</td>
  </tr>
  return (
    <article className="supplier-contact-card">
      <header className="supplier-contact-heading">
        <span className="supplier-contact-icon" aria-hidden="true">
          <UserRound size={18} />
        </span>
        <div className="supplier-contact-identity">
          <h3>{contact.name || 'Saved contact'}</h3>
          {contact.jobTitle && <p>{contact.jobTitle}</p>}
        </div>
        <Status value={contact.status} />
      </header>
      {details}
      {(contact.purposes?.length > 0 || actions) && (
        <footer className="supplier-contact-footer">
          {purposes}
          {actions}
        </footer>
      )}
    </article>
  )
}

function SupplierAddressCard({ address: record, countries, actions, view }) {
  const address = record.address || {}
  const street = [address.line1, address.line2].filter(Boolean).join(', ')
  const locality = [
    address.city,
    address.region || address.stateName || address.stateCode?.split('-').at(-1),
    address.postalCode,
  ]
    .filter(Boolean)
    .join(', ')
  const country = address.countryName || countries.find(item => item.code === address.country)?.name || address.country
  const missing = (record.readiness?.missingFields || []).map(addressFieldLabel)

  const details = <div className="supplier-address-details">
        <p className="supplier-address-location">
          {street && <span>{street}</span>}
          {locality && <span>{locality}</span>}
          {country && <span>{country}</span>}
          {!street && !locality && !country && <span>No address details added yet.</span>}
        </p>
        {record.readiness && (
          <p className="supplier-address-readiness">
            {record.readiness.complete
              ? 'Complete · Delivery unverified'
              : missing.length ? `Missing: ${missing.join(', ')}` : 'Incomplete address'}
          </p>
        )}
      </div>
  const purposes = record.purposes?.length > 0 && <ul className="supplier-address-purposes" aria-label="Address purposes">
    {record.purposes.map(value => <li key={value}>{purposeLabel(value)}</li>)}
  </ul>
  if (view === 'table') return <tr>
    <td><strong>{record.label || record.name || 'Saved address'}</strong></td>
    <td>{details}</td><td>{purposes || <span className="muted">None assigned</span>}</td>
    <td><Status value={record.status} /></td><td>{actions}</td>
  </tr>

  return (
    <article className="supplier-address-card">
      <header className="supplier-address-heading">
        <span className="supplier-address-icon" aria-hidden="true">
          <MapPin size={18} />
        </span>
        <h3>{record.label || record.name || 'Saved address'}</h3>
        <Status value={record.status} />
      </header>
      {details}
      {(purposes || actions) && (
        <footer className="supplier-address-footer">
          {purposes}
          {actions}
        </footer>
      )}
    </article>
  )
}

export function SupplierChildrenPanel({
  kind,
  base,
  canEdit,
  parentArchived,
  changed,
}) {
  const workspace = useWorkspace()
  const canCreate = !parentArchived && workspace.canWrite('suppliers.add')
  const canDelete = !parentArchived && workspace.canWrite('suppliers.delete')
  const [open, setOpen] = useState(null)
  const [pages, setPages] = useState([])
  const [status, setStatus] = useState('active')
  const [view, setView] = useListView(`supplier-${kind}-view`, 'cards')
  const resource = useResource(
    queryPath(`${base}/${kind}`, { status, limit: 25, after: pages.at(-1) }),
  )
  const countries = useResource(kind === 'addresses' ? '/reference/countries' : null)
  const mutation = useMutation()

  async function lifecycle(child) {
    const action = child.status === 'active' ? 'archive' : 'restore'
    const ok = await askConfirm({
      title: action === 'archive' ? 'Archive record?' : 'Restore record?',
      message: `${action === 'archive' ? 'Archive' : 'Restore'} this record? Archiving clears affected defaults. Restore does not reinstate them.`,
      confirmLabel: action === 'archive' ? 'Archive' : 'Restore',
      cancelLabel: 'Cancel',
      tone: action === 'archive' ? 'danger' : 'primary',
    })
    if (!ok) return
    if (kind === 'contacts' && action === 'restore' && !child.email) {
      setOpen(child)
      return
    }
    if (
      await mutation.run('post', `${base}/${kind}/${child._id}/${action}`, {
        expectedRevision: child.revision,
      })
    ) {
      resource.reload()
      changed()
    }
  }

  const records = (resource.data?.items || []).map(child => {
    const actions = (canEdit || canDelete) && <div className="actions">
      {canEdit && child.status === 'active' && <Action variant="secondary" onClick={() => setOpen(child)}>Edit</Action>}
      {(child.status === 'active' ? canDelete : canEdit) && <Action variant="secondary" disabled={mutation.pending || mutation.uncertain} onClick={() => lifecycle(child)}>
        {child.status === 'active' ? 'Archive' : 'Restore'}
      </Action>}
    </div>
    return kind === 'addresses'
      ? <SupplierAddressCard key={child._id} address={child} countries={countries.data?.countries || []} actions={actions} view={view} />
      : <SupplierContactCard key={child._id} contact={child} actions={actions} view={view} />
  })

  return (
    <>
      <div className="supplier-children-toolbar">
        <SectionHeading
          title={kind === 'contacts' ? 'People' : 'Saved addresses'}
          description={
            kind === 'contacts'
              ? 'The people you work with at this supplier.'
              : 'Ordering, ship-from, returns, and receiving places.'
          }
          actions={
            <div className="supplier-children-actions">
              <SelectField
                aria-label={kind === 'contacts' ? 'Contact status' : 'Address status'}
                title={kind === 'contacts' ? 'Contact status' : 'Address status'}
                className="supplier-children-status-filter"
                value={status}
                searchable={false}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'archived', label: 'Archived' },
                  { value: 'all', label: 'All' },
                ]}
                onChange={(event) => {
                  setStatus(event.target.value)
                  setPages([])
                }}
              />
              <ListViewSwitch view={view} onChange={setView} label={kind === 'contacts' ? 'Contact view' : 'Address view'} />
              {canCreate ? (
                <Action onClick={() => setOpen({})}><Plus size={16} aria-hidden="true" />{kind === 'contacts' ? 'Add contact' : 'Add address'}</Action>
              ) : null}
            </div>
          }
        />
      </div>
      {parentArchived && (
        <p className="notice">
          Restore this supplier before changing its records.
        </p>
      )}
      <ErrorNotice
        error={resource.error || mutation.error}
        retry={resource.reload}
      />
      <MutationRetry
        mutation={mutation}
        saved={() => {
          resource.reload()
          changed()
        }}
      />
      {resource.loading ? (
        <ListSkeleton label={`Loading ${kind}…`} variant={view === 'cards' ? 'cards' : 'table'} columns={[kind === 'contacts' ? 'Contact' : 'Address', 'Details', 'Purposes', 'Status', 'Actions']} rows={4} />
      ) : resource.data?.items?.length ? (
        view === 'cards' ? <div className={kind === 'addresses' ? 'supplier-address-grid' : 'supplier-contact-cards'}>{records}</div> : (
          <div className="table-scroll directory-table-scroll" role="region" aria-label={`${kind === 'contacts' ? 'Contacts' : 'Addresses'} table`} tabIndex={0}>
            <table className="data-table directory-table">
              <caption className="sr-only">Supplier {kind}</caption>
              <thead><tr><th scope="col">{kind === 'contacts' ? 'Contact' : 'Address'}</th><th scope="col">{kind === 'contacts' ? 'Contact details' : 'Postal details'}</th><th scope="col">{kind === 'contacts' ? 'Responsibilities' : 'Purposes'}</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{records}</tbody>
            </table>
          </div>
        )
      ) : (
        !resource.error && (
          <Empty title={status === 'active' ? `No ${kind} yet` : `No matching ${kind}`}>
            {status === 'active' ? `Add ${kind === 'contacts' ? 'a contact' : 'an address'} for this supplier.` : 'Try a different status.'}
          </Empty>
        )
      )}
      <Pager
        resource={resource}
        pages={pages}
        setPages={setPages}
        label={kind}
      />
      {open && (open._id ? canEdit : canCreate) && (
        <SupplierChildEditor
          kind={kind}
          base={base}
          record={open}
          close={() => setOpen(null)}
          saved={() => {
            setOpen(null)
            resource.reload()
            changed()
          }}
        />
      )}
    </>
  )
}
