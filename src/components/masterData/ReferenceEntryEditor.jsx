import { useEffect, useRef, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { Info, TriangleAlert } from 'lucide-react'
import { useMutation } from '../../hooks/useMutation'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { referenceEntrySchema } from '../../schemas/referenceEntrySchema'
import { hasRichTextContent, toEditorHtml } from '../../utils/richText'
import { findActiveReference, loadReferenceEntries } from '../../services/referenceLists'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { useAppForm } from '../forms/useAppForm'
import { ConflictReview } from '../workspace/RecordTools'
import { Action, Dialog, ErrorNotice, SaveFooter } from '../workspace/Elements'

export function ReferenceEntryEditor({ base, entry, category, close, saved, onOpenExisting }) {
  const mutation = useMutation()
  const [revision, setRevision] = useState(entry.revision)
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState(null)
  const [existing, setExisting] = useState(null)
  const [lookup, setLookup] = useState('idle')
  const submittedLabel = useRef('')
  const locked = preparing || mutation.pending || mutation.uncertain
  const form = useAppForm(referenceEntrySchema, {
    defaultValues: {
      label: entry.label || '',
      description: toEditorHtml(entry.description || ''),
    },
  })
  const values = useWatch({ control: form.control })
  useDraftGuard(form.formState.isDirty)

  useEffect(() => {
    if (mutation.error?.code !== 'MASTER_DATA_DUPLICATE') {
      setExisting(null)
      setLookup('idle')
      return
    }
    let cancelled = false
    setLookup('loading')
    setExisting(null)
    findActiveReference(base, submittedLabel.current, { excludeId: entry.id })
      .then((match) => {
        if (cancelled) return
        setExisting(match)
        setLookup(match ? 'found' : 'missing')
      })
      .catch(() => {
        if (!cancelled) setLookup('failed')
      })
    return () => {
      cancelled = true
    }
  }, [base, entry.id, mutation.error])

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('label'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  useEffect(() => {
    for (const field of mutation.error?.fields || []) {
      if (['label', 'description'].includes(field.field) && field.message) {
        form.setError(field.field, { type: 'server', message: String(field.message) })
      }
    }
  }, [form, mutation.error])

  async function submit(values) {
    submittedLabel.current = values.label
    if (mutation.uncertain) {
      if (await mutation.run()) saved()
      return
    }
    let sortOrder
    setPrepareError(null)
    if (!entry.id) {
      setPreparing(true)
      try {
        const items = await loadReferenceEntries(base)
        sortOrder = items.length ? Math.min(10000, Math.max(...items.map((item) => item.sortOrder)) + 100) : 0
      } catch (error) {
        setPrepareError(error)
        return
      } finally {
        setPreparing(false)
      }
    }
    const result = await mutation.run(
      entry.id ? 'patch' : 'post',
      entry.id ? `${base}/${entry.id}` : base,
      {
        ...(entry.id ? { expectedRevision: revision } : {}),
        label: values.label,
        description: hasRichTextContent(values.description) ? values.description : null,
        ...(!entry.id ? { sortOrder } : {}),
      },
    )
    if (result) saved(result.data)
  }

  // The inline notice explains a duplicate name, so the footer skips its generic error toast for it.
  const duplicate = mutation.error?.code === 'MASTER_DATA_DUPLICATE'

  return (
    <Dialog
      title={`${entry.id ? 'Edit' : 'Create'} ${category.singular}`}
      description={entry.id
        ? `Update “${entry.label}” in your workspace’s ${category.label.toLowerCase()}.`
        : `Add ${category.article} ${category.singular} to your workspace’s reference list.`}
      className="reference-entry-dialog"
      locked={locked}
      close={close}
    >
      <AppFormProvider form={form} onSubmit={submit} animated={false} className="reference-entry-form">
        <div className="reference-entry-body">
          {entry.source && (
            <p className="reference-template-note">
              <Info size={16} aria-hidden="true" />
              <span>Template entry. Your changes apply only to this workspace.</span>
            </p>
          )}
          <fieldset disabled={locked} className="reference-entry-fields">
            <FormTextField
              name="label"
              label="Name"
              required
              maxLength={120}
              placeholder={category.example}
              autoComplete="off"
              hint="Use a clear name your team will recognize."
            />
            <FormTextEditor
              name="description"
              label="Description"
              profile="description"
              readOnly={locked}
              hint="Optional. Up to 500 characters, including formatting."
              placeholder={`Add context about this ${category.singular}…`}
            />
          </fieldset>
          {duplicate && (
            <div className="notice reference-duplicate-notice" role="status">
              <TriangleAlert size={18} aria-hidden="true" />
              <div className="reference-duplicate-notice-body">
                <p className="reference-duplicate-notice-title">This name is already in use</p>
                <p>An active entry in this list has the same name. Nothing was merged or replaced.</p>
                {lookup === 'loading' && <p>Looking up the existing entry…</p>}
                {lookup === 'failed' && <p>The existing entry could not be loaded. Search the active list to find it.</p>}
                {lookup === 'missing' && <p>No active entry with this exact name was returned. Refresh the list and try again.</p>}
                {existing && (
                  <Action type="button" variant="secondary" onClick={() => onOpenExisting?.(existing)}>
                    Open existing
                  </Action>
                )}
              </div>
            </div>
          )}
          <ConflictReview
            error={mutation.error}
            path={entry.id ? `${base}/${entry.id}` : null}
            values={values}
            onReview={(current) => setRevision(current.revision)}
          />
        </div>
        <ErrorNotice error={prepareError} />
        <SaveFooter
          mutation={{
            ...mutation,
            error: duplicate ? null : mutation.error,
            pending: mutation.pending || preparing,
          }}
          close={close}
          onClear={() => setPrepareError(null)}
          label={entry.id ? 'Save changes' : `Create ${category.singular}`}
        />
      </AppFormProvider>
    </Dialog>
  )
}
