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
  if (/<hr\b/i.test(value || '')) return true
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
