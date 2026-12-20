import { useResource } from '../../hooks/useResource'
import { acceptedLead, leadFieldLabel, leadFields, leadSourceId, leadStages } from '../../services/leads'
import { formatNumber } from '../../utils/phone'
import { hasRichTextContent } from '../../utils/richText'
import { RichText } from '../common/RichText'
import { Action, ErrorNotice, Loading } from '../workspace/Elements'

// Saved choices are ids; the table says whether one is set rather than showing the id.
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

function choiceText(value, other) {
  if (!value) return 'Not set'
  return other && other !== value ? 'A different choice' : 'Set'
}

export function LeadConflictReview({ error, path, draft, onReview }) {
  const active = error?.status === 409
  const current = useResource(active ? path : null)
  if (!active) return null
  const rows = current.data ? Object.entries(draft)
    .filter(([field]) => !draftOnly.includes(field))
    .filter(([field, value]) => String(comparable(field, currentValue(current.data, field))) !== String(comparable(field, value))) : []
  return (
    <section className="notice lead-conflict" aria-label="Review lead conflict">
      <h3>Someone else changed this lead</h3>
      <p>Your edits are kept. Check the latest values below, then save again.</p>
      <ErrorNotice error={current.error} retry={current.reload} />
      {current.loading ? <Loading variant="inline" label="Loading the latest lead…" /> : current.data && <>
        <p>Stage now: <strong>{leadStages[current.data.stage]?.label || 'Unknown'}</strong></p>
        {rows.length ? <div className="table-scroll"><table className="data-table">
          <thead><tr><th scope="col">Field</th><th scope="col">Saved now</th><th scope="col">Yours</th></tr></thead>
          <tbody>{rows.map(([field, value]) => {
            const saved = currentValue(current.data, field)
            return <tr key={field}>
              <th scope="row">{leadFieldLabel(field)}</th>
              <td>{richFields.includes(field) ? (comparable(field, saved) ? <RichText value={saved} /> : 'Not set')
                : choiceFields.includes(field) ? choiceText(saved, value) : saved || 'Not set'}</td>
              <td>{richFields.includes(field) ? (comparable(field, value) ? <RichText value={value} /> : 'Not set')
                : choiceFields.includes(field) ? (value ? 'Your choice' : 'Not set') : value || 'Not set'}</td>
            </tr>
          })}</tbody>
        </table></div> : <p>None of the fields you can edit look different. The stage or another setting changed.</p>}
        <Action variant="secondary" onClick={() => onReview(current.data)}>Use latest revision and keep my edits</Action>
      </>}
    </section>
  )
}
