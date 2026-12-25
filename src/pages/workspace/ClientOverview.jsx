import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { mutate, queryPath } from '../../services/workspace'
import { Badge } from '../../components/common/Badge'
import { RichText } from '../../components/common/RichText'
import { useNoteImages } from '../../hooks/useNoteImages'
import { AddressEditor } from '../../components/clients/AddressEditor'
import { ContactEditor } from '../../components/clients/ContactEditor'
import {
  addressComplete, canServe, managerNote, readAllPages, relationships, suggestedUsage, termsDueText,
} from '../../components/clients/clientText'
import {
  FactAction, Facts, OverviewFooter, OverviewSection, Person, Postal, Readiness, SectionLink, StepAction,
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

const addressName = address => address.label || 'this address'

/**
 * The client at a glance, one card per part. The steps still missing for a quote, and the main
 * contacts and addresses, are fixed right here: one click, or the contact/address form on top of this page.
 * `notify(message, warning)` shows the result at the top of the page.
 */
export function ClientOverview({ path, client, management, canEdit, canArchive, openTab, onEdit, onEditRelationship, onArchive, reloadClient, showHistory, notify }) {
  // Pictures in the notes are private client files, fetched only to show them here.
  const pictures = useNoteImages(client.notesHtml?.includes('data-client-file-id') ? `${path}/files` : null)
  const workspace = useWorkspace()
  const canSeeContacts = workspace.can('contacts.view')
  const defaults = useResource(canSeeContacts ? `${path}/contacts/defaults` : null)
  const contacts = useResource(canSeeContacts ? queryPath(`${path}/contacts`, { state: 'active', limit: 50 }) : null, { load: readAllPages })
  const addresses = useResource(queryPath(`${path}/addresses`, { state: 'active', limit: 50 }), { load: readAllPages })
  const countries = useResource('/reference/countries')
  const industry = useResource(client.industryId ? `${path}/industry` : null)
  const archived = client.status === 'archived'
  // The contact or address form open on top of the overview.
  const [editor, setEditor] = useState(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const [settling, setSettling] = useState(null)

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
  const canEditContacts = !archived && workspace.canWrite('contacts.edit')
  const canSetContactRoles = !archived && (workspace.canWrite('contacts.edit') || workspace.canWrite('contacts.delete') || workspace.canWrite('clients.edit'))
  const canAddAddresses = !archived && workspace.canWrite('clients.add')

  // Every change needs the newest version numbers, so the buttons wait until the client is read again.
  const waiting = busy || Boolean(settling && (settling.client === client || (settling.defaults && settling.defaults === defaults.data)))

  function refresh() {
    setSettling({ client, defaults: defaults.data })
    defaults.reload()
    contacts.reload()
    addresses.reload()
    reloadClient()
  }

  // A one-click change: save, say what happened at the top of the page, then read everything again.
  async function act(work, message) {
    if (waiting) return
    setBusy(true)
    setProblem(null)
    try {
      await work()
      notify(message)
    } catch (error) {
      setProblem(error)
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const pointer = address => ({ addressId: address.id, expectedRevision: address.revision })

  const makeBillingContact = contact => act(
    () => mutate('patch', `${path}/contacts/defaults`, {
      expectedClientVersion: defaults.data.clientVersion,
      billing: { contactId: contact._id, expectedVersion: contact.__v },
    }),
    `${contact.name} now gets quotes and invoices.`,
  )

  const chooseAddress = (address, purposes) => act(
    () => mutate('put', `${path}/address-defaults`, {
      expectedVersion: client.__v,
      ...Object.fromEntries(purposes.map(purpose => [purpose, pointer(address)])),
    }),
    `${address.label || 'The address'} is now the default ${purposes.join(' and ')} address.`,
  )

  // The billing address becomes the shipping address too. A billing-only address is first
  // changed to "Billing & shipping", so nobody types the same address a second time.
  const shipToBillingAddress = () => act(async () => {
    let address = billingAddress
    let version = client.__v
    if (!canServe(address, 'shipping')) {
      const widened = await mutate('patch', `${path}/addresses/${address.id}`, { expectedRevision: address.revision, usage: 'both' })
      // An address edit answers with { address, clientDefaults }.
      if (widened.clientDefaults) {
        address = widened.address
        version = widened.clientDefaults.clientVersion ?? version
      } else address = widened
    }
    await mutate('put', `${path}/address-defaults`, { expectedVersion: version, shipping: pointer(address) })
  }, 'Orders now go to the billing address.')

  const rolesOf = contact => (canSetContactRoles && defaults.data
    ? { primary: contact._id === defaults.data.primaryContactId, billing: contact._id === defaults.data.billingContactId }
    : undefined)
  const editContact = contact => setEditor({ kind: 'contact', contact, roles: rolesOf(contact) })
  const addContact = ({ billing: asBilling = false } = {}) => setEditor({
    kind: 'contact',
    contact: {},
    roles: canSetContactRoles ? { primary: !defaults.data?.primaryContactId, billing: asBilling } : undefined,
  })
  const editAddress = address => setEditor({ kind: 'address', address })
  const addAddress = wanted => setEditor({ kind: 'address', address: { usage: suggestedUsage(client, wanted) } })

  function saved(message, warning) {
    setEditor(null)
    notify(message, warning)
    refresh()
  }

  // One address fits: use it in one click, or finish it first. Several: pick on the Addresses tab. None: add one here.
  function addressAction(purpose) {
    const options = addressList.filter(address => canServe(address, purpose))
    if (canEdit && options.length === 1) {
      const [address] = options
      if (!addressComplete(address)) {
        return <StepAction disabled={waiting} onClick={() => editAddress(address)}>Complete {addressName(address)}</StepAction>
      }
      // An address for both, on a client with no shipping address yet, settles both steps at once.
      const both = purpose === 'billing' && !client.defaultShippingAddressId && canServe(address, 'shipping')
      return (
        <StepAction disabled={waiting} onClick={() => chooseAddress(address, both ? ['billing', 'shipping'] : [purpose])}>
          {both ? `Use ${addressName(address)} for billing and shipping` : `Use ${addressName(address)}`}
        </StepAction>
      )
    }
    if (canEdit && options.length > 1) return <StepAction onClick={() => openTab('addresses')}>Choose an address</StepAction>
    return canAddAddresses ? <StepAction disabled={waiting} onClick={() => addAddress(purpose)}>Add an address</StepAction> : null
  }

  const steps = []
  const contactsReady = !canSeeContacts || (defaults.data && contacts.data)
  if (!archived && contactsReady && addresses.data) {
    if (canSeeContacts) {
      const withEmail = contactList.filter(contact => contact.email)
      steps.push({
        key: 'billing-contact',
        title: 'Billing contact',
        done: Boolean(billing?.email),
        doneText: `${billing?.name} gets quotes and invoices.`,
        todoText: billing ? `${billing.name} has no email. Quotes and invoices are sent by email.` : 'The person who gets quotes and invoices by email.',
        action: billing && !billing.email && canEditContacts
          ? <StepAction disabled={waiting} onClick={() => editContact(billing)}>Add their email</StepAction>
          : !billing && withEmail.length === 1 && canSetContactRoles
            ? <StepAction disabled={waiting} onClick={() => makeBillingContact(withEmail[0])}>Make {withEmail[0].name} the billing contact</StepAction>
            : withEmail.length > 0 && canSetContactRoles
              ? <StepAction onClick={() => openTab('contacts')}>Choose a contact</StepAction>
              : canAddContacts ? <StepAction disabled={waiting} onClick={() => addContact({ billing: true })}>Add a contact</StepAction> : null,
      })
    }
    steps.push({
      key: 'billing-address',
      title: 'Billing address',
      done: Boolean(client.defaultBillingAddressId),
      doneText: 'Printed on quotes and invoices.',
      todoText: 'Printed on quotes and invoices.',
      action: addressAction('billing'),
    })
    steps.push({
      key: 'shipping-address',
      title: 'Shipping address',
      done: Boolean(client.defaultShippingAddressId),
      doneText: 'Orders are delivered here unless you choose otherwise.',
      todoText: 'Where orders are delivered unless you choose otherwise.',
      action: billingAddress && addressComplete(billingAddress) && canEdit
        ? (
          <StepAction disabled={waiting} onClick={shipToBillingAddress}>
            {canServe(billingAddress, 'shipping') ? 'Use the billing address' : 'Use the billing address for shipping too'}
          </StepAction>
        )
        : addressAction('shipping'),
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

  // Each contact and address shown here can be changed on the spot.
  const person = (label, contact) => (contact
    ? [label, <Person contact={contact} />, canEditContacts && <FactAction label={`Edit ${contact.name}`} disabled={waiting} onClick={() => editContact(contact)} />]
    : [label, notChosen])
  const contactFacts = primary && billing && primary._id === billing._id
    ? [person('Primary and billing', primary)]
    : [person('Primary', primary), person('Billing', billing)]

  const place = (label, address) => (address
    ? [label, <Postal name={address.companyName} address={address} countries={countryList} />,
      canEdit && <FactAction label={`Edit ${addressName(address)}`} disabled={waiting} onClick={() => editAddress(address)} />]
    : [label, notChosen])
  const addressFacts = billingAddress && shippingAddress && billingAddress.id === shippingAddress.id
    ? [place('Billing and shipping', billingAddress)]
    : [place('Billing', billingAddress), place('Shipping', shippingAddress)]

  return (
    <div className="client-overview">
      <ErrorNotice error={problem} />
      <Readiness
        list
        title="Get ready to quote"
        intro="Quotes need a billing contact and a billing address. Orders also need a shipping address."
        steps={steps}
      />

      <div className="client-overview-columns">
        <OverviewSection title="Account" className="panel"
          action={canEdit && management.data && <SectionLink onClick={onEditRelationship}>Change relationship</SectionLink>}>
          <ErrorNotice error={management.error} retry={management.reload} />
          <Facts rows items={accountFacts} />
        </OverviewSection>

        <div className="client-overview-side">
          {canSeeContacts && (
            <OverviewSection title="Main contacts" className="panel" action={(
              <span className="record-section-actions">
                {canAddContacts && defaults.data && (
                  <SectionLink disabled={waiting} onClick={() => addContact()}><Plus size={14} aria-hidden="true" />Add contact</SectionLink>
                )}
                <SectionLink arrow onClick={() => openTab('contacts')}>All contacts</SectionLink>
              </span>
            )}>
              <ErrorNotice error={defaults.error || contacts.error} retry={() => { defaults.reload(); contacts.reload() }} />
              {defaults.loading || contacts.loading ? loadingText : <Facts rows items={contactFacts} />}
            </OverviewSection>
          )}
          <OverviewSection title="Default addresses" className="panel" action={(
            <span className="record-section-actions">
              {canAddAddresses && addresses.data && (
                <SectionLink disabled={waiting} onClick={() => addAddress()}><Plus size={14} aria-hidden="true" />Add address</SectionLink>
              )}
              <SectionLink arrow onClick={() => openTab('addresses')}>All addresses</SectionLink>
            </span>
          )}>
            <ErrorNotice error={addresses.error} retry={addresses.reload} />
            {addresses.loading ? loadingText : <Facts rows items={addressFacts} />}
          </OverviewSection>
        </div>
      </div>

      <OverviewSection title="Notes" className="panel"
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

      {editor?.kind === 'contact' && (
        <ContactEditor
          key={editor.contact._id || 'new'}
          path={`${path}/contacts`}
          contact={editor.contact}
          roles={editor.roles}
          close={() => setEditor(null)}
          saved={(contact, { warning } = {}) => saved(editor.contact._id ? 'Contact saved.' : `${contact?.name || 'Contact'} added.`, warning)}
        />
      )}
      {editor?.kind === 'address' && (
        <AddressEditor
          key={editor.address.id || 'new'}
          path={path}
          address={editor.address}
          client={client}
          close={() => setEditor(null)}
          saved={({ warning } = {}) => saved(editor.address.id ? 'Address saved.' : 'Address added.', warning)}
        />
      )}
    </div>
  )
}
