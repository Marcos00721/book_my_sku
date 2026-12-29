import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { workStageRequest, workStages } from '../../api/projects'
import { Badge } from '../common/Badge'
import { SelectField } from '../common/SelectField'
import { ErrorNotice } from '../workspace/Elements'

const tones = {
  draft: 'default',
  waiting_for_client: 'info',
  changes_requested: 'warning',
  approved: 'success',
  quote_unavailable: 'default',
  agreement_cancelled: 'danger',
}

const fallbackLabels = {
  draft: 'Draft',
  waiting_for_client: 'Waiting for client',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  quote_unavailable: 'Quote unavailable',
  agreement_cancelled: 'Agreement cancelled',
}

/** Where the quote stands, from `project.business`. Nothing when the server doesn't send it. */
export function ProjectStatusBadge({ business }) {
  if (!business?.commercialStatus) return null
  return <Badge tone={tones[business.commercialStatus] || 'default'}>
    {business.displayStatus || fallbackLabels[business.commercialStatus] || business.commercialStatus}
  </Badge>
}

/** The team's work stage as words, or nothing when it isn't set. */
export function WorkStage({ business }) {
  const label = workStages[business?.operationalTracking?.value]
  return label ? <span className="muted">{label}</span> : null
}

/**
 * The quote status and the team's own work stage (planning, sourcing, production, delivery).
 * The stage is only a note: it doesn't approve, ship, bill or close anything.
 */
export function ProjectStatus({ project, changed }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const business = project.business
  if (!business) return null
  const stages = business.allowedActions?.operationalTracking || []
  const current = business.operationalTracking?.value || ''

  async function choose(stage) {
    if (!stage || stage === current) return
    const result = await mutation.run(...workStageRequest(workspace.base, project, stage))
    if (result) changed(`Work stage set to ${workStages[stage].toLowerCase()}.`)
  }

  return <div className="project-status-bar">
    <div className="project-status-item">
      <span className="muted">Quote</span>
      <ProjectStatusBadge business={business} />
    </div>
    {(stages.length > 0 || current) && <span className="project-status-divider" aria-hidden="true" />}
    {stages.length > 0
      ? <SelectField className="project-stage-field" label="Work stage" value={current} placeholder="Not set" searchable={false} maxPanelHeight={260}
          disabled={mutation.pending} onChange={event => choose(event.target.value)}
          options={stages.filter(stage => workStages[stage]).map(stage => ({ value: stage, label: workStages[stage] }))} />
      : current && <div className="project-status-item"><span className="muted">Work stage</span><strong>{workStages[current]}</strong></div>}
    <ErrorNotice error={mutation.error} />
  </div>
}
