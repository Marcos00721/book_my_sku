import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, FileImage, FileSpreadsheet, FileText, LoaderCircle, Pencil, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { dateLabel } from '../../utils/format'
import { askConfirm } from '../../components/common/confirm'
import { Badge } from '../../components/common/Badge'
import { Action, Dialog, Empty, ErrorNotice, Field, ListSkeleton } from '../../components/workspace/Elements'
import {
  MAX_CLIENT_FILE_BYTES,
  clientFileError,
  deleteClientFile,
  fileExtension,
  fileProblem,
  fileTypes,
  formatBytes,
  isImageFile,
  openClientFile,
  readClientFiles,
  typeName,
  uploadClientFile,
} from '../../services/clientFiles'

const pendingStates = {
  uploading: 'Still uploading',
  deleting: 'Deleting',
  delete_unknown: 'Delete didn’t finish',
}

function FileIcon({ extension }) {
  const Icon = isImageFile(extension) ? FileImage : extension === 'csv' ? FileSpreadsheet : FileText
  return <span className="client-file-icon"><Icon size={18} aria-hidden="true" /></span>
}

function listOf(names) {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
}

// Clients and suppliers keep files the same way; only the words and permissions differ.
const owners = {
  client: {
    noun: 'client',
    intro: 'Logos, artwork and documents for this client. Only your team can open them.',
    empty: 'Logos and artwork your team adds for this client appear here.',
    upload: ['clients.edit'], rename: ['clients.edit'], remove: ['clients.edit'],
  },
  supplier: {
    noun: 'supplier',
    intro: 'Price lists, catalogs, agreements and other documents for this supplier. Only your team can open them.',
    empty: 'Price lists and documents your team adds for this supplier appear here.',
    upload: ['suppliers.add', 'suppliers.edit'], rename: ['suppliers.edit'], remove: ['suppliers.delete'],
  },
}

