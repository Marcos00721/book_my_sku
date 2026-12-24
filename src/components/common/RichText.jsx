import { createElement, useEffect, useMemo, useState } from 'react'
import { isSafeImageSrc, isSafeLinkUrl } from '../../utils/richText'
import '../../styles/note-pictures.css'

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 's', 'strike', 'del', 'u', 'mark', 'sub', 'sup',
  'ul', 'ol', 'li', 'code', 'pre', 'blockquote', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'div', 'span', 'hr', 'img',
  'table', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
])
const DESCRIPTION_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'a',
])
const HIDDEN_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math',
  'template', 'noscript', 'input', 'button', 'select', 'textarea',
])
const VOID_TAGS = new Set(['br', 'hr', 'col'])
// React warns about (and browsers move) text placed directly inside table structure.
const TABLE_STRUCTURE = new Set(['table', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr'])

const COLOR = /^(?:#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i
const LENGTH = /^\d{1,4}(?:\.\d+)?(?:px|pt|em|rem|%)$/
// Only these inline styles survive, each checked against a strict pattern.
const STYLE_RULES = {
  color: COLOR,
  backgroundColor: COLOR,
  fontSize: LENGTH,
  textAlign: /^(?:left|center|right|justify)$/,
  width: LENGTH,
  minWidth: LENGTH,
}
const COUNT = /^\d{1,3}$/
const PIXELS = /^\d{1,5}$/

function safeStyle(node) {
  const style = {}
  for (const [property, pattern] of Object.entries(STYLE_RULES)) {
    const value = node.style?.[property]?.trim()
    if (value && pattern.test(value)) style[property] = value
  }
  return Object.keys(style).length ? style : undefined
}

// A picture kept as a private client file: fetched through the store, never by a saved address.
function FilePicture({ fileId, pictures, width, alt, align }) {
  const [shown, setShown] = useState({ fileId: null, src: '', failed: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    pictures.resolve(fileId, { retry: attempt > 0 })
      .then((src) => { if (!cancelled) setShown({ fileId, src, failed: false }) })
      .catch(() => { if (!cancelled) setShown({ fileId, src: '', failed: true }) })
    return () => { cancelled = true }
  }, [fileId, pictures, attempt])
  const current = shown.fileId === fileId ? shown : { src: '', failed: false }
  if (current.failed) {
    return createElement('span', { className: 'rich-text-picture-missing', role: 'note' },
      'This picture couldn’t be shown right now. ',
      createElement('button', { type: 'button', className: 'app-link', onClick: () => setAttempt((value) => value + 1) }, 'Try again'))
  }
  if (!current.src) return createElement('span', { className: 'rich-text-picture-loading', 'aria-label': 'Loading picture' })
  return createElement('img', {
    src: current.src, alt: alt || '', width, 'data-align': align, decoding: 'async',
  })
}

function renderImage(node, key, options = {}) {
  const fileId = node.dataset.clientFileId || ''
  if (fileId) {
    if (!options.pictures || !/^[a-f0-9]{24}$/.test(fileId)) return null
    const width = node.getAttribute('width')
    const align = node.dataset.align
    return createElement(FilePicture, {
      key, fileId, pictures: options.pictures,
      alt: node.getAttribute('alt') || '',
      width: PIXELS.test(width || '') ? Number(width) : undefined,
      align: ['left', 'center', 'right'].includes(align) ? align : undefined,
    })
  }
  const src = node.getAttribute('src') || ''
  if (!isSafeImageSrc(src)) return null
  const width = node.getAttribute('width')
  const align = node.dataset.align
  return createElement('img', {
    key,
    src,
    alt: node.getAttribute('alt') || '',
    title: node.getAttribute('title') || undefined,
    width: PIXELS.test(width || '') ? Number(width) : undefined,
    'data-align': ['left', 'center', 'right'].includes(align) ? align : undefined,
    loading: 'lazy',
    decoding: 'async',
    referrerPolicy: 'no-referrer',
  })
}

function renderTaskItem(node, key, options) {
  const checked = node.dataset.checked === 'true'
  const body = Array.from(node.children).find((child) => child.localName === 'div') || node
  return createElement('li', { key, className: 'rich-text-task', 'data-checked': String(checked) },
    createElement('input', { type: 'checkbox', checked, disabled: true, readOnly: true, 'aria-label': checked ? 'Done' : 'Not done' }),
    createElement('div', null, Array.from(body.childNodes, (child, index) => renderNode(child, index, 'div', options))))
}

function renderNode(node, key, parentTag = '', options = { allowed: ALLOWED_TAGS, allowStyle: true }) {
  if (node.nodeType === 3) return TABLE_STRUCTURE.has(parentTag) && !node.textContent.trim() ? null : node.textContent
  if (node.nodeType !== 1) return null
  const tag = node.localName
  if (HIDDEN_TAGS.has(tag)) return null
  if (tag === 'img') return options.allowed.has('img') ? renderImage(node, key, options) : null
  if (tag === 'li' && node.dataset.type === 'taskItem') return renderTaskItem(node, key, options)
  const children = Array.from(node.childNodes, (child, index) => renderNode(child, index, tag, options))
  if (tag === 'a') {
    const href = node.getAttribute('href') || ''
    if (isSafeLinkUrl(href)) {
      return createElement('a', { key, href, title: node.getAttribute('title') || undefined, className: 'app-link', target: '_blank', rel: 'noopener noreferrer' }, children)
    }
    return children
  }
  if (!options.allowed.has(tag)) return children
  const props = { key, style: options.allowStyle ? safeStyle(node) : undefined }
  if (tag === 'ol' && /^\d+$/.test(node.getAttribute('start') || '')) {
    props.start = Number(node.getAttribute('start'))
  }
  if (tag === 'ul' && node.dataset.type === 'taskList') props.className = 'rich-text-tasks'
  if (tag === 'td' || tag === 'th') {
    if (COUNT.test(node.getAttribute('colspan') || '')) props.colSpan = Number(node.getAttribute('colspan'))
    if (COUNT.test(node.getAttribute('rowspan') || '')) props.rowSpan = Number(node.getAttribute('rowspan'))
  }
  if (VOID_TAGS.has(tag)) return createElement(tag, props)
  if (tag === 'table') {
    // Wide tables scroll inside their own box instead of stretching the page.
    return createElement('div', { key, className: 'rich-text-table' }, createElement(tag, { ...props, key: undefined }, children))
  }
  return createElement(tag, props, children)
}

/**
 * Render only supported formatting, without injecting stored HTML into the page.
 * `pictures` (useNoteImages) shows pictures saved as client files.
 */
export function RichText({ value = '', className = '', profile, pictures }) {
  const content = useMemo(() => {
    const options = profile === 'description'
      ? { allowed: DESCRIPTION_TAGS, allowStyle: false }
      : { allowed: ALLOWED_TAGS, allowStyle: true, pictures }
    const document = new DOMParser().parseFromString(value || '', 'text/html')
    return Array.from(document.body.childNodes, (node, index) => renderNode(node, index, 'body', options))
  }, [value, profile, pictures])

  return <div className={`rich-text ${className}`.trim()}>{content}</div>
}
