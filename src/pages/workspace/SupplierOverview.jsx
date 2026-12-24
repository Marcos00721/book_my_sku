import { ExternalLink } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { Badge } from '../../components/common/Badge'
import { RichText } from '../../components/common/RichText'
import { TextLink } from '../../components/common/TextLink'
import { phoneHref, phoneLabel } from '../../components/clients/clientText'
import {
  Facts, OverviewFooter, OverviewSection, Person, Postal, Readiness, SectionLink, StepAction,
} from '../../components/clients/OverviewParts'
import { SupplierTagList } from '../../components/suppliers/SupplierTags'
import { addressPurposeList } from '../../components/suppliers/supplierPurposes'
import { addressName, buyingPreferences, capabilityNames, missingText, summaryReadiness, websiteLabel } from '../../components/suppliers/supplierText'
import { ErrorNotice } from '../../components/workspace/Elements'

const notSet = <span className="muted">Not set</span>
const notChosen = <span className="muted">Not chosen yet</span>
const loadingText = <span className="muted">Loading…</span>

function External({ href, children }) {
  return (
    <a className="app-link supplier-external-link" href={href} target="_blank" rel="noreferrer noopener">
      {children}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

// A chosen default the server could not use: archived, deleted, or missing details.
function slotWarning(slot, purposeKey) {
  if (!slot || slot.state === 'unset') return ''
  if (slot.state === 'unavailable') return 'The chosen address is no longer available. Choose another.'
  switch (slot.reasonCode) {
    case 'SUPPLIER_ADDRESS_ARCHIVED': return 'This address is archived. Choose an active one.'
    case 'SUPPLIER_ADDRESS_PURPOSE_MISMATCH': return 'This address isn’t marked for this use any more.'
    case 'SUPPLIER_ADDRESS_INCOMPLETE': return `Missing ${missingText(slot.record, purposeKey) || 'some details'}.`
    default: return ''
  }
}

/**
 * The supplier at a glance. The defaults summary (one request) says which contact and addresses
 * are chosen and whether purchase orders can go out; no contact or address pages are loaded.
 */
export function SupplierOverview({ path, supplier, canEdit, canArchive, openTab, onEdit, onArchive, showHistory }) {
  const workspace = useWorkspace()
  const archived = supplier.status === 'archived'
  // Fresh on every visit, so a change on the Contacts or Addresses tab shows here straight away.
  const summaryResource = useResource(`${path}/defaults`)
  const summary = summaryResource.data?.selected ? summaryResource.data : supplier.defaultsSummary || null
  // Only whether any exist, to offer "Add" or "Choose".
  const anyContact = useResource(archived ? null : queryPath(`${path}/contacts`, { status: 'active', limit: 1 }))
  const anyAddress = useResource(archived ? null : queryPath(`${path}/addresses`, { status: 'active', limit: 1 }))
  const countries = useResource('/reference/countries')
  const countryList = countries.data?.countries || []

  const decorator = (supplier.capabilities || []).includes('decorator')
  const canAdd = !archived && workspace.canWrite('suppliers.add')
  const canChoose = !archived && workspace.canWrite('suppliers.edit')
  const contactSlot = summary?.selected?.primaryContact
  const primary = contactSlot?.state === 'selected' ? contactSlot.record : null

  // Ordering always shows; receiving for decorators; ship-from and returns once chosen.
  const shownPurposes = addressPurposeList.filter(purpose =>
    purpose.key === 'ordering' || (purpose.key === 'receiving' && decorator) || (summary?.selected?.[purpose.key]?.state && summary.selected[purpose.key].state !== 'unset'))

  const steps = !archived && summary && anyContact.data && anyAddress.data
    ? summaryReadiness({
      supplier, summary,
      hasContacts: (anyContact.data.items || []).length > 0,
      hasAddresses: (anyAddress.data.items || []).length > 0,
    }).map(step => {
      const button = (label, onClick) => <StepAction onClick={onClick}>{label}</StepAction>
      let action = null
      if (step.fix === 'add-contact' && canAdd) action = button('Add a contact', () => openTab('contacts', 'contact'))
      else if (step.fix === 'choose-contact' && canChoose) action = button('Choose a contact', () => openTab('contacts'))
      else if (step.fix === 'fix-contact' && canChoose) action = button('Fix their email', () => openTab('contacts'))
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
    ['Tags', <SupplierTagList key="tags" supplier={supplier} empty={notSet} />],
    ['Website', supplier.website ? <External href={supplier.website}>{websiteLabel(supplier.website)}</External> : notSet],
    ['General email', supplier.email ? <a className="app-link" href={`mailto:${supplier.email}`}>{supplier.email}</a> : notSet],
    ['Phone', supplier.phone ? <a className="app-link" href={phoneHref(supplier.phone)}>{phoneLabel(supplier.phone)}</a> : notSet],
    ['Our account number', supplier.accountNumber || notSet],
  ]
  // The portal is only a link; signing in stays the person's own step. No password is kept.
  if (supplier.portalUrl || supplier.portalUsername) {
    facts.push(['Ordering portal', (
      <span key="portal" className="supplier-portal">
        {supplier.portalUrl ? <External href={supplier.portalUrl}>{websiteLabel(supplier.portalUrl)}</External> : <span className="muted">No link</span>}
        {supplier.portalUsername && <small>Username: <span className="supplier-portal-username">{supplier.portalUsername}</span></small>}
      </span>
    )])
  }

  const addressFacts = shownPurposes.map(purpose => {
    const slot = summary?.selected?.[purpose.key]
    const address = slot?.state === 'selected' ? slot.record : null
    const warning = slotWarning(slot, purpose.key)
    return [purpose.label, address ? (
      <>
        <Postal name={addressName(address)} address={address} countries={countryList} />
        {warning && <span className="record-fact-warning">{warning}</span>}
      </>
    ) : warning ? <span className="record-fact-warning">{warning}</span> : notChosen]
  })

  const preferences = buyingPreferences(supplier)
  const purchaseOrders = supplier.sections?.purchaseOrders
  const sage = supplier.sageBindings
  const sageLinks = sage?.availability === 'unavailable' ? [] : sage?.items || []
  const summaryLoading = summaryResource.loading && !summary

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
          <ErrorNotice error={summaryResource.error} retry={summaryResource.reload} />
          {summaryLoading ? loadingText : primary ? (
            <Facts items={[['Gets purchase orders', (
              <>
                <Person contact={primary} />
                {!primary.email && <span className="record-fact-warning">Add an email for {primary.name}. Purchase orders are sent by email.</span>}
                {primary.status === 'archived' && <span className="record-fact-warning">{primary.name} is archived. Choose an active contact.</span>}
              </>
            )]]} />
          ) : contactSlot?.state === 'unavailable' ? (
            <p className="record-fact-warning">The chosen contact is no longer available. Choose another.</p>
          ) : (
            <p className="muted record-empty">
              {anyContact.data?.items?.length ? 'Not chosen yet. Purchase orders are emailed to the primary contact.' : 'No contacts yet. Add the person who takes your orders.'}
            </p>
          )}
        </OverviewSection>

        <OverviewSection title="Default addresses" action={<SectionLink arrow onClick={() => openTab('addresses')}>All addresses</SectionLink>}>
          {summaryLoading ? loadingText : <Facts items={addressFacts} />}
        </OverviewSection>
      </div>

      <OverviewSection title="Buying preferences"
        action={canEdit && <SectionLink aria-label="Edit buying preferences" onClick={onEdit}>Edit</SectionLink>}>
        {preferences.length
          ? <Facts items={preferences} />
          : <p className="muted record-empty">No payment terms or order conditions yet. They are filled in on new purchase orders.</p>}
      </OverviewSection>

      {(purchaseOrders?.availability === 'permission_scoped' || sageLinks.length > 0) && (
        <div className="record-overview-pair">
          {purchaseOrders?.availability === 'permission_scoped' && (
            <OverviewSection title="Purchase orders">
              <p className="record-empty">
                <TextLink to={`/app/reports/purchase-orders?supplier=${encodeURIComponent(supplier._id)}`}>See purchase orders to {supplier.name}</TextLink>
              </p>
            </OverviewSection>
          )}
          {sageLinks.length > 0 && (
            <OverviewSection title="SAGE">
              <p className="record-empty">
                Products imported from SAGE supplier {sageLinks.map(item => `#${item.providerSupplierId}`).join(', ')} are set to this supplier.
              </p>
            </OverviewSection>
          )}
        </div>
      )}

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
