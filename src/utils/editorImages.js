import { isSafeImageSrc } from './richText'

// Pictures are embedded in the saved HTML, so large photos and screenshots are
// scaled down first. Small PNG/JPEG/WebP files are kept byte-for-byte.
const MAX_SIDE = 1600
const KEEP_AS_IS_BYTES = 300 * 1024
const KEEP_AS_IS_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const QUALITY = 0.85

export function imageFilesFrom(dataTransfer) {
  if (!dataTransfer) return []
  const fromItems = Array.from(dataTransfer.items || [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean)
  if (fromItems.length) return fromItems
  return Array.from(dataTransfer.files || []).filter((file) => file.type.startsWith('image/'))
}

function readDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error || new Error('The image could not be read.'))
    reader.readAsDataURL(blob)
  })
}

async function loadImage(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('The image has no size.')
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

function canvasBlob(canvas, type) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY))
}

/**
 * Turn an image file into a `src` the editor can embed. GIFs keep their
 * animation; other formats are decoded, scaled to fit MAX_SIDE and re-encoded
 * as WebP (JPEG where the browser cannot encode WebP).
 */
export async function imageFileToSrc(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('Only image files can be added.')
  if (file.type === 'image/gif') return readDataUrl(file)

  const image = await loadImage(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  const keepable = scale === 1 && KEEP_AS_IS_TYPES.has(file.type)
  if (keepable && file.size <= KEEP_AS_IS_BYTES) return readDataUrl(file)

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)

  let blob = await canvasBlob(canvas, 'image/webp')
  if (blob?.type !== 'image/webp') {
    // JPEG has no transparency; paint white behind the picture instead of black.
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    blob = await canvasBlob(canvas, 'image/jpeg')
  }
  if (!blob) throw new Error('The image could not be processed.')
  if (keepable && blob.size >= file.size) return readDataUrl(file)
  return readDataUrl(blob)
}

const BLACK_OR_WHITE = /^(?:#0{3}(?:0{3})?|#f{3}(?:f{3})?|black|white|windowtext|rgba?\(\s*(?:0\s*,\s*0\s*,\s*0|255\s*,\s*255\s*,\s*255)\s*(?:,\s*1(?:\.0+)?\s*)?\))$/i
const NO_BACKGROUND = /^(?:transparent|initial|inherit|#f{3}(?:f{3})?|white|rgba?\(\s*255\s*,\s*255\s*,\s*255\s*(?:,\s*1(?:\.0+)?\s*)?\)|rgba\([^)]*,\s*0\s*\))$/i

function isBodyTextSize(value) {
  const match = /^(\d+(?:\.\d+)?)(pt|px)$/i.exec(value || '')
  if (!match) return false
  const px = Number(match[1]) * (match[2].toLowerCase() === 'pt' ? 4 / 3 : 1)
  return px >= 12 && px <= 16.5
}

/**
 * Tidy HTML copied from documents, mail and web pages before the editor reads
 * it. Formatting people chose (colours, highlights, headings, sizes) is kept;
 * document defaults are removed so pasted text follows the app's theme, and
 * pictures that only exist on the sender's computer are dropped.
 *
 * Returns the cleaned HTML and how many pictures could not be kept.
 */
export function cleanPastedHtml(html) {
  const document = new DOMParser().parseFromString(html, 'text/html')
  let droppedImages = 0
  document.querySelectorAll('img').forEach((image) => {
    if (isSafeImageSrc(image.getAttribute('src') || '')) return
    droppedImages += 1
    image.remove()
  })
  document.body.querySelectorAll('[style]').forEach((element) => {
    const { style } = element
    if (BLACK_OR_WHITE.test(style.color.trim())) style.removeProperty('color')
    if (NO_BACKGROUND.test(style.backgroundColor.trim())) style.removeProperty('background-color')
    if (isBodyTextSize(style.fontSize.trim())) style.removeProperty('font-size')
  })
  return { html: document.body.innerHTML, droppedImages }
}
