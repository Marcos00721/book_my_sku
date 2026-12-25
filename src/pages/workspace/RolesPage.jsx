import { useMemo, useState } from 'react'
import { CheckCircle2, Copy, Plus, Shield } from 'lucide-react'
import { PaginationNav } from '../../components/workspace/Pagination'
import { TextLink } from '../../components/common/TextLink'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath, readData } from '../../services/workspace'
import { modulePermissionCatalog } from '../../services/permissions'
import { buildAccessModules, describeAccess, visibleGrants } from '../../services/roleAccess'
import { ArchiveRole, RoleEditor } from '../../components/roles/RoleEditor'
import {
  Action,
  Empty,
  ErrorNotice,
  ListSkeleton,
  PageHeader,
  PermissionDenied,
  Status,
} from '../../components/workspace/Elements'
import '../../styles/roles.css'

// Teams are small, so a few pages are enough to count who has each role.
async function loadEvery(path, options) {
  const items = []
  let after
  for (let page = 0; page < 6; page++) {
    const data = await readData(queryPath(path, { limit: 50, after }), options)
    items.push(...(data.items || []))
    if (!data.next) return { items, complete: true }
    after = data.next
  }
  return { items, complete: false }
}

/** People and open invitations per role id, counted from the Team lists. */
function useRoleUsage(base) {
  const members = useResource(base ? `${base}/members` : null, { load: loadEvery })
  const invitations = useResource(base ? `${base}/invitations` : null, { load: loadEvery })
  const usage = useMemo(() => {
    if (!members.data || !invitations.data) return null
    const counts = new Map()
    const bump = (roleId, field) => {
      if (!roleId) return
      const entry = counts.get(roleId) || { people: 0, invited: 0 }
      entry[field]++
      counts.set(roleId, entry)
    }
    for (const member of members.data.items) bump(member.roleId, 'people')
    for (const invitation of invitations.data.items)
      if (['reserving', 'ready', 'releasing'].includes(invitation.state)) bump(invitation.roleId, 'invited')
    return { counts, complete: members.data.complete && invitations.data.complete }
  }, [members.data, invitations.data])
  return {
    for: (roleId) => (usage ? usage.counts.get(roleId) || { people: 0, invited: 0 } : null),
    complete: usage?.complete === true,
    reload: () => { members.reload(); invitations.reload() },
  }
}

function PeopleCell({ usage, complete }) {
  if (!usage) return <span className="muted">—</span>
  if (!usage.people && !usage.invited) return <span className="muted">No one yet</span>
  const more = complete ? '' : '+'
  return (
    <TextLink to="/app/team" className="roles-people" title="Open the Team page">
      {[
        usage.people > 0 && `${usage.people}${more} ${usage.people === 1 && complete ? 'person' : 'people'}`,
        usage.invited > 0 && `${usage.invited} invited`,
      ].filter(Boolean).join(', ')}
    </TextLink>
  )
}

