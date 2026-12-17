import { useRef, useState } from 'react'
import { CircleCheck, Link2Off } from 'lucide-react'
import { useController, useFormContext } from 'react-hook-form'
import { useParams } from 'react-router-dom'
import { theme } from '@/crm-theme'
import { AuthLayout } from '../components/auth/AuthLayout'
import { AuthPageContent } from '../components/auth/AuthPageContent'
import { FieldFrame } from '../components/common/FieldFrame'
import { AppFormProvider } from '../components/forms/AppFormProvider'
import { FormPhoneField } from '../components/forms/FormPhoneField'
import { FormSubmitButton } from '../components/forms/FormSubmitButton'
import { FormTextField } from '../components/forms/FormTextField'
import { useAppForm } from '../components/forms/useAppForm'
import { inquiryPayload, isInquiryFormToken, publicLeadSchema, sendInquiry, sendProblem } from '../services/publicInquiry'
import { todayIsoDate } from '../utils/format'

const empty = { companyName: '', contactName: '', email: '', phone: '', requestedInHandsDate: '', message: '' }
const footer = 'Your details go only to the company that shared this link.'

/**
 * The public lead form behind a workspace's private intake link. Anyone with the link can
 * send a request; it shows up in that workspace's Leads. No sign-in.
 */
export function InquiryFormPage() {
  const { token = '' } = useParams()
  const [sent, setSent] = useState(null)
  const [problem, setProblem] = useState('')
  // The same details keep the same key, so sending again after a lost answer never makes two leads.
  const attempt = useRef(null)
  const form = useAppForm(publicLeadSchema, { defaultValues: empty })

  async function send(values) {
    setProblem('')
    const payload = inquiryPayload(values)
    const fingerprint = JSON.stringify(payload)
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() }
    try {
      await sendInquiry(token, payload, attempt.current.key)
      attempt.current = null
      setSent({ name: values.contactName, email: values.email })
    } catch (error) {
      setProblem(sendProblem(error))
    }
  }

  function sendAnother() {
    form.reset(empty)
    setSent(null)
  }

  if (!isInquiryFormToken(token)) {
    return <AuthLayout variant="login" footer={footer}>
      <AuthPageContent id="inquiry-title" eyebrow="Request a quote" title="This link doesn’t work"
        description="It may be incomplete or out of date. Please ask the company that sent it for a new link.">
        <Link2Off size={28} aria-hidden="true" className="text-text-muted" />
      </AuthPageContent>
    </AuthLayout>
  }

  if (sent) {
    return <AuthLayout variant="login" footer={footer}>
      <AuthPageContent id="inquiry-title" eyebrow="Request a quote" title="Thank you, your request was sent"
        description={`The team will get back to you at ${sent.email}.`}>
        <section role="status" className="space-y-sm rounded-card border border-border-subtle bg-surface-muted p-lg">
          <p className="flex items-center gap-sm text-sm font-semibold"><CircleCheck size={18} aria-hidden="true" className="text-success" />We got it, {sent.name}.</p>
          <p className="text-sm leading-relaxed text-text-muted">You don’t need to do anything else. If something changes, you can send another request.</p>
        </section>
        <button type="button" className="app-link mt-lg min-h-touch text-sm" onClick={sendAnother}>Send another request</button>
      </AuthPageContent>
    </AuthLayout>
  }

  return <AuthLayout variant="register" footer={footer}>
    <AuthPageContent id="inquiry-title" eyebrow="Request a quote" title="Tell us what you need"
      description="Share a few details and the team will get back to you.">
      <AppFormProvider form={form} onSubmit={send} animated={false} aria-labelledby="inquiry-title" className="space-y-lg">
        <FormTextField name="companyName" label="Company name" required maxLength={160} autoComplete="organization" />
        <FormTextField name="contactName" label="Your name" required maxLength={160} autoComplete="name" />
        <FormTextField name="email" label="Email address" type="email" required maxLength={254} autoComplete="email"
          autoCapitalize="none" spellCheck={false} placeholder="name@company.com" />
        <FormPhoneField name="phone" label="Phone" international autoComplete="tel" placeholder="e.g. +1 415 555 0123" maxLength={40}
          hint="Optional" />
        <FormTextField name="requestedInHandsDate" label="When do you need it?" type="date" min={todayIsoDate()}
          hint="Optional · The date you need the products in your hands." />
        <MessageField />
        {problem && <p role="alert" className="rounded-control border border-danger bg-danger-muted p-md text-sm">{problem}</p>}
        <FormSubmitButton pendingLabel="Sending…">Send request</FormSubmitButton>
      </AppFormProvider>
    </AuthPageContent>
  </AuthLayout>
}

// Plain text is easiest for customers; it is turned into simple paragraphs when sent.
function MessageField() {
  const { control, formState } = useFormContext()
  const { field, fieldState } = useController({ name: 'message', control })
  return <FieldFrame label="What do you need?" required error={fieldState.error?.message}
    hint="The products, how many, your logo or branding, and where they should be delivered.">
    {({ id, describedBy, invalid }) => <textarea {...field} id={id} rows={6} required disabled={formState.isSubmitting}
      aria-invalid={invalid} aria-describedby={describedBy}
      placeholder="e.g. 200 navy t-shirts with our logo on the front, delivered to our Chicago office."
      className={theme.cx(theme.input, invalid && theme.inputInvalid, 'h-auto resize-y px-md py-sm leading-relaxed')} />}
  </FieldFrame>
}
