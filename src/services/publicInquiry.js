// The public lead form: what a customer sends through a workspace's private link.
// No sign-in; the link itself says which workspace gets the lead.
import { z } from 'zod'
import { headerlessApi } from './api'
import { isValidInternationalPhone } from '../utils/phone'

// The server's link format, so a broken link is caught before anyone fills in the form.
export const isInquiryFormToken = token => /^v1\.[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(token)

// `key` stays the same when the same details are sent again, so a retry never makes a second lead.
export function sendInquiry(token, payload, key) {
  return headerlessApi.post(`/public/inquiry-forms/${encodeURIComponent(token)}/submissions`, payload, { idempotencyKey: key })
}

// The server refuses invisible and control characters. Text pasted from other apps often
// has them, so they are removed instead of showing the customer an error.
const clean = value => value.replace(/\t/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
const cleanMessage = value => value.replace(/\r\n?/g, '\n').split('\n').map(clean).join('\n').trim()
const text = (limit, missing) => z.string().transform(clean)
  .pipe(z.string().trim().min(1, missing).max(limit, `Use no more than ${limit} characters.`))

const escapeHtml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// The server keeps the request as simple HTML: one paragraph per block of text, line breaks kept.
export function messageToHtml(message) {
  return message.split(/\n\s*\n/).map(block => block.trim()).filter(Boolean)
    .map(block => `<p>${block.split('\n').map(escapeHtml).join('<br>')}</p>`).join('')
}
export const MESSAGE_HTML_LIMIT = 2000

export const publicLeadSchema = z.object({
  companyName: text(160, 'Enter your company name.'),
  contactName: text(160, 'Enter your name.'),
  email: text(254, 'Enter your email address.').pipe(z.email('Enter a valid email address, like name@company.com.')),
  phone: z.string().trim().max(40, 'Use no more than 40 characters.')
    .refine(value => !value || isValidInternationalPhone(value), 'Enter a valid phone number, with the country code if you’re outside the US.'),
  requestedInHandsDate: z.union([z.literal(''), z.iso.date('Enter a valid date.')]),
  message: z.string().transform(cleanMessage)
    .pipe(z.string().min(1, 'Tell us what you need.'))
    .refine(value => messageToHtml(value).length <= MESSAGE_HTML_LIMIT, 'Please shorten your message a little.'),
})

// What the server accepts: optional fields are left out when empty.
export function inquiryPayload(values) {
  const payload = {
    companyName: values.companyName,
    contactName: values.contactName,
    email: values.email,
    requirement: messageToHtml(values.message),
  }
  if (values.phone) payload.phone = values.phone
  if (values.requestedInHandsDate) payload.requestedInHandsDate = values.requestedInHandsDate
  return payload
}

// Plain words for the customer. The server never says why a form is closed, on purpose.
export function sendProblem(error) {
  if (error?.status === 429) return 'Too many requests were sent from your network. Please wait a minute and try again.'
  if (error?.status === 400 || error?.status === 413) return 'Some of your details weren’t accepted. Please check them and try again.'
  if (error?.status === 404 || error?.code === 'INQUIRY_PUBLIC_UNAVAILABLE') {
    return 'This form isn’t taking requests right now. Please contact the company directly.'
  }
  return 'Your request couldn’t be sent. Check your internet connection and try again.'
}
