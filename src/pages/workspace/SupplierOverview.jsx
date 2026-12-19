import { useId } from 'react'
import { Building2, Check, ChevronRight, ExternalLink, Mail, MapPin, NotebookPen, Phone, UserRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { Badge } from '../../components/common/Badge'
import { RichText } from '../../components/common/RichText'
import { phoneHref, phoneLabel, postalLines, readAllPages } from '../../components/clients/clientText'
import { addressPurposeList } from '../../components/suppliers/supplierPurposes'
import { addressName, addressReadyFor, capabilityNames, missingText, orderReadiness, websiteLabel } from '../../components/suppliers/supplierText'
import { Action, ErrorNotice } from '../../components/workspace/Elements'

function Card({ icon: Icon, title, action, className = '', children }) {
  const id = useId()
  return (
    <section className={`panel client-card ${className}`.trim()} aria-labelledby={id}>
      <header className="client-card-heading">
        <h2 id={id}><Icon size={17} aria-hidden="true" />{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function CardLink({ onClick, children, ...props }) {
  return (
    <Action variant="text-button" className="client-card-link" onClick={onClick} {...props}>
      {children}
      <ChevronRight size={15} aria-hidden="true" />
    </Action>
  )
}

function Fact({ label, children }) {
  return (
    <div className="client-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

const notSet = <span className="muted">Not set</span>
const loadingText = <span className="muted">Loading…</span>

function Person({ contact }) {
  return (
    <div className="client-person">
      <strong>{contact.name}</strong>
      {contact.jobTitle && <span className="muted">{contact.jobTitle}</span>}
      {contact.email && <a className="app-link" href={`mailto:${contact.email}`}><Mail size={14} aria-hidden="true" />{contact.email}</a>}
      {contact.phone && <a className="app-link" href={phoneHref(contact.phone)}><Phone size={14} aria-hidden="true" />{phoneLabel(contact.phone)}</a>}
    </div>
  )
}

/**
 * What a purchase order still needs from this supplier, each with the one action that fixes it.
 * Hidden once everything is in place.
 */
function Readiness({ steps, decorator }) {
  const done = steps.filter(step => step.done).length
  if (!steps.length || done === steps.length) return null
  return (
    <section className="panel client-readiness" aria-labelledby="supplier-readiness-title">
      <header className="client-readiness-heading">
        <div>
          <h2 id="supplier-readiness-title">Get ready to order</h2>
          <p>
            Purchase orders are emailed to the primary contact and carry the ordering address.
            {decorator ? ' Decorators also need a receiving address for blank goods.' : ''}
          </p>
        </div>
        <span className="client-readiness-count">{done} of {steps.length} done</span>
      </header>
      <div className="client-readiness-bar" aria-hidden="true">
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="client-readiness-steps">
        {steps.map(step => (
          <li key={step.key} className={step.done ? 'is-done' : undefined}>
            <span className="client-readiness-mark" aria-hidden="true">{step.done && <Check size={14} />}</span>
            <div>
              <strong>{step.title}</strong>
              <span>{step.done ? step.doneText : step.todoText}</span>
            </div>
            {!step.done && step.action}
            <span className="sr-only">{step.done ? 'Done' : 'To do'}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function SupplierOverview({ path, supplier, canEdit, canArchive, openTab, onEdit, onArchive }) {
  const workspace = useWorkspace()
  const archived = supplier.status === 'archived'
  const defaultsResource = useResource(`${path}/defaults`)
  const contacts = useResource(queryPath(`${path}/contacts`, { status: 'active', limit: 50 }), { load: readAllPages })
  const addresses = useResource(queryPath(`${path}/addresses`, { status: 'active', limit: 50 }), { load: readAllPages })
  const countries = useResource('/reference/countries')
  const countryList = countries.data?.countries || []

  const defaults = defaultsResource.data?.defaults || null
  const contactList = contacts.data?.items || []
  const addressList = addresses.data?.items || []
  const primary = defaults?.primaryContactId ? contactList.find(contact => contact._id === defaults.primaryContactId) : null
  const decorator = (supplier.capabilities || []).includes('decorator')
  const canAdd = !archived && workspace.canWrite('suppliers.add')
  const canChoose = !archived && workspace.canWrite('suppliers.edit')

  // Ordering always shows; receiving for decorators; ship-from and returns once chosen.
  const shownPurposes = addressPurposeList.filter(purpose =>
    purpose.key === 'ordering' || (purpose.key === 'receiving' && decorator) || defaults?.[purpose.field])

  const steps = !archived && defaults && contacts.data && addresses.data
    ? orderReadiness({ supplier, defaults, contacts: contactList, addresses: addressList }).map(step => {
      const button = (label, onClick) => <Action variant="secondary" size="sm" onClick={onClick}>{label}</Action>
      let action = null
      if (step.fix === 'add-contact' && canAdd) action = button('Add a contact', () => openTab('contacts', 'contact'))
      else if (step.fix === 'choose-contact' && canChoose) action = button('Choose a contact', () => openTab('contacts'))
      else if (step.fix === 'fix-contact' && canChoose) action = button('Add their email', () => openTab('contacts'))
      else if (step.fix === 'add-address' && canAdd) action = button('Add an address', () => openTab('addresses', step.purpose))
      else if (step.fix === 'choose-address' && canChoose) action = button('Choose an address', () => openTab('addresses'))
      else if (step.fix === 'finish-address' && canChoose) action = button('Finish the address', () => openTab('addresses'))
      return { ...step, action }
    })
    : []

  const facts = [
    ['Type', capabilityNames(supplier).length
      ? <span className="client-fact-inline">{capabilityNames(supplier).map(name => <Badge key={name} tone="info">{name}</Badge>)}</span>
      : notSet],
    ['Website', supplier.website
      ? <a className="app-link supplier-external-link" href={supplier.website} target="_blank" rel="noreferrer noopener">
        {websiteLabel(supplier.website)}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
      </a>
      : notSet],
    ['General email', supplier.email ? <a className="app-link" href={`mailto:${supplier.email}`}>{supplier.email}</a> : notSet],
    ['Phone', supplier.phone ? <a className="app-link" href={phoneHref(supplier.phone)}>{phoneLabel(supplier.phone)}</a> : notSet],
    ['Our account number', supplier.accountNumber || notSet],
    ...(supplier.supplierCode ? [['Supplier code', supplier.supplierCode]] : []),
  ]

  return (
    <div className="client-overview">
      <Readiness steps={steps} decorator={decorator} />
      <div className="client-overview-grid">
        <Card icon={Building2} title="Business details"
          action={canEdit && <Action variant="text-button" className="client-card-link" aria-label="Edit business details" onClick={onEdit}>Edit</Action>}>
          <dl className="client-facts">
            {facts.map(([label, value]) => <Fact key={label} label={label}>{value}</Fact>)}
          </dl>
        </Card>

        <Card icon={UserRound} title="Primary contact" action={<CardLink onClick={() => openTab('contacts')}>All contacts</CardLink>}>
          <ErrorNotice error={defaultsResource.error || contacts.error} retry={() => { defaultsResource.reload(); contacts.reload() }} />
          {defaultsResource.loading || contacts.loading ? loadingText : primary ? (
            <>
              <Person contact={primary} />
              {!primary.email && <p className="client-fact-warning">Add an email for {primary.name}. Purchase orders are sent by email.</p>}
            </>
          ) : (
            <p className="muted client-card-empty">
              {contactList.length ? 'Not chosen yet. Purchase orders are emailed to the primary contact.' : 'No contacts yet. Add the person who takes your orders.'}
            </p>
          )}
        </Card>

        <Card icon={MapPin} title="Default addresses" action={<CardLink onClick={() => openTab('addresses')}>All addresses</CardLink>}>
          <ErrorNotice error={defaultsResource.error || addresses.error} retry={() => { defaultsResource.reload(); addresses.reload() }} />
          {defaultsResource.loading || addresses.loading ? loadingText : (
            <dl className="client-facts">
              {shownPurposes.map(purpose => {
                const address = addressList.find(item => item._id === defaults?.[purpose.field])
                return (
                  <Fact key={purpose.key} label={purpose.label}>
                    {address ? (
                      <>
                        <address className="client-postal">
                          <strong>{addressName(address)}</strong>
                          {postalLines(address, countryList).map(line => <span key={line}>{line}</span>)}
                        </address>
                        {!addressReadyFor(address, purpose.key) && (
                          <span className="client-fact-warning">Missing {missingText(address, purpose.key) || 'some details'}.</span>
                        )}
                      </>
                    ) : <span className="muted">Not chosen yet</span>}
                  </Fact>
                )
              })}
            </dl>
          )}
        </Card>

        <Card icon={NotebookPen} title="Notes" className="client-card--wide"
          action={canEdit && <Action variant="text-button" className="client-card-link" aria-label="Edit notes" onClick={onEdit}>Edit</Action>}>
          {supplier.notesHtml
            ? <RichText value={supplier.notesHtml} />
            : <p className="muted client-card-empty">No notes yet. Add lead times, minimums, or anything the team should know.</p>}
        </Card>
      </div>
      {canArchive && (
        <footer className="client-overview-footer">
          <Action variant="text-button" className="client-archive-button" onClick={onArchive}>Archive supplier</Action>
        </footer>
      )}
    </div>
  )
}
