// Client files: logos, artwork and documents kept on a client. Plain helpers, no React.
import { api, ApiError, postBytes } from './api'
import { queryPath, readData } from './workspace'

/** The largest file the server takes: 25 MB (25,000,000 bytes). */
export const MAX_CLIENT_FILE_BYTES = 25_000_000

// The server checks the exact type for each extension. Browsers guess types differently
// (Windows calls a CSV "application/vnd.ms-excel"), so the type always comes from the extension.
const CONTENT_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain',
  csv: 'text/csv',
  // Supplier files only, and only when the server lists PDF as available.
  pdf: 'application/pdf',
}

const TYPE_NAMES = {
  jpg: 'JPG', jpeg: 'JPG', png: 'PNG', webp: 'WebP', gif: 'GIF', txt: 'TXT', csv: 'CSV',
  ai: 'AI', psd: 'PSD', eps: 'EPS', pdf: 'PDF', doc: 'DOC', docx: 'DOCX', xls: 'XLS', xlsx: 'XLSX',
  dst: 'DST', emb: 'EMB', pes: 'PES', pof: 'POF', pxf: 'PXF',
}

export function fileExtension(name) {
  const parts = String(name || '').split('.')
  return parts.length > 1 ? parts.at(-1).toLowerCase() : ''
}

export function typeName(extension) {
  return TYPE_NAMES[extension] || extension.toUpperCase()
}

export function isImageFile(extension) {
  return ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(extension)
}

/** "1.2 MB", "840 KB". Decimal units, like the 25 MB limit. */
export function formatBytes(size) {
  if (!Number.isFinite(size)) return ''
  if (size >= 1_000_000) return `${(size / 1_000_000).toFixed(size >= 10_000_000 ? 0 : 1)} MB`
  if (size >= 1_000) return `${Math.round(size / 1_000)} KB`
  return `${size} B`
}

/**
 * The types the server takes now, and the ones it lists but cannot check yet.
 * `formats` comes from the file list; before it loads, the known image and text types are assumed.
 */
export function fileTypes(formats) {
  const list = Array.isArray(formats) && formats.length
    ? formats
    : Object.keys(CONTENT_TYPES).map(extension => ({ extension, availability: 'available' }))
  const available = list.filter(item => item.availability === 'available' && CONTENT_TYPES[item.extension]).map(item => item.extension)
  const unavailable = list.filter(item => !available.includes(item.extension)).map(item => item.extension)
  return { available, unavailable }
}

/** Every file of a client, with the server's list of types and whether storage is set up. */
export async function readClientFiles(path, options) {
  const items = []
  let after
  let first = null
  for (let page = 0; page < 20; page += 1) {
    const data = await readData(queryPath(path, { limit: 50, after }), options)
    first ??= data
    items.push(...(data.items || []))
    if (!data.next) break
    after = data.next
  }
  return { items, formats: first?.formats || [], storageAvailability: first?.storageAvailability || 'unavailable' }
}

/** Why a file can't be uploaded, before sending it. Empty when it can. */
export function fileProblem(file, available) {
  const extension = fileExtension(file.name)
  if (!extension) return 'This file has no type at the end of its name (like .png).'
  if (!available.includes(extension)) {
    return CONTENT_TYPES[extension] || TYPE_NAMES[extension]
      ? `${typeName(extension)} files can’t be uploaded yet.`
      : `${typeName(extension)} files aren’t supported.`
  }
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_CLIENT_FILE_BYTES) return `This file is ${formatBytes(file.size)}. The limit is 25 MB.`
  return ''
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
}

/**
 * Upload one file. `key` is the upload's own UUID: retrying with the same key and file
 * returns the first upload instead of adding the file twice.
 * Returns `{ file, currentState }`; the state is "uploading" while another try is still running.
 */
export async function uploadClientFile(path, file, { key, signal, onProgress } = {}) {
  const extension = fileExtension(file.name)
  const bytes = await file.arrayBuffer()
  const sha256 = await sha256Hex(bytes)
  const response = await postBytes(path, bytes, {
    idempotencyKey: key,
    signal,
    onProgress,
    headers: {
      'Content-Type': CONTENT_TYPES[extension],
      'X-File-Name': encodeURIComponent(file.name),
      'X-File-Size': String(file.size),
      'X-File-SHA256': sha256,
    },
  })
  return response.body?.data
}