/** Logos, artwork and documents kept on a client (or a supplier, with `owner="supplier"`). Only the team can open them. */
export function ClientFiles({ path, archived, owner = 'client' }) {
  const workspace = useWorkspace()
  const words = owners[owner] || owners.client
  const resource = useResource(path, { load: readClientFiles })
  const files = resource.data?.items || []
  const types = fileTypes(resource.data?.formats)
  const storageReady = resource.data?.storageAvailability === 'configured'
  const allowed = keys => !archived && keys.some(key => workspace.canWrite(key))
  const canChange = allowed(words.upload) || allowed(words.rename) || allowed(words.remove)
  const canUpload = allowed(words.upload) && storageReady
  const canRename = allowed(words.rename)
  const canRemove = allowed(words.remove)

  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [flash, setFlash] = useState('')
  const [actionError, setActionError] = useState(null)
  const [busyId, setBusyId] = useState('')
  const [renaming, setRenaming] = useState(null)

  // Uploads run one at a time. The ref is the working list; the state is what the screen shows.
  const queueRef = useRef([])
  const [queue, setQueue] = useState([])
  const running = useRef(false)
  // A delete that didn't finish must be completed with its first key.
  const deleteKeys = useRef(new Map())

  const showQueue = () => setQueue([...queueRef.current])
  const patchItem = (id, changes) => {
    queueRef.current = queueRef.current.map(item => (item.id === id ? { ...item, ...changes } : item))
    showQueue()
  }

  async function runQueue() {
    if (running.current) return
    running.current = true
    let done = 0
    let stillSaving = 0
    try {
      for (;;) {
        const item = queueRef.current.find(entry => entry.status === 'waiting')
        if (!item) break
        patchItem(item.id, { status: 'uploading', progress: 0, error: null })
        try {
          const result = await uploadClientFile(path, item.file, {
            key: item.key,
            onProgress: progress => patchItem(item.id, { progress }),
          })
          queueRef.current = queueRef.current.filter(entry => entry.id !== item.id)
          showQueue()
          if (result?.currentState === 'ready') done += 1
          else stillSaving += 1
          resource.reload()
        } catch (error) {
          patchItem(item.id, { status: 'failed', error: clientFileError(error) })
        }
      }
    } finally {
      running.current = false
    }
    if (done || stillSaving) {
      setFlash([
        done ? `${done} ${done === 1 ? 'file' : 'files'} uploaded.` : '',
        stillSaving ? 'Some files are still being saved. Refresh in a moment.' : '',
      ].filter(Boolean).join(' '))
    }
  }

  function addFiles(list) {
    const picked = [...(list || [])]
    if (!picked.length) return
    setFlash('')
    for (const file of picked) {
      const problem = fileProblem(file, types.available)
      queueRef.current.push({
        id: crypto.randomUUID(),
        key: crypto.randomUUID(),
        file,
        status: problem ? 'failed' : 'waiting',
        progress: 0,
        error: problem ? { message: problem } : null,
        retry: !problem,
      })
    }
    showQueue()
    void runQueue()
  }

  function retry(id) {
    patchItem(id, { status: 'waiting', error: null })
    void runQueue()
  }

  function dismiss(id) {
    queueRef.current = queueRef.current.filter(item => item.id !== id)
    showQueue()
  }

  async function openFile(file) {
    setActionError(null)
    setBusyId(file.id)
    try {
      await openClientFile(path, file.id)
    } catch (error) {
      setActionError(clientFileError(error))
    } finally {
      setBusyId('')
    }
  }

  async function remove(file) {
    const unfinished = deleteKeys.current.get(file.id)
    const ok = unfinished || await askConfirm({
      title: 'Delete this file?',
      message: `“${file.name}” will be removed for everyone. This can’t be undone.`,
      confirmLabel: 'Delete file',
      tone: 'danger',
    })
    if (!ok) return
    setActionError(null)
    setFlash('')
    setBusyId(file.id)
    const request = unfinished || { key: crypto.randomUUID(), file }
    try {
      const result = await deleteClientFile(path, request.file, request.key)
      if (result?.currentState === 'deleted') {
        deleteKeys.current.delete(file.id)
        setFlash(`“${file.name}” deleted.`)
      } else {
        deleteKeys.current.set(file.id, request)
        setActionError({ message: 'The file is hidden, but removing it didn’t finish. Click Delete again to finish.' })
      }
    } catch (error) {
      // No answer: keep the key, so trying again completes this same delete.
      if (!error.status || error.status >= 500) deleteKeys.current.set(file.id, request)
      setActionError(clientFileError(error))
    } finally {
      setBusyId('')
      resource.reload()
    }
  }

  const accept = types.available.map(extension => `.${extension}`).join(',')
  const typeList = listOf([...new Set(types.available.map(typeName))])
  const notYet = listOf([...new Set(types.unavailable.filter(extension => ['pdf', 'ai', 'eps', 'psd'].includes(extension)).map(typeName))])
  const uploading = queue.some(item => item.status === 'uploading' || item.status === 'waiting')

  const dropZone = canUpload && (
    <div
      className={`client-file-drop${dragging ? ' is-dragging' : ''}${files.length ? ' is-compact' : ''}`}
      onDragEnter={event => { event.preventDefault(); setDragging(true) }}
      onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
      onDrop={event => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files) }}
    >
      <span className="client-file-drop-icon"><Upload size={files.length ? 18 : 22} aria-hidden="true" /></span>
      <div className="client-file-drop-text">
        <p><strong>Drop files here</strong> or <button type="button" className="client-file-pick" onClick={() => inputRef.current?.click()}>choose files</button></p>
        <small>{typeList} · up to {formatBytes(MAX_CLIENT_FILE_BYTES)} each{notYet ? `. ${notYet} files can’t be uploaded yet.` : '.'}</small>
      </div>
      <input ref={inputRef} type="file" multiple accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={event => { addFiles(event.target.files); event.target.value = '' }} />
    </div>
  )

  return (
    <section className="panel client-tab-section" aria-labelledby="client-files-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="client-files-title">Files</h2>
          <p>{words.intro}</p>
        </div>
        <div className="client-tab-toolbar client-file-toolbar">
          <Action variant="secondary" aria-label="Refresh files" title="Refresh files" onClick={resource.reload} disabled={resource.loading}>
            <RefreshCw size={15} aria-hidden="true" />
          </Action>
          {canUpload && (
            <Action onClick={() => inputRef.current?.click()}>
              <Upload size={16} aria-hidden="true" />
              Upload files
            </Action>
          )}
        </div>
      </header>

      {flash && (
        <p className="client-inline-flash client-file-flash" role="status">
          <CheckCircle2 size={16} aria-hidden="true" />{flash}
        </p>
      )}
      <ErrorNotice error={resource.error ? clientFileError(resource.error) : null} retry={resource.reload} />
      <ErrorNotice error={actionError} />

      {resource.data && !storageReady && canChange && (
        <p className="client-inline-warning">File storage isn’t set up for your workspace yet, so files can’t be uploaded. Ask your workspace owner.</p>
      )}
      {resource.data && archived && <p className="client-inline-warning">This {words.noun} is archived, so files can be opened but not changed.</p>}

      {queue.length > 0 && (
        <ul className="client-file-queue" aria-label="Uploads">
          {queue.map(item => (
            <li key={item.id} className={item.status === 'failed' ? 'is-failed' : undefined}>
              <FileIcon extension={fileExtension(item.file.name)} />
              <div className="client-file-main">
                <strong className="client-file-name">{item.file.name}</strong>
                {item.status === 'failed' ? (
                  <span className="client-file-error" role="alert"><AlertTriangle size={14} aria-hidden="true" />{item.error?.message || 'The upload failed.'}</span>
                ) : (
                  <>
                    <span className="client-file-meta">{item.status === 'waiting' ? 'Waiting…' : `Uploading… ${item.progress}%`}</span>
                    <span className="client-file-progress" role="progressbar" aria-label={`Uploading ${item.file.name}`}
                      aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.progress}>
                      <span style={{ width: `${item.status === 'waiting' ? 0 : Math.max(item.progress, 4)}%` }} />
                    </span>
                  </>
                )}
              </div>
              {item.status === 'failed' && (
                <div className="client-file-actions">
                  {item.retry && (!item.error?.status || item.error.status >= 500 || item.error.status === 429) && (
                    <Action variant="secondary" size="sm" onClick={() => retry(item.id)}>Try again</Action>
                  )}
                  <Action variant="icon-button" aria-label={`Dismiss ${item.file.name}`} title="Dismiss" onClick={() => dismiss(item.id)}>
                    <X size={16} aria-hidden="true" />
                  </Action>
                </div>
              )}
              {item.status === 'uploading' && <LoaderCircle size={16} aria-hidden="true" className="client-spin client-file-spinner" />}
            </li>
          ))}
        </ul>
      )}
      {uploading && <p className="client-form-note">Keep this page open until the uploads finish.</p>}

      {resource.loading && !resource.data ? (
        <ListSkeleton label="Loading files…" variant="list" />
      ) : resource.data && (
        <>
          {files.length > 0 && dropZone}
          {files.length ? (
            <ul className="client-file-list" aria-label={owner === 'supplier' ? 'Supplier files' : 'Client files'}>
              {files.map(file => {
                const pending = pendingStates[file.state]
                const busy = busyId === file.id
                return (
                  <li key={file.id} className={pending ? 'is-pending' : undefined}>
                    <FileIcon extension={file.extension} />
                    <div className="client-file-main">
                      <strong className="client-file-name">{file.name}</strong>
                      <span className="client-file-meta">
                        {typeName(file.extension)} · {formatBytes(file.size)} · Added {dateLabel(file.createdAt)}
                      </span>
                      {pending && <span><Badge tone={file.state === 'delete_unknown' ? 'warning' : 'default'}>{pending}</Badge></span>}
                    </div>
                    <div className="client-file-actions">
                      {file.state === 'ready' && (
                        <Action variant="secondary" size="sm" disabled={busy} onClick={() => openFile(file)} aria-label={`Open ${file.name}`} title="Opens in a new tab">
                          <ExternalLink size={15} aria-hidden="true" />
                          <span className="client-file-action-label">Open</span>
                        </Action>
                      )}
                      {canRename && file.state === 'ready' && (
                        <Action variant="icon-button" disabled={busy} aria-label={`Rename ${file.name}`} title="Rename" onClick={() => setRenaming(file)}>
                          <Pencil size={16} aria-hidden="true" />
                        </Action>
                      )}
                      {canRemove && (file.state === 'ready' || file.state === 'delete_unknown') && (
                        <Action variant="icon-button" className="client-file-delete" disabled={busy}
                          aria-label={`${file.state === 'ready' ? 'Delete' : 'Finish deleting'} ${file.name}`}
                          title={file.state === 'ready' ? 'Delete' : 'Finish deleting'} onClick={() => remove(file)}>
                          <Trash2 size={16} aria-hidden="true" />
                        </Action>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : canUpload ? (
            dropZone
          ) : (
            <Empty title="No files yet" icon={<FileImage size={24} aria-hidden="true" />}>
              {canChange && !storageReady
                ? 'Files can be added once file storage is set up.'
                : words.empty}
            </Empty>
          )}
        </>
      )}

      {renaming && (
        <RenameFile
          path={path}
          file={renaming}
          close={() => setRenaming(null)}
          saved={name => {
            setRenaming(null)
            setFlash(`Renamed to “${name}”.`)
            resource.reload()
          }}
        />
      )}
    </section>
  )
}

// The type at the end stays the same, so only the part before it can change.
function RenameFile({ path, file, close, saved }) {
  const mutation = useMutation()
  const suffix = `.${file.name.split('.').at(-1)}`
  const [base, setBase] = useState(file.name.slice(0, -suffix.length))
  const [problem, setProblem] = useState('')
  const name = `${base.trim()}${suffix}`
  const locked = mutation.pending || mutation.uncertain

  async function submit(event) {
    event.preventDefault()
    if (!base.trim()) return setProblem('Enter a file name.')
    if (/[<>/\\]/.test(base)) return setProblem('Don’t use < > / or \\ in file names.')
    if (name === file.name) return close()
    const result = await mutation.run('patch', `${path}/${encodeURIComponent(file.id)}`, { name, expectedRevision: file.revision })
    if (result) saved(result.data?.file?.name || name)
  }

  return (
    <Dialog title="Rename file" size="sm" close={close} locked={locked} hasUnsavedChanges={name !== file.name}>
      <form onSubmit={submit} noValidate className="client-file-rename">
        <div className="client-file-rename-row">
          <Field
            label="File name"
            value={base}
            maxLength={200}
            autoFocus
            disabled={locked}
            error={problem}
            onChange={event => { setBase(event.target.value); setProblem('') }}
          />
          <span className="client-file-suffix" aria-hidden="true">{suffix}</span>
        </div>
        <p className="client-form-note">The file type ({suffix}) stays the same.</p>
        <ErrorNotice error={clientFileError(mutation.error)} />
        <div className="dialog-footer">
          <Action variant="secondary" onClick={close} disabled={locked}>Cancel</Action>
          <Action type="submit" disabled={locked}>{mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry same request' : 'Rename'}</Action>
        </div>
      </form>
    </Dialog>
  )
}
