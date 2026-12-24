import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { Badge } from '../../components/common/Badge'
import { RichText } from '../../components/common/RichText'
import { useNoteImages } from '../../hooks/useNoteImages'
import { canServe, managerNote, readAllPages, relationships, termsDueText } from '../../components/clients/clientText'
import {
  Facts, OverviewFooter, OverviewSection, Person, Postal, Readiness, SectionLink, StepAction,
} from '../../components/clients/OverviewParts'
import { ErrorNotice } from '../../components/workspace/Elements'

function websiteLabel(url) {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

const notSet = <span className="muted">Not set</span>
const notChosen = <span className="muted">Not chosen yet</span>
const loadingText = <span className="muted">Loading…</span>

export function ClientOverview({ path, client, management, canEdit, canArchive, openTab, onEdit, onEditRelationship, onArchive, reloadClient, showHistory }) {
  // Pictures in the notes are private client files, fetched only to show them here.
  const pictures = useNoteImages(client.notesHtml?.includes('data-client-file-id') ? `${path}/files` : null)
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
          ? <StepAction onClick={() => openTab('contacts')}>Add their email</StepAction>
          : withEmail && canSetContactRoles
            ? <StepAction onClick={() => openTab('contacts')}>Choose a contact</StepAction>
            : canAddContacts ? <StepAction onClick={() => openTab('contacts', 'billing')}>Add a contact</StepAction> : null,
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
        ? <StepAction onClick={() => openTab('addresses')}>Choose an address</StepAction>
        : canAddAddresses ? <StepAction onClick={() => openTab('addresses', 'billing')}>Add an address</StepAction> : null,
    })
    steps.push({
      key: 'shipping-address',
      title: 'Shipping address',
      done: Boolean(client.defaultShippingAddressId),
      doneText: 'Orders are delivered here unless you choose otherwise.',
      todoText: 'Where orders are delivered unless you choose otherwise.',
      action: billingAddress && canServe(billingAddress, 'shipping') && canEdit
        ? <StepAction disabled={shippingDefault.pending} onClick={shipToBillingAddress}>Use the billing address</StepAction>
        : canAddAddresses ? <StepAction onClick={() => openTab('addresses', 'shipping')}>Add an address</StepAction> : null,
    })
  }

  const relationship = relationships[management.data?.relationshipStatus]
  const note = managerNote(management.data?.assignmentState)

  // The code and label are already under the client's name, so they are not repeated here.
  const accountFacts = [
    ['Relationship', management.loading ? loadingText : relationship ? (
      <span className="record-fact-inline"><Badge tone={relationship.tone}>{relationship.label}</Badge><span className="muted">{relationship.help}</span></span>
    ) : notSet],
    ['Account manager', management.loading ? loadingText : (
      <>
        {management.data?.accountManager?.label || <span className="muted">Not assigned</span>}
        {note && <span className="record-fact-warning">{note}</span>}
      </>
    )],
    ['Payment terms', client.paymentTerms ? (
      <>
        {client.paymentTerms.label}{' '}
        <span className="record-fact-help">{termsDueText(client.paymentTerms.days)}</span>
      </>
    ) : (
      <>
        <span className="muted">Not set.</span>{' '}
        <span className="record-fact-help">Each quote and invoice gets its own terms.</span>
      </>
    )],
    ['Sales tax', client.taxExempt ? (
      <>
        <span className="record-fact-inline"><Badge tone="info">Tax exempt</Badge></span>{' '}
        <span className="record-fact-help">New quotes start with no tax.</span>
      </>
    ) : 'Charged as usual'],
    ['Industry', client.industryId ? (industry.loading ? loadingText : industry.data?.label || notSet) : notSet],
    ['Website', client.website ? <a className="app-link" href={client.website} target="_blank" rel="noreferrer">{websiteLabel(client.website)}</a> : notSet],
  ]

  const contactFacts = primary && billing && primary._id === billing._id
    ? [['Primary and billing', <Person contact={primary} />]]
    : [['Primary', primary ? <Person contact={primary} /> : notChosen], ['Billing', billing ? <Person contact={billing} /> : notChosen]]

  const postal = address => <Postal name={address.companyName} address={address} countries={countryList} />
  const addressFacts = billingAddress && shippingAddress && billingAddress.id === shippingAddress.id
    ? [['Billing and shipping', postal(billingAddress)]]
    : [['Billing', billingAddress ? postal(billingAddress) : notChosen], ['Shipping', shippingAddress ? postal(shippingAddress) : notChosen]]

  return (
    <div className="panel record-overview">
      <ErrorNotice error={shippingDefault.error} />
      <Readiness
        title="Get ready to quote"
        intro="Quotes need a billing contact and a billing address. Orders also need a shipping address."
        steps={steps}
      />

      <OverviewSection title="Account"
        action={canEdit && management.data && <SectionLink onClick={onEditRelationship}>Change relationship</SectionLink>}>
        <ErrorNotice error={management.error} retry={management.reload} />
        <Facts items={accountFacts} />
      </OverviewSection>

      <div className="record-overview-pair">
        {canSeeContacts && (
          <OverviewSection title="Main contacts" action={<SectionLink arrow onClick={() => openTab('contacts')}>All contacts</SectionLink>}>
            <ErrorNotice error={defaults.error || contacts.error} retry={() => { defaults.reload(); contacts.reload() }} />
            {defaults.loading || contacts.loading ? loadingText : <Facts items={contactFacts} />}
          </OverviewSection>
        )}
        <OverviewSection title="Default addresses" action={<SectionLink arrow onClick={() => openTab('addresses')}>All addresses</SectionLink>}>
          <ErrorNotice error={addresses.error} retry={addresses.reload} />
          {addresses.loading ? loadingText : <Facts items={addressFacts} />}
        </OverviewSection>
      </div>

      <OverviewSection title="Notes"
        action={canEdit && <SectionLink aria-label="Edit notes" onClick={onEdit}>Edit</SectionLink>}>
        {client.notesHtml
          ? <div className="record-notes"><RichText value={client.notesHtml} pictures={pictures} /></div>
          : <p className="muted record-empty">No notes yet. Add preferences, brand colors, or anything the team should remember.</p>}
      </OverviewSection>

      <OverviewFooter
        showHistory={showHistory}
        archiveLabel="Archive client"
        onArchive={canArchive && management.data ? onArchive : null}
      />
    </div>
  )
}
