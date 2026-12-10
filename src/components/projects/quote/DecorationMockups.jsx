import { useState } from 'react'
import { Download, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { productPath } from '../../../api/projects'
import { Action, ErrorNotice } from '../../workspace/Elements'
import { askConfirm } from '../../common/confirm'
import { MockupFlow } from '../../mockups/MockupFlow'
import { MockupThumb } from '../../mockups/MockupGallery'
import { mockupSummary, presetForLocation } from '../../mockups/mockupModel'
import { downloadBlob } from '../../mockups/mockupImages'
import { useMockups } from '../../mockups/useMockups'
import { mockupScope } from '../../../services/mockupStore'
import '../../../styles/mockups.css'

/**
 * One mockup per saved decoration ("Crew tee · Left chest"), linked by its designKey.
 * placements: [{ placementId, designKey, lineId, title, location }]
 */
export function DecorationMockups({ reference, placements, lines, canEdit }) {
  const workspace = useWorkspace()
  const scope = mockupScope(workspace.base, 'project', reference)
  const mockups = useMockups(scope)
  const [request, setRequest] = useState(null)
  const [error, setError] = useState(null)

  // Newest mockup for each design.
  const byDesign = new Map()
  for (const item of mockups.items) {
    const key = item.link?.designKey
    if (key && !byDesign.has(key)) byDesign.set(key, item)
  }

  function open(placement, record) {
    const line = lines.find((item) => item._id === placement.lineId)
    setRequest({
      record,
      name: placement.title,
      presetId: presetForLocation(placement.location),
      link: { designKey: placement.designKey, placementId: placement.placementId, lineId: placement.lineId },
      productPath: line?.productId ? productPath(workspace.base, line.productId) : null,
    })
  }

  async function save(record) {
    await mockups.save({ ...record, scope })
    setRequest(null)
  }

  async function remove(record) {
    const ok = await askConfirm({
      title: 'Delete mockup?',
      message: `Delete the mockup “${record.name}”? The decoration and its price are not changed.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (!ok) return
    setError(null)
    try {
      await mockups.remove(record.id)
    } catch (failure) {
      setError(failure)
    }
  }

  return (
    <section className="decoration-mockups" aria-labelledby="decoration-mockups-title">
      <div>
        <h3 id="decoration-mockups-title">Mockups</h3>
        <p className="muted">
          Show the customer how each decoration will look. Mockups are saved in this browser for now; download one to send it.
        </p>
      </div>
      <ErrorNotice error={mockups.error || error} />
      <ul className="decoration-mockup-list">
        {placements.map((placement) => {
          const record = byDesign.get(placement.designKey)
          return (
            <li key={placement.placementId}>
              <div className="decoration-mockup-thumb"><MockupThumb item={record} /></div>
              <div className="decoration-mockup-text">
                <strong>{placement.title}</strong>
                <span className="muted">{record ? mockupSummary(record) : 'No mockup yet'}</span>
              </div>
              <div className="decoration-mockup-actions">
                {canEdit && (
                  <Action variant="secondary" onClick={() => open(placement, record)}>
                    {record
                      ? <><Pencil size={16} aria-hidden="true" />Edit mockup</>
                      : <><Sparkles size={16} aria-hidden="true" />Create mockup</>}
                  </Action>
                )}
                {record && (
                  <Action variant="icon-button" title="Download" aria-label={`Download mockup for ${placement.title}`}
                    onClick={() => downloadBlob(record.preview, record.name)}>
                    <Download size={16} aria-hidden="true" />
                  </Action>
                )}
                {record && canEdit && (
                  <Action variant="icon-button" title="Delete mockup" aria-label={`Delete mockup for ${placement.title}`}
                    onClick={() => remove(record)}>
                    <Trash2 size={16} aria-hidden="true" />
                  </Action>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {request && (
        <MockupFlow request={request} productPath={request.productPath} onSave={save} close={() => setRequest(null)} />
      )}
    </section>
  )
}