export function RolesPage() {
  const workspace = useWorkspace()
  const [history, setHistory] = useState([])
  const resource = useResource(
    workspace.owner ? queryPath(`${workspace.base}/roles`, { after: history.at(-1), limit: 25 }) : null,
  )
  const catalog = useResource(workspace.owner ? `${workspace.base}/roles/catalog` : null)
  const usage = useRoleUsage(workspace.owner ? workspace.base : null)
  const [editing, setEditing] = useState(null)
  const [archiving, setArchiving] = useState(null)
  const [showArchived, setShowArchived] = useState(false)
  const [feedback, setFeedback] = useState('')
  const modules = useMemo(() => buildAccessModules(modulePermissionCatalog(catalog.data?.items)), [catalog.data])
  if (!workspace.owner) return <PermissionDenied />

  const items = resource.data?.items || []
  const active = items.filter((role) => !role.archived)
  const archivedCount = items.length - active.length
  const visible = showArchived ? items : active
  const ready = Boolean(catalog.data)
  function reload() {
    resource.reload()
    catalog.reload()
    usage.reload()
  }
  function open(role) {
    setFeedback('')
    setEditing(role)
  }
  function done(message) {
    setEditing(null)
    setArchiving(null)
    setFeedback(message)
    reload()
    workspace.refreshAccess()
  }
  const create = (
    <Action disabled={!ready} onClick={() => open({})}>
      <Plus size={17} aria-hidden="true" />
      Create role
    </Action>
  )

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="Each teammate has one role. A role decides what they can see and do."
        actions={create}
      />
      <p className="roles-feedback" role="status">
        {feedback && <><CheckCircle2 size={17} aria-hidden="true" />{feedback}</>}
      </p>
      <section className="panel roles-panel" aria-label="Roles">
        <ErrorNotice error={resource.error || catalog.error} retry={reload} />
        {resource.loading || catalog.loading ? (
          <ListSkeleton label="Loading roles…" columns={['Role', 'What it allows', 'People', 'Manage']} />
        ) : visible.length ? (
          <div className="table-scroll">
            <table className="data-table roles-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>What it allows</th>
                  <th>People</th>
                  <th><span className="sr-only">Manage</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((role) => (
                  <tr key={role.id} className={role.archived ? 'is-archived' : undefined}>
                    <td>
                      <span className="entity-link">
                        <Shield size={17} aria-hidden="true" />
                        {role.name}
                      </span>
                      {role.archived && <Status value="archived" />}
                    </td>
                    <td className="roles-summary-cell">{ready ? describeAccess(modules, visibleGrants(modules, role.grants)) : '—'}</td>
                    <td>{role.archived ? <span className="muted">—</span> : <PeopleCell usage={usage.for(role.id)} complete={usage.complete} />}</td>
                    <td>
                      {!role.archived && (
                        <div className="actions roles-row-actions">
                          <Action variant="secondary" disabled={!ready} aria-label={`Edit ${role.name}`} onClick={() => open(role)}>Edit</Action>
                          <Action variant="text-button" disabled={!ready} aria-label={`Duplicate ${role.name}`} onClick={() => open({ name: `${role.name} copy`, grants: role.grants, copyOf: role.id })}>
                            <Copy size={15} aria-hidden="true" />Duplicate
                          </Action>
                          <Action variant="text-button" aria-label={`Archive ${role.name}`} onClick={() => { setFeedback(''); setArchiving(role) }}>Archive</Action>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !resource.error && (
            <Empty title={archivedCount ? 'No active roles' : 'No roles yet'} icon={<Shield size={26} aria-hidden="true" />} action={create}>
              Create a role, then give it to teammates on the Team page.
            </Empty>
          )
        )}
        {resource.data && (archivedCount > 0 || history.length > 0 || resource.data.next) && (
          <div className="table-bottom roles-bottom">
            {archivedCount > 0 ? (
              <label className="roles-archived-toggle">
                <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
                Show archived ({archivedCount})
              </label>
            ) : <span />}
            {(history.length > 0 || resource.data.next) && (
              <PaginationNav
                page={history.length + 1}
                hasPrevious={history.length > 0}
                hasNext={Boolean(resource.data.next)}
                onPrevious={() => setHistory((value) => value.slice(0, -1))}
                onNext={() => setHistory((value) => [...value, resource.data.next])}
              />
            )}
          </div>
        )}
      </section>
      {editing && ready && (
        <RoleEditor
          role={editing}
          modules={modules}
          rawCatalog={catalog.data.items}
          roles={active}
          people={editing.id ? usage.for(editing.id)?.people ?? null : null}
          close={() => setEditing(null)}
          saved={(name) => done(`“${name}” was saved.`)}
        />
      )}
      {archiving && (
        <ArchiveRole
          role={archiving}
          usage={usage.for(archiving.id)}
          close={() => setArchiving(null)}
          saved={(name) => done(`“${name}” was archived.`)}
        />
      )}
    </>
  )
}
