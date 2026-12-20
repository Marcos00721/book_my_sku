import { useId } from 'react'
import { useWatch } from 'react-hook-form'
import { FileText, NotebookPen, UsersRound } from 'lucide-react'
import { FormTextField } from '../forms/FormTextField'
import { FormPhoneField } from '../forms/FormPhoneField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { LEAD_REQUIREMENT_LIMIT, requirementSize } from '../../schemas/leadFormSchema'
import { todayIsoDate } from '../../utils/format'

/**
 * A titled group of lead form fields. As a fieldset it can lock all of its fields at once
 * (while saving, or when a qualified lead's details are locked).
 */
export function LeadFormSection({ as = 'fieldset', icon: Icon, title, description, disabled, className = '', children }) {
  const headingId = useId()
  const Element = as
  return (
    <Element className={`lead-form-section ${className}`.trim()} aria-labelledby={headingId}
      {...(as === 'fieldset' ? { disabled } : {})}>
      <header className="lead-form-section-heading">
        {Icon && <span className="lead-form-section-icon"><Icon size={16} aria-hidden="true" /></span>}
        <div>
          <h3 id={headingId}>{title}</h3>
          {description && <p>{description}</p>}
        </div>
      </header>
      <div className="lead-form-section-body">{children}</div>
    </Element>
  )
}

/**
 * Notes only the team sees. They stay editable when the customer's details are locked,
 * so a closed or converted lead can still get a note.
 */
export function LeadNotesField({ disabled = false }) {
  return (
    <LeadFormSection icon={NotebookPen} title="Team notes" description="Only your team sees these. The customer never does." disabled={disabled}>
      <FormTextEditor name="notesHtml" label="Team notes" profile="description" rows={4} disabled={disabled}
        className="lead-notes-editor"
        placeholder="e.g. Prefers a call after 3pm. Budget is around $2,000."
        hint="Calls, follow-ups, budget, anything the next person should know." />
    </LeadFormSection>
  )
}

/** The details a lead captures: who is asking and what they need. Shared by Add and Edit. */
export function LeadCaptureFields({ disabled = false, contactHints }) {
  return (
    <>
      <LeadFormSection icon={UsersRound} title="Company & contact" description="Who is asking, and how to reach them." disabled={disabled}>
        {/* Autofill is off: staff type a customer's details here, not their own. */}
        <div className="lead-form-grid">
          <FormTextField name="companyName" label="Company name" required maxLength={160} autoComplete="off" placeholder="e.g. Acme Studio" />
          <FormTextField name="contactName" label="Contact name" required maxLength={160} autoComplete="off" placeholder="Full name" />
          <FormTextField name="email" label="Email address" type="email" required maxLength={254} autoComplete="off"
            autoCapitalize="none" spellCheck={false} placeholder="name@company.com" />
          <FormPhoneField name="phone" label="Phone" international autoComplete="off" placeholder="e.g. +1 415 555 0123" maxLength={40}
            hint="Optional. Add the country code if it is outside the US." />
        </div>
        {contactHints}
      </LeadFormSection>
      <LeadFormSection icon={FileText} title="What they need" description="The request, in the customer’s words." disabled={disabled}>
        <FormTextEditor name="requirement" label="Requirement" required profile="description" rows={6} disabled={disabled}
          className="lead-requirement-editor"
          placeholder="e.g. 250 tote bags with our logo, delivered to our Chicago office."
          hint="Products, quantities, logo or branding, and delivery." />
        <RequirementSpace />
        <InHandsDateField />
      </LeadFormSection>
    </>
  )
}

// Warns before the server limit is reached instead of failing on save.
function RequirementSpace() {
  const size = requirementSize(useWatch({ name: 'requirement' }))
  if (size < LEAD_REQUIREMENT_LIMIT * 0.8) return null
  const left = LEAD_REQUIREMENT_LIMIT - size
  return (
    <p className={`lead-requirement-space${left < 0 ? ' is-over' : ''}`} aria-live="polite">
      {left >= 0
        ? `${left.toLocaleString()} characters left. Formatting counts too.`
        : `${(-left).toLocaleString()} characters over the limit. Shorten the text to save.`}
    </p>
  )
}

// A past date is allowed (an older inquiry may be logged late), but it is pointed out.
function InHandsDateField() {
  const value = useWatch({ name: 'requestedInHandsDate' })
  const passed = /^\d{4}-\d{2}-\d{2}$/.test(value || '') && value < todayIsoDate()
  return (
    <FormTextField name="requestedInHandsDate" label="Requested in-hands date" type="date" className="lead-in-hands-field"
      hint={passed ? 'This date has already passed. Check it with the customer.' : 'Optional. When the customer needs the products.'} />
  )
}
