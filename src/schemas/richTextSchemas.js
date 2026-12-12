import { z } from 'zod'

// Rich text has no length limit: long notes and embedded pictures are allowed.
export const notesHtmlSchema = z.string()
  .refine((value) => value.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\n\r\t]/g, '')),
    'Remove invalid characters from the notes.')
  .default('')

export const masterDescriptionSchema = z.string().trim().normalize('NFC')
  .max(500, 'Use 500 characters or fewer, including formatting.')
  .refine((value) => new TextEncoder().encode(value).length <= 2000, 'This description is too large to save.')
  .refine((value) => value.isWellFormed() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value.replace(/\r\n|\n/g, '')),
    'Remove invalid characters from the description.')
