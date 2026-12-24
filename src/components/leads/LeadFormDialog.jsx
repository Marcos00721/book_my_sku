import { Fragment } from 'react'
import { useFormContext } from 'react-hook-form'
import { Building, ChevronDown, Flag, Megaphone, UserRound } from 'lucide-react'
import { Badge } from '../common/Badge'
import { AppFormProvider } from '../forms/AppFormProvider'
import { Dialog } from '../workspace/Elements'
import { leadFieldLabel, leadStages } from '../../services/leads'
import { LeadCaptureFields, LeadFormSection, LeadNotesField } from './LeadCaptureFields'
import '../../styles/leads.css'

/**
 * The Add lead and Edit lead dialog. The main column holds what the customer told us and the
 * team's notes; the side column holds what the team decides (owner, source, stage, client).
 * Header and footer stay in view while the body scrolls, so Save is always reachable.
 */
export function LeadFormDialog({
  title, description, stage = 'new', form, onSubmit, close, locked,
  hasUnsavedChanges, captureDisabled, notesDisabled = false, contactHints, owner, source, stageChange,
  clientPicker, clientOpen = false, onClientOpenChange,
  clientHint = 'Link an existing client, or add one now. You can also pick it when you create the project.',
  clientLabel = 'Optional', notices, feedback, footer, conflict, note,
}) {
  // A save that met someone else's change shows only the review, in a smaller dialog. The
  // fields stay in the form (hidden), so nothing typed is lost.
  return (
    <Dialog size="xl" className={`lead-create-dialog${conflict ? ' lead-create-dialog--conflict' : ''}`} title={title} description={description}
      headerAction={!conflict && <Badge tone={leadStages[stage]?.tone} className="lead-create-stage">{leadStages[stage]?.label || 'Unknown'}</Badge>}
      close={close} locked={locked} hasUnsavedChanges={hasUnsavedChanges}>
      <AppFormProvider form={form} onSubmit={onSubmit} animated={false} className="lead-create-form">
        <div className="lead-create-body" hidden={Boolean(conflict)}>
          <div className="lead-create-main">
            {notices}
            <LeadCaptureFields disabled={captureDisabled} contactHints={contactHints} />
            <LeadNotesField disabled={notesDisabled} />
            {feedback}
          </div>
          <aside className="lead-create-sidebar" aria-label="Lead setup">
            <LeadFormSection as="section" icon={UserRound} title="Owner" description="Who follows up with the customer.">
              {owner}
            </LeadFormSection>
            {source && (
              <LeadFormSection as="section" icon={Megaphone} title="Source" description="Where this lead came from.">
                {source}
              </LeadFormSection>
            )}
            {stageChange && (
              <LeadFormSection as="section" icon={Flag} title="Stage" description="Move the lead forward, back, or close it.">
                {stageChange}
              </LeadFormSection>
            )}
            {clientPicker && (
              <details className="lead-create-client" open={clientOpen}
                onToggle={event => onClientOpenChange?.(event.currentTarget.open)}>
                <summary>
                  <Building size={17} className="lead-create-client-icon" aria-hidden="true" />
                  <span className="lead-create-client-title">Client & contact<small>{clientLabel}</small></span>
                  <ChevronDown size={16} className="lead-create-client-chevron" aria-hidden="true" />
                </summary>
                <div className="lead-create-client-body">
                  <p className="lead-create-help">{clientHint}</p>
                  {clientPicker}
                </div>
              </details>
            )}
          </aside>
        </div>
        {conflict && <div className="lead-create-conflict">{conflict}</div>}
        <footer className="lead-create-footer">
          {!conflict && <LeadFormErrors note={note} />}
          <div className="lead-create-actions">{footer}</div>
        </footer>
      </AppFormProvider>
    </Dialog>
  )
}

export function RequiredFieldsNote() {
  return <p className="lead-create-required">Fields marked <span className="required-mark" aria-hidden="true" /><span className="sr-only">with an asterisk</span> are required.</p>
}

// After a failed save, name the fields to fix in place of the footer note. Some may be
// scrolled out of view or sit in the side column, so each name moves focus to its field.
function LeadFormErrors({ note }) {
  const { formState } = useFormContext()
  const fields = Object.keys(formState.errors)
  if (!formState.submitCount || !fields.length) {
    return typeof note === 'string' ? <p className="lead-create-required">{note}</p> : note || null
  }
  function focus(event, field) {
    const root = event.currentTarget.closest('form')
    const target = root?.querySelector(`[name="${field}"]:not([type="hidden"])`)
      || root?.querySelector(`[aria-label="${leadFieldLabel(field)}"]`)
    target?.focus()
  }
  return (
    <p className="lead-form-errors" role="alert">
      {`Fix ${fields.length} ${fields.length === 1 ? 'field' : 'fields'}: `}
      {fields.map((field, index) => (
        <Fragment key={field}>
          {index > 0 && ', '}
          <button type="button" className="lead-form-error-link" onClick={event => focus(event, field)}>
            {leadFieldLabel(field)}
          </button>
        </Fragment>
      ))}
      .
    </p>
  )
}
