import { useState } from 'react'
import { useWatch } from 'react-hook-form'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { leadReopenSchema } from '../../schemas/leadFormSchema'
import { leadReopenReasons } from '../../services/leads'
import { readData } from '../../services/workspace'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { Action, Dialog, ErrorNotice, SaveFooter } from '../workspace/Elements'

/**
 * Brings a closed lead back to New. The server takes the reopen on its own (no other
 * change in the same save) and keeps the original close in the lead's history.
 * `saved(message)` reloads the lead page; the message is set when someone else got there first.
 */
export function LeadReopen({ path, lead, close, saved }) {
  const workspace = useWorkspace()
  const [revision, setRevision] = useState(lead.revision)
  const [latest, setLatest] = useState({ loading: false, error: null })
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const form = useAppForm(leadReopenSchema, { defaultValues: { reason: '' } })
  const reason = useWatch({ control: form.control, name: 'reason' })
  const conflict = mutation.error?.status === 409

  // Someone else changed the lead: read it again, and stop if it is no longer closed.
  async function loadLatest() {
    setLatest({ loading: true, error: null })
    try {
      const current = await readData(path)
      if (current.stage !== 'closed') {
        saved('This lead was changed by someone else and is no longer closed. Latest details loaded.')
        return
      }
      setRevision(current.revision)
      mutation.reset()
      setLatest({ loading: false, error: null })
    } catch (error) {
      setLatest({ loading: false, error })
    }
  }

  async function submit(values) {
    if (mutation.uncertain) {
      if (await mutation.run()) saved()
      return
    }
    if (conflict || !workspace.writesAllowed) return
    if (await mutation.run('patch', path, { expectedRevision: revision, transition: { action: 'reopen', reason: values.reason } })) saved()
  }

  return (
    <Dialog title="Reopen lead" size="md" className="lead-small-dialog" close={close} locked={locked} hasUnsavedChanges={form.formState.isDirty || mutation.uncertain}
      description="The lead goes back to New so the team can pick it up again. The workspace owner is told it was reopened.">
      <AppFormProvider form={form} onSubmit={submit} animated={false} className="lead-form">
        {lead.closeReason && <p className="muted">It was closed because: <span>{lead.closeReason}</span></p>}
        <FormTextField name="reason" label="Reason for reopening" required maxLength={500} disabled={locked}
          hint="Saved in the lead’s history." />
        <div className="lead-reason-chips" role="group" aria-label="Common reasons">
          {leadReopenReasons.map(item => (
            <button key={item} type="button" className="lead-reason-chip" disabled={locked} aria-pressed={reason === item}
              onClick={() => form.setValue('reason', item, { shouldDirty: true, shouldValidate: true })}>
              {item}
            </button>
          ))}
        </div>
        {conflict && (
          <section className="notice lead-conflict" aria-label="Lead changed">
            <p>Someone else changed this lead. Load the latest version, then reopen it again if it is still closed.</p>
            <ErrorNotice error={latest.error} retry={loadLatest} />
            <Action variant="secondary" disabled={latest.loading} onClick={loadLatest}>
              {latest.loading ? 'Loading…' : 'Load latest version'}
            </Action>
          </section>
        )}
        <SaveFooter mutation={mutation} close={close} label="Reopen lead" clearable={false} arrow={false}
          disabled={!mutation.uncertain && (conflict || !workspace.writesAllowed)} />
      </AppFormProvider>
    </Dialog>
  )
}
