import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, Download, ExternalLink, FileSpreadsheet, LoaderCircle, Upload,
} from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import {
  commitImport, decideImportRow, importIssueText, previewImport, readImportRows, readImportTemplate, supplierImportError,
} from '../../services/suppliers'
import { Badge } from '../common/Badge'
import { Action, Dialog, ErrorNotice } from '../workspace/Elements'
import { capabilityNames } from './supplierText'

const MAX_BYTES = 25_000_000
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms) })

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// What the screen shows for a row before anything is created.
function rowKind(row) {
  if (row.issues?.length || !row.input) return 'problem'
  if (row.duplicates?.count > 0) return 'match'
  return 'ready'
}

// Rows that set a primary contact or default address need Supplier Edit. Without it, the
// supplier and its contact and address are still created, just without those choices.
function withoutDefaults(input) {
  const next = { ...input, primaryContact: false }
  delete next.addressDefaults
  return next
}

function needsEditRights(row) {
  return Boolean(row.input?.primaryContact || row.input?.addressDefaults?.length)
}

function RowSummary({ row }) {
  const supplier = row.input?.supplier
  if (!supplier) return <span className="muted">Row {row.ordinal}</span>
  const details = [
    capabilityNames(supplier).join(', '),
    supplier.email,
    row.input.contact?.name && `Contact: ${row.input.contact.name}`,
    row.input.address && `Address: ${row.input.address.label || row.input.address.address?.line1 || 'added'}`,
  ].filter(Boolean)
  return (
    <span className="supplier-import-row-name">
      <strong>{supplier.name}</strong>
      {details.length > 0 && <small className="muted">{details.join(' · ')}</small>}
    </span>
  )
}

// A list that opens and closes, with an arrow that turns.
function Fold({ title, open, children }) {
  return (
    <details className="supplier-import-section supplier-import-fold" open={open}>
      <summary><ChevronRight size={16} aria-hidden="true" />{title}</summary>
      {children}
    </details>
  )
}

/**
 * Add many suppliers from a CSV. Choosing (or dropping) the file checks it straight away (nothing
 * is saved); one button then creates the ready rows. Rows matching existing suppliers need a choice first.
 */