/** A private link to a file. The server makes one on request; it works for five minutes. */
export async function clientFileLink(path, fileId) {
  const access = await readData(`${path}/${encodeURIComponent(fileId)}/access`)
  let url
  try {
    url = new URL(access.url)
  } catch {
    url = null
  }
  const local = url && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  if (!url || (url.protocol !== 'https:' && !local)) {
    throw new ApiError('The file link could not be checked. Try again.', { code: 'INVALID_DOWNLOAD_URL' })
  }
  return url.href
}

/**
 * Open a file in a new tab, so the app stays open. The tab opens straight away (browsers
 * block tabs opened after waiting), shows nothing, then goes to the link once it arrives.
 */
export async function openClientFile(path, fileId) {
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null
  try {
    const href = await clientFileLink(path, fileId)
    if (tab) {
      tab.location.href = href
      return
    }
    // Pop-ups blocked: try a plain link instead.
    const link = document.createElement('a')
    link.href = href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    document.body.append(link)
    link.click()
    link.remove()
  } catch (error) {
    tab?.close()
    throw error
  }
}

/** Delete with a fixed key, so a delete that didn't finish can be completed with the same request. */
export async function deleteClientFile(path, file, key) {
  const result = await api.delete(`${path}/${encodeURIComponent(file.id)}`, { expectedRevision: file.revision }, { idempotencyKey: key })
  return result?.data
}

const errorText = {
  CLIENT_FILE_FORMAT_UNAVAILABLE: 'This type of file can’t be uploaded yet.',
  CLIENT_FILE_FORMAT_UNSUPPORTED: 'This type of file isn’t supported.',
  CLIENT_FILE_CONTENT_INVALID: 'This file looks damaged, or its contents don’t match its type. Save it again and retry.',
  CLIENT_FILE_ACTIVE_CONTENT_REJECTED: 'This CSV has cells starting with =, +, - or @, which spreadsheets can run as formulas. Remove those and try again.',
  CLIENT_FILE_INPUT_INVALID: 'This file name or size couldn’t be read. Rename the file and try again.',
  CLIENT_FILE_STORAGE_UNAVAILABLE: 'File storage isn’t set up for your workspace yet.',
  PROCESSOR_UNAVAILABLE: 'Images can’t be checked right now. Try again in a few minutes.',
  CLIENT_ARCHIVED: 'This client is archived, so its files can’t be changed.',
  CLIENT_FILE_STATE_CHANGED: 'Someone else changed this file. The list has been refreshed.',
  CLIENT_FILE_RETAINED: 'This file is used in the client’s notes or on a sent quote or invoice, so it has to stay. If it’s a picture in the notes, remove it there and save first.',
  CLIENT_FILE_EXTENSION_IMMUTABLE: 'Keep the same file type at the end of the name.',
  CLIENT_FILE_NOT_READY: 'This file is still being saved. Try again in a moment.',
  CLIENT_FILE_NOT_FOUND: 'This file was removed. The list has been refreshed.',
  IDEMPOTENCY_CONFLICT: 'This change was already sent with different details. Refresh and try again.',
  PAYLOAD_TOO_LARGE: 'This file is larger than 25 MB.',
  SUPPLIER_ARCHIVED: 'This supplier is archived, so its files can’t be changed.',
  SUPPLIER_FILE_RETAINED: 'This file is attached to a sent purchase order, so it has to stay.',
  SUPPLIER_PDF_CONTENT_INVALID: 'This PDF couldn’t be checked. It may be damaged or protected. Save it again (for example “Print to PDF”) and retry.',
  SUPPLIER_PDF_PROFILE_UNSUPPORTED: 'This PDF has scripts, forms or attachments inside, which aren’t allowed. Save it again as a plain PDF and retry.',
  SUPPLIER_PDF_VALIDATOR_UNAVAILABLE: 'PDFs can’t be checked right now. Try again in a few minutes.',
}

/** The server's file errors in plain words, keeping the support reference. */
export function clientFileError(error) {
  if (!error) return null
  // Supplier files use the same codes with a SUPPLIER_ prefix.
  const code = errorText[error.code] ? error.code : String(error.code || '').replace(/^SUPPLIER_FILE_/, 'CLIENT_FILE_')
  const message = errorText[code] || (error.status === 413 ? errorText.PAYLOAD_TOO_LARGE : null)
  if (!message) return error
  // The plain sentence already says what to do, so a conflict doesn't add the general "reload" hint.
  return new ApiError(message, { status: error.status === 409 ? 0 : error.status, code: error.code, requestId: error.requestId })
}
