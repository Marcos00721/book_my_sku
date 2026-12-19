import { Building2, Check, ChevronRight, Mail, MapPin, NotebookPen, Phone, UsersRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { Badge } from '../../components/common/Badge'
import { RichText } from '../../components/common/RichText'
import { canServe, managerNote, phoneHref, phoneLabel, postalLines, readAllPages, relationships, termsDueText } from '../../components/clients/clientText'
import { Action, ErrorNotice } from '../../components/workspace/Elements'

function Card({ icon: Icon, title, action, className = '', children }) {
  return (
    <section className={`panel client-card ${className}`.trim()}>
      <header className="client-card-heading">
        <h2><Icon size={17} aria-hidden="true" />{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function CardLink({ onClick, children }) {
  return (
    <Action variant="text-button" className="client-card-link" onClick={onClick}>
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

function websiteLabel(url) {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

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

function Postal({ address, countries }) {
  return (
    <address className="client-postal">
      {address.companyName && <strong>{address.companyName}</strong>}
      {postalLines(address, countries).map(line => <span key={line}>{line}</span>)}
    </address>
  )
}

/**
 * What still blocks a quote or an order, each with the one action that fixes it.
 * Hidden once everything is in place.
 */
function Readiness({ steps }) {
  const done = steps.filter(step => step.done).length
  if (!steps.length || done === steps.length) return null
  return (
    <section className="panel client-readiness" aria-labelledby="client-readiness-title">
      <header className="client-readiness-heading">
        <div>
          <h2 id="client-readiness-title">Get ready to quote</h2>
          <p>Quotes need a billing contact and a billing address. Orders also need a shipping address.</p>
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

export function ClientOverview({ path, client, management, canEdit, canArchive, openTab, onEdit, onEditRelationship, onArchive, reloadClient }) {
  const workspace = useWorkspace()
  const canSeeContacts = workspace.can('contacts.view')
  const defaults = useResource(canSeeContacts ? `${path}/contacts/defaults` : null)
  const contacts = useResource(canSeeContacts ? queryPath(`${path}/contacts`, { state: 'active', limit: 50 }) : null, { load: readAllPages })
  const addresses = useResource(queryPath(`${path}/addresses`, { state: 'active', limit: 50 }), { load: readAllPages })
  const countries = useResource('/reference/countries')
  const industry = useResource(client.industryId ? `${path}/industry` : null)
  const shippingDefault = useMutation()
  const archived = client.status === 'archived'

  const contactList = contacts.data?.items || []
  const contactById = id => (id ? contactList.find(contact => contact._id === id) : null)
  const primary = contactById(defaults.data?.primaryContactId)
  const billing = contactById(defaults.data?.billingContactId)
  const addressList = addresses.data?.items || []
  const addressById = id => (id ? addressList.find(address => address.id === id) : null)
  const billingAddress = addressById(client.defaultBillingAddressId)
  const shippingAddress = addressById(client.defaultShippingAddressId)
  const countryList = countries.data?.countries || []

  const canAddContacts = !archived && workspace.canWrite('contacts.add')
  const canSetContactRoles = !archived && (workspace.canWrite('contacts.edit') || workspace.canWrite('contacts.delete') || workspace.canWrite('clients.edit'))
  const canAddAddresses = !archived && workspace.canWrite('clients.add')

  // The billing address can also be the shipping address in one click.
  async function shipToBillingAddress() {
    const result = await shippingDefault.run('put', `${path}/address-defaults`, {
      expectedVersion: client.__v,
      shipping: { addressId: billingAddress.id, expectedRevision: billingAddress.revision },
    })
    if (result) reloadClient()
  }

  const steps = []
  const contactsReady = !canSeeContacts || (defaults.data && contacts.data)
  if (!archived && contactsReady && addresses.data) {
    if (canSeeContacts) {
      const withEmail = contactList.some(contact => contact.email)
      steps.push({
        key: 'billing-contact',
        title: 'Billing contact',
        done: Boolean(billing?.email),
        doneText: `${billing?.name} gets quotes and invoices.`,
        todoText: billing ? `${billing.name} has no email. Quotes and invoices are sent by email.` : 'The person who gets quotes and invoices by email.',
        action: billing && !billing.email && canSetContactRoles
          ? <Action variant="secondary" size="sm" onClick={() => openTab('contacts')}>Add their email</Action>
          : withEmail && canSetContactRoles
            ? <Action variant="secondary" size="sm" onClick={() => openTab('contacts')}>Choose a contact</Action>
            : canAddContacts ? <Action variant="secondary" size="sm" onClick={() => openTab('contacts', 'billing')}>Add a contact</Action> : null,
      })
    }
    const billingCandidates = addressList.some(address => canServe(address, 'billing'))
    steps.push({
      key: 'billing-address',
      title: 'Billing address',
      done: Boolean(client.defaultBillingAddressId),
      doneText: 'Printed on quotes and invoices.',
      todoText: 'Printed on quotes and invoices.',
      action: billingCandidates && canEdit
        ? <Action variant="secondary" size="sm" onClick={() => openTab('addresses')}>Choose an address</Action>
        : canAddAddresses ? <Action variant="secondary" size="sm" onClick={() => openTab('addresses', 'billing')}>Add an address</Action> : null,
    })
    steps.push({
      key: 'shipping-address',
      title: 'Shipping address',
      done: Boolean(client.defaultShippingAddressId),
      doneText: 'Orders are delivered here unless you choose otherwise.',
      todoText: 'Where orders are delivered unless you choose otherwise.',
      action: billingAddress && canServe(billingAddress, 'shipping') && canEdit
        ? <Action variant="secondary" size="sm" disabled={shippingDefault.pending} onClick={shipToBillingAddress}>Use the billing address</Action>
        : canAddAddresses ? <Action variant="secondary" size="sm" onClick={() => openTab('addresses', 'shipping')}>Add an address</Action> : null,
    })
  }

  const relationship = relationships[management.data?.relationshipStatus]
  const note = managerNote(management.data?.assignmentState)
  const loadingText = <span className="muted">Loading…</span>

  return (
    <div className="client-overview">
      <ErrorNotice error={shippingDefault.error} />
      <Readiness steps={steps} />
      <div className="client-overview-grid">
        <Card icon={Building2} title="Account"
          action={canEdit && management.data && <Action variant="text-button" className="client-card-link" onClick={onEditRelationship}>Change relationship</Action>}>
          <ErrorNotice error={management.error} retry={management.reload} />
          <dl className="client-facts">
            <Fact label="Relationship">
              {management.loading ? loadingText : relationship ? (
                <span className="client-fact-inline"><Badge tone={relationship.tone}>{relationship.label}</Badge><span className="muted">{relationship.help}</span></span>
              ) : notSet}
            </Fact>
            <Fact label="Account manager">
              {management.loading ? loadingText : management.data?.accountManager?.label || <span className="muted">Not assigned</span>}
              {note && <span className="client-fact-warning">{note}</span>}
            </Fact>
            <Fact label="Payment terms">
              {client.paymentTerms ? (
                <>
                  <span>{client.paymentTerms.label}</span>
                  <span className="muted client-fact-help">{termsDueText(client.paymentTerms.days)}</span>
                </>
              ) : <span className="muted">Not set. Each quote and invoice gets its own terms.</span>}
            </Fact>
            <Fact label="Sales tax">
              {client.taxExempt ? (
                <span className="client-fact-inline"><Badge tone="info">Tax exempt</Badge><span className="muted">New quotes start with no tax.</span></span>
              ) : <span>Charged as usual</span>}
            </Fact>
            <Fact label="Industry">{client.industryId ? (industry.loading ? loadingText : industry.data?.label || notSet) : notSet}</Fact>
            <Fact label="Website">
              {client.website ? <a className="app-link" href={client.website} target="_blank" rel="noreferrer">{websiteLabel(client.website)}</a> : notSet}
            </Fact>
            {client.clientCode && <Fact label="Client code">{client.clientCode}</Fact>}
            {client.accountLabel && <Fact label="Account label">{client.accountLabel}</Fact>}
          </dl>
        </Card>

        {canSeeContacts && (
          <Card icon={UsersRound} title="Main contacts" action={<CardLink onClick={() => openTab('contacts')}>All contacts</CardLink>}>
            <ErrorNotice error={defaults.error || contacts.error} retry={() => { defaults.reload(); contacts.reload() }} />
            {defaults.loading || contacts.loading ? loadingText : (
              <dl className="client-facts">
                {primary && billing && primary._id === billing._id ? (
                  <Fact label="Primary and billing"><Person contact={primary} /></Fact>
                ) : (
                  <>
                    <Fact label="Primary">{primary ? <Person contact={primary} /> : <span className="muted">Not chosen yet</span>}</Fact>
                    <Fact label="Billing">{billing ? <Person contact={billing} /> : <span className="muted">Not chosen yet</span>}</Fact>
                  </>
                )}
              </dl>
            )}
          </Card>
        )}

        <Card icon={MapPin} title="Default addresses" action={<CardLink onClick={() => openTab('addresses')}>All addresses</CardLink>}>
          <ErrorNotice error={addresses.error} retry={addresses.reload} />
          {addresses.loading ? loadingText : (
            <dl className="client-facts">
              {billingAddress && shippingAddress && billingAddress.id === shippingAddress.id ? (
                <Fact label="Billing and shipping"><Postal address={billingAddress} countries={countryList} /></Fact>
              ) : (
                <>
                  <Fact label="Billing">{billingAddress ? <Postal address={billingAddress} countries={countryList} /> : <span className="muted">Not chosen yet</span>}</Fact>
                  <Fact label="Shipping">{shippingAddress ? <Postal address={shippingAddress} countries={countryList} /> : <span className="muted">Not chosen yet</span>}</Fact>
                </>
              )}
            </dl>
          )}
        </Card>

        <Card icon={NotebookPen} title="Notes" className="client-card--wide"
          action={canEdit && <Action variant="text-button" className="client-card-link" aria-label="Edit notes" onClick={onEdit}>Edit</Action>}>
          {client.notesHtml
            ? <RichText value={client.notesHtml} />
            : <p className="muted client-card-empty">No notes yet. Add preferences, brand colors, or anything the team should remember.</p>}
        </Card>
      </div>
      {canArchive && management.data && (
        <footer className="client-overview-footer">
          <Action variant="text-button" className="client-archive-button" onClick={onArchive}>Archive client</Action>
        </footer>
      )}
    </div>
  )
}
