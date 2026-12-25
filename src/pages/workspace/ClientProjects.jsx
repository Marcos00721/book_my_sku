import { useState } from 'react'
import { FolderKanban, FolderPlus } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { assignmentOptionsPath, projectListPath } from '../../api/projects'
import { dateLabel } from '../../utils/format'
import { TextLink } from '../../components/common/TextLink'
import { ProjectMember } from '../../components/projects/ProjectReferences'
import { ProjectStatusBadge, WorkStage } from '../../components/projects/ProjectStatus'
import { Action, CursorPager, Empty, EntityDataTable, ErrorNotice, ListSkeleton } from '../../components/workspace/Elements'
import '../../styles/projects.css'

/** This client's projects, newest first. */
export function ClientProjects({ clientId, onStart }) {
  const workspace = useWorkspace()
  const [pages, setPages] = useState([])
  const resource = useResource(projectListPath(workspace.base, {
    clientId,
    before: pages.length ? JSON.stringify(pages.at(-1)) : undefined,
  }))
  const owners = useResource(workspace.can('projects.edit') ? assignmentOptionsPath(workspace.base) : null)
  const items = resource.data?.items || []

  const columns = [
    {
      key: 'project',
      label: 'Project',
      render: project => (
        <TextLink to={`/app/projects/${project.reference}`} className="project-name-link">
          <span className="project-list-icon"><FolderKanban size={18} aria-hidden="true" /></span>
          <span><strong>{project.name}</strong><span className="project-reference">{project.reference}</span></span>
        </TextLink>
      ),
    },
    // The quote's status and the team's work stage, as on the Projects list.
    ...(items.some(project => project.business) ? [{
      key: 'stage',
      label: 'Stage',
      render: project => project.business
        ? <span className="project-list-status"><ProjectStatusBadge business={project.business} /><WorkStage business={project.business} /></span>
        : <span className="muted">—</span>,
    }] : []),
    ...(owners.data ? [{ key: 'owner', label: 'Owner', render: project => <ProjectMember actorId={project.ownerId} options={owners.data.items} /> }] : []),
    {
      key: 'delivery',
      label: 'Delivery date',
      className: 'client-list-date',
      render: project => project.requestedInHandsDate
        ? <time dateTime={project.requestedInHandsDate}>{dateLabel(`${project.requestedInHandsDate}T12:00:00`)}</time>
        : <span className="muted">Not set</span>,
    },
    { key: 'created', label: 'Started', className: 'client-list-muted client-list-date', render: project => dateLabel(project.createdAt) },
  ]

  const startButton = onStart && (
    <Action onClick={onStart}><FolderPlus size={16} aria-hidden="true" />Start a project</Action>
  )

  return (
    <section className="panel client-tab-section" aria-labelledby="client-projects-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="client-projects-title">Projects</h2>
          <p>Every quote and order for this client starts as a project.</p>
        </div>
      </header>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {resource.loading ? (
        <ListSkeleton label="Loading projects…" columns={columns.map(column => column.label)} />
      ) : !resource.error && (
        <>
          {items.length ? (
            <EntityDataTable columns={columns} rows={items} rowKey={project => project._id || project.reference} />
          ) : (
            <Empty title="No projects yet" icon={<FolderKanban size={24} aria-hidden="true" />} action={startButton}>
              Start a project to add products and send this client a quote.
            </Empty>
          )}
          {(pages.length > 0 || resource.data?.next) && (
            <CursorPager count={items.length} label="project" pages={pages} setPages={setPages} next={resource.data?.next} />
          )}
        </>
      )}
    </section>
  )
}
