import { z } from 'zod'
import { leadFormSchema, plainTextField } from './leadFormSchema'
import { hasRichTextContent } from '../utils/richText'

export const projectFormSchema = z.object({
  name: plainTextField(160, 'Enter a project name.'),
  brief: z.string().transform(value => hasRichTextContent(value) ? value : '')
    .pipe(z.union([z.literal(''), leadFormSchema.shape.requirement])),
  requestedInHandsDate: leadFormSchema.shape.requestedInHandsDate,
  clientId: z.string().regex(/^[a-f0-9]{24}$/i, 'Choose a client.'),
})
