import { z } from 'zod'

export const NOTES_HTML_MAX_BYTES = 16384

export const notesHtmlSchema = z.string()
  .refine((value) => new TextEncoder().encode(value).length <= NOTES_HTML_MAX_BYTES,
    'Notes must fit within 16 KiB, including formatting.')
  .refine((value) => value.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\n\r\t]/g, '')),
    'Remove invalid characters from the notes.')
  .default('')

export const masterDescriptionSchema = z.string().trim().normalize('NFC')
  .max(500, 'Use 500 characters or fewer, including formatting.')
  .refine((value) => new TextEncoder().encode(value).length <= 2000,
    'Description must fit within 2,000 bytes, including formatting.')
  .refine((value) => value.isWellFormed() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value.replace(/\r\n|\n/g, '')),
    'Remove invalid characters from the description.')
