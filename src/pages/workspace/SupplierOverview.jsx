import { ExternalLink } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { Badge } from '../../components/common/Badge'
import { RichText } from '../../components/common/RichText'
import { phoneHref, phoneLabel, readAllPages } from '../../components/clients/clientText'
import {
  Facts, OverviewFooter, OverviewSection, Person, Postal, Readiness, SectionLink, StepAction,
} from '../../components/clients/OverviewParts'
import { addressPurposeList } from '../../components/suppliers/supplierPurposes'
import { addressName, addressReadyFor, capabilityNames, missingText, orderReadiness, websiteLabel } from '../../components/suppliers/supplierText'
import { ErrorNotice } from '../../components/workspace/Elements'

const notSet = <span className="muted">Not set</span>
const notChosen = <span className="muted">Not chosen yet</span>
const loadingText = <span className="muted">Loading…</span>

export function SupplierOverview({ path, supplier, canEdit, canArchive, openTab, onEdit, onArchive, showHistory }) {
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
      const button = (label, onClick) => <StepAction onClick={onClick}>{label}</StepAction>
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

  // The supplier code is already under the supplier's name, so it is not repeated here.
  const facts = [
    ['Type', capabilityNames(supplier).length
      ? <span className="record-fact-inline">{capabilityNames(supplier).map(name => <Badge key={name} tone="info">{name}</Badge>)}</span>
      : notSet],
    ['Website', supplier.website
      ? <a className="app-link supplier-external-link" href={supplier.website} target="_blank" rel="noreferrer noopener">
        {websiteLabel(supplier.website)}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
      </a>
      : notSet],
    ['General email', supplier.email ? <a className="app-link" href={`mailto:${supplier.email}`}>{supplier.email}</a> : notSet],
    ['Phone', supplier.phone ? <a className="app-link" href={phoneHref(supplier.phone)}>{phoneLabel(supplier.phone)}</a> : notSet],
    ['Our account number', supplier.accountNumber || notSet],
  ]

  const addressFacts = shownPurposes.map(purpose => {
    const address = addressList.find(item => item._id === defaults?.[purpose.field])
    return [purpose.label, address ? (
      <>
        <Postal name={addressName(address)} address={address} countries={countryList} />
        {!addressReadyFor(address, purpose.key) && (
          <span className="record-fact-warning">Missing {missingText(address, purpose.key) || 'some details'}.</span>
        )}
      </>
    ) : notChosen]
  })

  return (
    <div className="panel record-overview">
      <Readiness
        title="Get ready to order"
        intro={`Purchase orders are emailed to the primary contact and carry the ordering address.${decorator ? ' Decorators also need a receiving address for blank goods.' : ''}`}
        steps={steps}
      />

      <OverviewSection title="Business details"
        action={canEdit && <SectionLink aria-label="Edit business details" onClick={onEdit}>Edit</SectionLink>}>
        <Facts items={facts} />
      </OverviewSection>

      <div className="record-overview-pair">
        <OverviewSection title="Primary contact" action={<SectionLink arrow onClick={() => openTab('contacts')}>All contacts</SectionLink>}>
          <ErrorNotice error={defaultsResource.error || contacts.error} retry={() => { defaultsResource.reload(); contacts.reload() }} />
          {defaultsResource.loading || contacts.loading ? loadingText : primary ? (
            <Facts items={[['Gets purchase orders', (
              <>
                <Person contact={primary} />
                {!primary.email && <span className="record-fact-warning">Add an email for {primary.name}. Purchase orders are sent by email.</span>}
              </>
            )]]} />
          ) : (
            <p className="muted record-empty">
              {contactList.length ? 'Not chosen yet. Purchase orders are emailed to the primary contact.' : 'No contacts yet. Add the person who takes your orders.'}
            </p>
          )}
        </OverviewSection>

        <OverviewSection title="Default addresses" action={<SectionLink arrow onClick={() => openTab('addresses')}>All addresses</SectionLink>}>
          <ErrorNotice error={defaultsResource.error || addresses.error} retry={() => { defaultsResource.reload(); addresses.reload() }} />
          {defaultsResource.loading || addresses.loading ? loadingText : <Facts items={addressFacts} />}
        </OverviewSection>
      </div>

      <OverviewSection title="Notes"
        action={canEdit && <SectionLink aria-label="Edit notes" onClick={onEdit}>Edit</SectionLink>}>
        {supplier.notesHtml
          ? <div className="record-notes"><RichText value={supplier.notesHtml} /></div>
          : <p className="muted record-empty">No notes yet. Add lead times, minimums, or anything the team should know.</p>}
      </OverviewSection>

      <OverviewFooter showHistory={showHistory} archiveLabel="Archive supplier" onArchive={canArchive ? onArchive : null} />
    </div>
  )
}
