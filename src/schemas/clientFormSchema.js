import { z } from 'zod'
import { hasRichTextContent, toEditorHtml } from '../utils/richText'
import { notesHtmlSchema } from './richTextSchemas'
import { textField, websiteField } from './fieldSchemas'

export const clientFormSchema = z.object({
  name: textField(160, 'Name is required'),
  accountLabel: textField(120).default(''),
  website: websiteField(),
  industryId: z.string().default(''),
  notesHtml: notesHtmlSchema,
})

/** Map a Client record into RHF default values. */
export function clientToFormValues(client) {
  return {
    name: client?.name || '',
    accountLabel: client?.accountLabel || '',
    website: client?.website || '',
    industryId: client?.industryId || '',
    notesHtml: toEditorHtml(client?.notesHtml || ''),
  }
}

/**
 * Build create/patch body. For edit, only dirty (and actually changed) fields.
 * Patch always needs `expectedVersion`.
 */
export function buildClientPayload(values, { client, dirtyFields } = {}) {
  const next = {
    name: values.name.trim(),
    website: values.website.trim() || null,
    accountLabel: values.accountLabel.trim() || null,
    industryId: values.industryId || null,
    notesHtml: hasRichTextContent(values.notesHtml) ? values.notesHtml : '',
  }

  if (!client) {
    return Object.fromEntries(
      Object.entries(next).filter(([key, value]) => value != null && (key !== 'notesHtml' || value !== '')),
    )
  }

  const keys = dirtyFields
    ? Object.keys(dirtyFields).filter((key) => key in next)
    : Object.keys(next)

  const payload = {}
  for (const key of keys) {
    const previous = key === 'notesHtml' ? toEditorHtml(client.notesHtml || '') : client[key] ?? null
    if (next[key] !== previous) payload[key] = next[key]
  }
  return payload
}
