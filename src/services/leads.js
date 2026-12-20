import { api, ApiError } from './api'
import { memberLabel } from '../utils/format'

export function canAddLead(workspace) {
  return workspace.can('inquiries.add')
}

export const leadStages = {
  new: { label: 'New', tone: 'info' },
  reviewing: { label: 'Reviewing', tone: 'warning' },
  qualified: { label: 'Qualified', tone: 'success' },
  converted: { label: 'Converted', tone: 'primary' },
  closed: { label: 'Closed', tone: 'default' },
}

// How the lead reached the workspace. This is fixed by the server, unlike the lead source.
export const leadSources = { manual: 'Added by the team', public: 'Public form' }

export function leadSourceLabel(source) {
  return leadSources[source] || 'Unknown'
}

// The lead source the team picked (Trade show, Referral…), or how the lead came in when none is set.
export function leadOriginLabel(lead) {
  const chosen = lead?.acquisitionSource
  if (chosen?.availability === 'available') return chosen.status === 'archived' ? `${chosen.label} (archived)` : chosen.label
  if (chosen) return 'Not available'
  return leadSourceLabel(lead?.source)
}

// The chosen lead source alone, for the lead page and the editor.
export function leadChosenSourceLabel(lead) {
  const chosen = lead?.acquisitionSource
  if (!chosen) return 'Not set'
  if (chosen.availability !== 'available') return 'Not available'
  return chosen.status === 'archived' ? `${chosen.label} (archived)` : chosen.label
}

export function leadSourceId(lead) {
  return lead?.acquisitionSource?.id || lead?.acquisitionSourceId || ''
}

export const leadFields = {
  companyName: 'Company name', contactName: 'Contact name', email: 'Email address',
  phone: 'Phone', requestedInHandsDate: 'Requested in-hands date', requirement: 'Requirement',
}

// Labels for every field the lead history, conflict review and error summary can name.
const otherFieldLabels = {
  ownerId: 'Lead owner', clientId: 'Client', contactId: 'Client contact',
  name: 'Project name', reason: 'Reason', transition: 'Stage change',
  notesHtml: 'Team notes', acquisitionSourceId: 'Lead source',
}

export function leadFieldLabel(field) {
  return leadFields[field] || otherFieldLabels[field] || field
}

// The details as they stand now: corrections over what was first sent. A correction of
// null means the value was removed, so it must not fall back to the original.
export function acceptedLead(lead) {
  const effective = lead?.effective
  return Object.fromEntries(Object.keys(leadFields).map(key => {
    if (effective && Object.hasOwn(effective, key)) return [key, effective[key] ?? '']
    const corrections = lead?.corrections || {}
    return [key, (Object.hasOwn(corrections, key) ? corrections[key] : lead?.submitted?.[key]) ?? '']
  }))
}

export function leadTransitions(stage) {
  return [
    ...(stage === 'new' ? [{ value: 'review', label: 'Start reviewing' }] : []),
    ...(stage === 'reviewing' ? [{ value: 'qualify', label: 'Mark qualified' }] : []),
    ...(stage === 'qualified' ? [{ value: 'return', label: 'Return to reviewing' }] : []),
    ...(['new', 'reviewing', 'qualified'].includes(stage) ? [{ value: 'close', label: 'Close lead' }] : []),
  ]
}

// Quick actions on the lead page. "client" picks the first client of a qualified lead and
// "reopen" brings a closed lead back; the others are stage changes from the current stage.
export function leadActionAllowed(action, lead) {
  if (action === 'client') return lead?.stage === 'qualified' && !lead.clientId
  if (action === 'reopen') return lead?.stage === 'closed'
  return leadTransitions(lead?.stage).some(item => item.value === action)
}

// Common reasons, so closing or reopening is quick and the reasons read the same across the team.
export const leadCloseReasons = ['Spam', 'Duplicate lead', 'Not a good fit', 'No reply from the customer', 'Chose another supplier']
export const leadReopenReasons = ['Customer came back', 'Closed by mistake', 'New request from the customer']

// The server sends the owner's readable name with the lead. It never shows an id.
export function leadOwnerLabel(lead) {
  if (!lead?.ownerId) return 'Not assigned'
  return memberLabel(lead.owner, 'Team member')
}

// Where the lead is on its way to a project, for the progress steps on the lead page.
export const leadSteps = [
  { key: 'new', label: 'New' },
  { key: 'reviewing', label: 'Reviewing' },
  { key: 'qualified', label: 'Qualified' },
  { key: 'converted', label: 'Project' },
]

export function leadStepState(stepKey, stage) {
  const order = leadSteps.map(step => step.key)
  const current = order.indexOf(stage)
  const index = order.indexOf(stepKey)
  if (current < 0) return 'upcoming'
  if (index < current || (stage === 'converted' && index === current)) return 'done'
  return index === current ? 'current' : 'upcoming'
}

// This endpoint returns an array, unlike the other workspace list envelopes.
export async function readLeadActivity(path, options) {
  const response = await api.get(path, options)
  if (!Array.isArray(response?.data)) {
    throw new ApiError('The server returned an unexpected activity response.', { status: 502 })
  }
  return { items: response.data }
}
