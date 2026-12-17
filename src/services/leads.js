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

export const leadSources = { manual: 'Staff entry', public: 'Public form' }

export function leadSourceLabel(source) {
  return leadSources[source] || 'Unknown'
}

export const leadFields = {
  companyName: 'Company name', contactName: 'Contact name', email: 'Email address',
  phone: 'Phone', requestedInHandsDate: 'Requested in-hands date', requirement: 'Requirement',
}

// Labels for every field the lead history, conflict review and error summary can name.
const otherFieldLabels = {
  ownerId: 'Lead owner', clientId: 'Client', contactId: 'Client contact',
  name: 'Project name', reason: 'Reason', transition: 'Stage change',
}

export function leadFieldLabel(field) {
  return leadFields[field] || otherFieldLabels[field] || field
}

export function acceptedLead(lead) {
  return Object.fromEntries(Object.keys(leadFields).map(key => [
    key, lead?.corrections?.[key] ?? lead?.submitted?.[key] ?? '',
  ]))
}

export function leadTransitions(stage) {
  return [
    ...(stage === 'new' ? [{ value: 'review', label: 'Start reviewing' }] : []),
    ...(stage === 'reviewing' ? [{ value: 'qualify', label: 'Mark qualified' }] : []),
    ...(stage === 'qualified' ? [{ value: 'return', label: 'Return to reviewing' }] : []),
    ...(['new', 'reviewing', 'qualified'].includes(stage) ? [{ value: 'close', label: 'Close lead' }] : []),
  ]
}

// Quick actions on the lead page. "client" picks the first client of a qualified lead;
// the others are stage changes the server accepts from the lead's current stage.
export function leadActionAllowed(action, lead) {
  if (action === 'client') return lead?.stage === 'qualified' && !lead.clientId
  return leadTransitions(lead?.stage).some(item => item.value === action)
}

// Common reasons, so closing a lead is quick and the reasons read the same across the team.
export const leadCloseReasons = ['Spam', 'Duplicate lead', 'Not a good fit', 'No reply from the customer', 'Chose another supplier']

// The owner's name from the assignment options. The server sends only an id, and the
// options list is limited, so a missing name never falls back to showing that id.
export function leadOwnerLabel(ownerId, owners) {
  if (!ownerId) return 'Not assigned'
  if (!owners) return 'Team member'
  const owner = owners.find(item => item.actorId === ownerId)
  return owner ? memberLabel(owner) : 'Former or unlisted team member'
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