export function SupplierImport({ close }) {
  const workspace = useWorkspace()
  const base = workspace.base
  const canEdit = workspace.canWrite('suppliers.edit')
  const inputRef = useRef(null)
  const commitRef = useRef(null)
  const [step, setStep] = useState('upload')
  const [fileName, setFileName] = useState('')
  const [dragging, setDragging] = useState(false)
  const [batch, setBatch] = useState(null)
  const [rows, setRows] = useState([])
  const [choices, setChoices] = useState({})
  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(null)
  const [created, setCreated] = useState(false)
  const mounted = useRef(true)
  // Set it again on mount: React's strict mode runs this cleanup once while testing in development.
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function downloadTemplate() {
    setError(null)
    try {
      saveBlob(await readImportTemplate(base), 'supplier-import-v1.csv')
    } catch (problem) {
      setError(supplierImportError(problem))
    }
  }

  async function loadRows(batchId) {
    const data = await readImportRows(base, batchId)
    if (!mounted.current) return data
    setBatch(data.batch)
    setRows(data.rows)
    return data
  }

  async function check(file) {
    if (!file) return
    setError(null)
    if (!/\.csv$/i.test(file.name)) return setError({ message: 'Choose a CSV file. Excel files (.xlsx) can be saved as “CSV UTF-8” first.' })
    if (file.size > MAX_BYTES) return setError({ message: 'This file is larger than 25 MB. Split it into smaller files.' })
    if (!file.size) return setError({ message: 'This file is empty.' })
    setBusy('Checking the file…')
    try {
      const preview = await previewImport(base, file)
      await loadRows(preview.id)
      if (!mounted.current) return
      commitRef.current = null
      setFileName(file.name)
      setChoices({})
      setStep('review')
    } catch (problem) {
      setError(supplierImportError(problem))
    } finally {
      if (mounted.current) setBusy('')
    }
  }

  const pickFile = () => inputRef.current?.click()
  // Dropping a file anywhere in the window works while choosing one.
  const dropHandlers = step === 'upload' ? {
    onDragEnter: event => { event.preventDefault(); if (!busy) setDragging(true) },
    onDragOver: event => { event.preventDefault(); event.dataTransfer.dropEffect = busy ? 'none' : 'copy' },
    onDragLeave: event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) },
    onDrop: event => { event.preventDefault(); setDragging(false); if (!busy) void check(event.dataTransfer.files?.[0]) },
  } : {}

  const problems = rows.filter(row => rowKind(row) === 'problem')
  const matches = rows.filter(row => rowKind(row) === 'match')
  const ready = rows.filter(row => rowKind(row) === 'ready')
  // Each row's choice: saved on the server, picked on screen, or the suggestion.
  const choiceOf = row => choices[row.ordinal] || row.decision || (rowKind(row) === 'ready' ? 'create' : rowKind(row) === 'problem' ? 'skip' : '')
  const undecided = matches.filter(row => !choiceOf(row))
  const toCreate = rows.filter(row => choiceOf(row) === 'create').length

  async function importAll() {
    setError(null)
    let current = batch
    try {
      // Save every choice the server doesn't have yet, one after another (each one moves the review on).
      const pending = rows.filter(row => choiceOf(row) && choiceOf(row) !== row.decision)
      let done = 0
      for (const row of pending) {
        setBusy(`Saving choices… ${done + 1} of ${pending.length}`)
        const action = choiceOf(row)
        const body = action === 'skip'
          ? { expectedRevision: current.revision, action: 'skip' }
          : {
            expectedRevision: current.revision,
            action: 'create',
            evidenceDigest: row.duplicates?.digest ?? null,
            acknowledgeDuplicates: (row.duplicates?.count || 0) > 0,
            ...(!canEdit && needsEditRights(row) ? { input: withoutDefaults(row.input) } : {}),
          }
        const result = await decideImportRow(base, batch.id, row.ordinal, body)
        current = result.batch
        if (!mounted.current) return
        setBatch(result.batch)
        setRows(list => list.map(item => (item.ordinal === row.ordinal ? result.row : item)))
        if (result.needsDecision) {
          // The matching suppliers changed while reviewing: show the new matches and ask again.
          setChoices(list => ({ ...list, [row.ordinal]: '' }))
          setError({ message: `The suppliers matching “${result.row.input?.supplier?.name || `row ${row.ordinal}`}” changed. Check the matches and choose again.` })
          return
        }
        done += 1
      }
      setChoices({})
      setStep('creating')
      // Create the suppliers. The same key and body continue the same import until it is complete.
      const body = { expectedRevision: current.revision, planDigest: current.planDigest }
      commitRef.current ||= { key: crypto.randomUUID(), body }
      for (let round = 0; round < 600; round += 1) {
        setBusy('Creating suppliers…')
        const result = await commitImport(base, batch.id, commitRef.current.body, commitRef.current.key)
        if (!mounted.current) return
        setBatch(result)
        setProgress(result)
        if (result.created) setCreated(true)
        if (result.state === 'complete') break
        await wait(800)
      }
      await loadRows(batch.id)
      if (mounted.current) setStep('done')
    } catch (problem) {
      if (!mounted.current) return
      const friendly = supplierImportError(problem)
      setError(friendly)
      if (problem.code === 'SUPPLIER_IMPORT_EXPIRED' || problem.code === 'SUPPLIER_IMPORT_NOT_FOUND') {
        commitRef.current = null
        setStep('upload')
      } else if (problem.code === 'SUPPLIER_IMPORT_CHANGED' && step !== 'creating') {
        await loadRows(batch.id).catch(() => {})
      }
    } finally {
      if (mounted.current) setBusy('')
    }
  }

  const working = Boolean(busy)
  const finished = step === 'done'
  const results = finished ? {
    created: rows.filter(row => row.state === 'created'),
    skipped: rows.filter(row => row.state === 'skipped'),
    review: rows.filter(row => row.state === 'needs_review'),
    failed: rows.filter(row => row.state === 'failed'),
  } : null
  const goal = progress ? progress.total - progress.skipped - (progress.failed || 0) : 0
  const percent = goal > 0 ? Math.min(100, Math.round((progress.created / goal) * 100)) : 0

  return (
    <Dialog
      size="lg"
      className="supplier-import-dialog"
      title="Import suppliers"
      description={step === 'upload'
        ? 'Add many suppliers at once from a spreadsheet. Nothing is saved until you confirm.'
        : step === 'review' ? 'Check what will be added, then confirm.' : undefined}
      close={() => close(created)}
      locked={working && step === 'creating'}
    >
      <div className="supplier-import" {...dropHandlers}>
        <ErrorNotice error={error} />

        {step === 'upload' && (
          <ol className="supplier-import-steps">
            <li className="supplier-import-step">
              <span className="supplier-import-step-number" aria-hidden="true">1</span>
              <div className="supplier-import-step-text">
                <strong>Download the template</strong>
                <p>One supplier per row. Keep the first row as it is. Separate several capabilities or purposes with “|”.</p>
              </div>
              <Action variant="secondary" size="sm" onClick={downloadTemplate} disabled={working}>
                <Download size={15} aria-hidden="true" />Download template
              </Action>
            </li>
            <li className="supplier-import-step">
              <span className="supplier-import-step-number" aria-hidden="true">2</span>
              <div className="supplier-import-step-text">
                <strong>Upload your filled-in file</strong>
                <p>We check it straight away and show you what will be added.</p>
              </div>
              <button type="button" className={`supplier-import-drop${dragging ? ' is-dragging' : ''}`} onClick={pickFile} disabled={working}>
                <span className="supplier-import-drop-icon">
                  {working ? <LoaderCircle size={22} aria-hidden="true" className="client-spin" /> : <Upload size={22} aria-hidden="true" />}
                </span>
                {working
                  ? <span className="supplier-import-drop-title">{busy}</span>
                  : <span className="supplier-import-drop-title"><span className="supplier-import-drop-link">Choose CSV file</span> or drag it here</span>}
                <small>CSV only, up to 25 MB. Using Excel? Save as “CSV UTF-8” first.</small>
              </button>
            </li>
          </ol>
        )}

        {step === 'review' && batch && (
          <>
            <div className="supplier-import-file">
              <FileSpreadsheet size={20} aria-hidden="true" />
              <span className="supplier-import-file-name">
                <strong>{fileName || 'Your file'}</strong>
                <small className="muted">{rows.length === 1 ? '1 row' : `${rows.length} rows`}</small>
              </span>
              <Action variant="secondary" size="sm" onClick={pickFile} disabled={working}>Choose another file</Action>
            </div>

            <ul className="supplier-import-summary" aria-label="What the file contains">
              <li className="is-ready"><CheckCircle2 size={18} aria-hidden="true" /><strong>{ready.length}</strong> <span>ready to add</span></li>
              {matches.length > 0 && <li className="is-warning"><AlertTriangle size={18} aria-hidden="true" /><strong>{matches.length}</strong> <span>look like suppliers you already have</span></li>}
              {problems.length > 0 && <li className="is-problem"><CircleAlert size={18} aria-hidden="true" /><strong>{problems.length}</strong> <span>with problems (skipped)</span></li>}
            </ul>

            {matches.length > 0 && (
              <section className="supplier-import-section" aria-labelledby="import-matches">
                <div className="supplier-import-section-head">
                  <h3 id="import-matches">Already in your list?</h3>
                  <p className="muted">These have the same name or email as a supplier you have. Add each one anyway, or skip it.</p>
                </div>
                <ul className="supplier-import-rows">
                  {matches.map(row => (
                    <li key={row.ordinal} className={`supplier-import-row is-match${choiceOf(row) ? ' is-decided' : ''}`}>
                      <div className="supplier-import-row-main">
                        <RowSummary row={row} />
                        <span className="supplier-import-matches">
                          Matches{' '}
                          {row.duplicates.items.map((item, index) => (
                            <span key={item.id}>
                              {index > 0 && ', '}
                              <a className="app-link" href={`/app/suppliers/${item.id}`} target="_blank" rel="noreferrer noopener">
                                {item.name}<ExternalLink size={12} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
                              </a>
                              {item.status === 'archived' && ' (archived)'}
                            </span>
                          ))}
                          {row.duplicates.hasMore && ` and ${row.duplicates.count - row.duplicates.items.length} more`}
                        </span>
                      </div>
                      <span className="supplier-import-choice" role="group" aria-label={`Row ${row.ordinal}: ${row.input?.supplier?.name}`}>
                        {['create', 'skip'].map(action => (
                          <button key={action} type="button" aria-pressed={choiceOf(row) === action} disabled={working}
                            onClick={() => setChoices(list => ({ ...list, [row.ordinal]: action }))}>
                            {action === 'create' ? 'Add anyway' : 'Skip'}
                          </button>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {problems.length > 0 && (
              <Fold title={`Rows with problems (${problems.length})`} open={problems.length <= 5}>
                <p className="muted">These rows are skipped. Fix them in your file and import it again to add them.</p>
                <ul className="supplier-import-rows">
                  {problems.map(row => (
                    <li key={row.ordinal} className="supplier-import-row is-problem">
                      <span className="supplier-import-row-label">Row {row.ordinal + 1}</span>
                      <span className="supplier-import-issues">{(row.issues || []).map(importIssueText).join(' ')}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}

            {ready.length > 0 && (
              <Fold title={`Ready to add (${ready.length})`}>
                <ul className="supplier-import-rows">
                  {ready.map(row => (
                    <li key={row.ordinal} className="supplier-import-row">
                      <RowSummary row={row} />
                      {!canEdit && needsEditRights(row) && <Badge tone="warning">Added without the primary contact and default address choice</Badge>}
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </>
        )}

        {step === 'creating' && (
          <div className="supplier-import-progress" role="status">
            <p className="supplier-import-progress-title">
              <LoaderCircle size={18} aria-hidden="true" className="client-spin" />
              {progress ? `Created ${progress.created} of ${goal}…` : 'Creating suppliers…'}
            </p>
            <span className="supplier-import-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
            <small className="muted">Keep this window open until it finishes.</small>
          </div>
        )}

        {finished && results && (
          <>
            <div className={`supplier-import-done${results.created.length ? '' : ' is-empty'}`} role="status">
              <span className="supplier-import-done-icon">
                {results.created.length ? <CheckCircle2 size={24} aria-hidden="true" /> : <AlertTriangle size={24} aria-hidden="true" />}
              </span>
              <p>
                <strong>{results.created.length === 1 ? '1 supplier added.' : `${results.created.length} suppliers added.`}</strong>
                {results.skipped.length > 0 && <span className="muted"> {results.skipped.length} skipped.</span>}
              </p>
            </div>
            {(results.review.length > 0 || results.failed.length > 0) && (
              <section className="supplier-import-section">
                <div className="supplier-import-section-head">
                  <h3>Not added</h3>
                  <p className="muted">
                    {results.review.length > 0 && 'Some rows matched a supplier added in the meantime (maybe by an earlier row). '}
                    Import those rows again in a new file to check them.
                  </p>
                </div>
                <ul className="supplier-import-rows">
                  {[...results.review, ...results.failed].map(row => (
                    <li key={row.ordinal} className="supplier-import-row">
                      <RowSummary row={row} />
                      <Badge tone="warning">{row.state === 'needs_review' ? 'Needs another look' : 'Couldn’t be added'}</Badge>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {results.created.length > 0 && (
              <Fold title={`Added (${results.created.length})`}>
                <ul className="supplier-import-rows">
                  {results.created.map(row => (
                    <li key={row.ordinal} className="supplier-import-row">
                      {row.supplierId
                        ? <a className="app-link" href={`/app/suppliers/${row.supplierId}`} target="_blank" rel="noreferrer noopener">{row.input?.supplier?.name || 'Open supplier'}</a>
                        : <RowSummary row={row} />}
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </>
        )}

        <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-label="CSV file"
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void check(file) }} />

        <div className="dialog-footer">
          {step === 'review' && (
            <p className={`supplier-import-footer-note${undecided.length ? ' is-warning' : ''}`}>
              {undecided.length
                ? `Choose “Add anyway” or “Skip” for ${undecided.length === 1 ? 'the match' : `all ${undecided.length} matches`} above.`
                : 'Finish within 10 minutes of your last change, or check the file again.'}
            </p>
          )}
          {finished ? (
            <Action onClick={() => close(true)}>Done</Action>
          ) : (
            <>
              <Action variant="secondary" onClick={() => close(created)} disabled={working && step === 'creating'}>Cancel</Action>
              {step === 'review' && (
                <Action onClick={importAll} disabled={working || !toCreate || undecided.length > 0}>
                  {working ? busy : toCreate === 1 ? 'Add 1 supplier' : `Add ${toCreate} suppliers`}
                </Action>
              )}
              {step === 'creating' && error && (
                <Action onClick={importAll} disabled={working}>Try again</Action>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
