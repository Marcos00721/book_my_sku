const HTML_TAG = /<\/?[a-z][^>]*>/i

export function hasHtml(value) {
  return HTML_TAG.test(value || '')
}

/** Preserve line breaks and literal characters when loading older plain-text notes. */
export function toEditorHtml(value = '') {
  if (!value || hasHtml(value)) return value || ''
  const escaped = value
    .replace(/&(?!(?:#\d+|#x[a-f\d]+|[a-z][a-z\d]+);)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r\n|\r|\n/g, '<br>')
  return `<p>${escaped}</p>`
}

export function hasRichTextContent(value) {
  // A divider, picture or table is content even without any text.
  if (/<(?:hr|img|table)\b/i.test(value || '')) return true
  return Boolean((value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|#0*160|#x0*a0);/gi, ' ')
    .trim())
}

export function richTextToPlainText(value = '') {
  const document = new DOMParser().parseFromString(value, 'text/html')
  document.querySelectorAll('script, style, iframe, object, svg, math').forEach(node => node.remove())
  document.querySelectorAll('br').forEach(node => node.replaceWith('\n'))
  document.querySelectorAll('p, li, blockquote, div').forEach(node => node.append('\n'))
  return document.body.textContent.trim()
}

/** Keep editor links and saved rich text on the same explicit protocol allowlist. */
export function isSafeRichTextUrl(value) {
  if (typeof value !== 'string' || Array.from(value).some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)) return false
  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(value)) return false
  try {
    const url = new URL(value)
    if (url.protocol === 'http:' || url.protocol === 'https:') return Boolean(url.hostname)
    return Boolean(url.pathname)
  } catch {
    return false
  }
}

/** Notes and business descriptions also support relative links. */
export function isSafeBusinessTextUrl(value) {
  if (typeof value !== 'string' || !value || /[\s\p{Cc}\p{Cf}\\]/u.test(value) || value.startsWith('//')) return false
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return /^(?:https?:\/\/|mailto:)/i.test(value) && isSafeRichTextUrl(value)
  }
  return true
}

/** Links the editor accepts: web, email, phone, or a relative link inside the app. */
export function isSafeLinkUrl(value) {
  return isSafeRichTextUrl(value) || isSafeBusinessTextUrl(value)
}

const EMBEDDED_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/]+={0,2}$/i

/**
 * Pictures are either embedded raster data or hosted on the web. Anything else
 * (SVG data, file:, blob:, cid: or relative paths) cannot be shown safely to
 * other people and is dropped.
 */
export function isSafeImageSrc(value) {
  if (typeof value !== 'string' || !value) return false
  if (value.startsWith('data:')) return EMBEDDED_IMAGE.test(value)
  return /^https?:\/\//i.test(value) && isSafeRichTextUrl(value)
}
