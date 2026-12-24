import { useResource } from '../../hooks/useResource'
import { acceptedLead, leadChosenSourceLabel, leadFieldLabel, leadFields, leadOwnerLabel, leadSourceId, leadStages } from '../../services/leads'
import { calendarDateLabel } from '../../utils/format'
import { formatNumber } from '../../utils/phone'
import { hasRichTextContent } from '../../utils/richText'
import { RichText } from '../common/RichText'
import { Action, ErrorNotice, Loading } from '../workspace/Elements'

// Saved choices are ids. The table shows their names when known, and never the id.
const choiceFields = ['ownerId', 'clientId', 'contactId', 'acquisitionSourceId']
// Formatted text is shown as formatted text.
const richFields = ['requirement', 'notesHtml']
// Draft-only settings that are not stored on the lead itself.
const draftOnly = ['transition', 'reason', 'name']

// Empty editors still hold markup like <p></p>; treat them as empty.
function comparable(field, value) {
  if (field === 'notesHtml') return hasRichTextContent(value || '') ? value : ''
  return value ?? ''
}

function currentValue(lead, field) {
  if (field === 'phone') return formatNumber(acceptedLead(lead).phone)
  if (Object.hasOwn(leadFields, field)) return acceptedLead(lead)[field]
  if (field === 'acquisitionSourceId') return leadSourceId(lead)
  return lead[field] ?? ''
}

/**
 * Shown after a save fails because someone else changed the lead. `labels` names the choices
 * the form knows about ({ ownerId: { [id]: name } }); the latest lead names its own.
 */
export function LeadConflictReview({ error, path, draft, labels = {}, onReview }) {
  // A 409 that lists missing project details is not a conflict; the conversion dialog shows it.
  const active = error?.status === 409 && error.code !== 'INQUIRY_CONVERSION_INCOMPLETE'
  const current = useResource(active ? path : null)
  if (!active) return null
  const latest = current.data
  const rows = latest ? Object.entries(draft)
    .filter(([field]) => !draftOnly.includes(field))
    .filter(([field, value]) => String(comparable(field, currentValue(latest, field))) !== String(comparable(field, value))) : []
  const names = latest ? {
    ...labels,
    ownerId: { ...labels.ownerId, ...(latest.ownerId && { [latest.ownerId]: leadOwnerLabel(latest) }) },
    acquisitionSourceId: { ...labels.acquisitionSourceId, ...(leadSourceId(latest) && { [leadSourceId(latest)]: leadChosenSourceLabel(latest) }) },
  } : labels
  function show(field, value, other, fallback) {
    if (richFields.includes(field)) return comparable(field, value) ? <RichText value={value} /> : 'Not set'
    if (!value) return 'Not set'
    if (field === 'requestedInHandsDate') return calendarDateLabel(value)
    if (choiceFields.includes(field)) return names[field]?.[value] || (other && other !== value ? fallback : 'Set')
    return value
  }
  return (
    <section className="notice lead-conflict" aria-label="Review lead conflict">
      <h3>Someone else changed this lead</h3>
      <p>Your edits are kept. Check the latest values below, then save again.</p>
      <ErrorNotice error={current.error} retry={current.reload} />
      {current.loading ? <Loading variant="inline" label="Loading the latest lead…" /> : latest && <>
        <p>Stage now: <strong>{leadStages[latest.stage]?.label || 'Unknown'}</strong></p>
        {rows.length ? <div className="table-scroll"><table className="data-table">
          <thead><tr><th scope="col">Field</th><th scope="col">Your edit</th><th scope="col">Latest</th></tr></thead>
          <tbody>{rows.map(([field, value]) => {
            const saved = currentValue(latest, field)
            return <tr key={field}>
              <th scope="row">{leadFieldLabel(field)}</th>
              <td>{show(field, value, saved, 'Your choice')}</td>
              <td>{show(field, saved, value, 'A different choice')}</td>
            </tr>
          })}</tbody>
        </table></div> : <p>None of the fields you can edit look different. The stage or another setting changed.</p>}
        <Action variant="secondary" onClick={() => onReview(latest)}>Use latest revision and keep my edits</Action>
      </>}
    </section>
  )
}
