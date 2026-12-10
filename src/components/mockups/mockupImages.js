// Canvas helpers for the mockup editor. Everything here runs in the browser and
// never uploads anything: loading, logo clean-up, text, warping and export.

import { MAX_SURFACE_EDGE } from './mockupModel'

const MAX_UPLOAD_BYTES = 9.5 * 1024 * 1024

export class MockupImageError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'MockupImageError'
    this.code = code
  }
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** Decode a Blob into an <img>. Local blobs never taint a canvas. */
export async function imageFromBlob(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()
    return image
  } catch {
    throw new MockupImageError('This image could not be opened. Try a PNG or JPG file.', 'IMAGE_UNREADABLE')
  } finally {
    // The decoded <img> keeps its pixels after the URL is released.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

/**
 * Download a library image as bytes so the editor can export it later.
 * Storage must allow this site (CORS); otherwise the browser blocks the read.
 */
export async function blobFromUrl(url, signal) {
  let response
  try {
    response = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new MockupImageError(
      'This photo could not be opened for editing. Your image storage may block it. Use “Upload a photo” with the same file, or ask an admin to allow this site in the storage CORS settings.',
      'IMAGE_BLOCKED',
    )
  }
  if (!response.ok) throw new MockupImageError('This photo is no longer available. Refresh and try again.', 'IMAGE_MISSING')
  const blob = await response.blob()
  if (!blob.type.startsWith('image/')) throw new MockupImageError('That file is not an image.', 'IMAGE_UNREADABLE')
  return blob
}

/** Draw an image into a canvas, scaled so the longest edge is at most `maxEdge`. */
export function rasterize(image, maxEdge = MAX_SURFACE_EDGE, minEdge = 0) {
  const naturalWidth = image.naturalWidth || image.width || 1000
  const naturalHeight = image.naturalHeight || image.height || 1000
  const longest = Math.max(naturalWidth, naturalHeight)
  // Vector logos have no fixed size; draw them large so they stay crisp.
  const target = Math.min(maxEdge, Math.max(longest, minEdge))
  const scale = target / longest
  const canvas = createCanvas(naturalWidth * scale, naturalHeight * scale)
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

function hexToRgb(hex) {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** Make white backgrounds transparent and/or recolour a logo to one ink colour. */
export function processLogo(source, { removeWhite, whiteLevel = 20, tint }) {
  if (!removeWhite && !tint) return source
  const canvas = createCanvas(source.width, source.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(source, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const data = pixels.data
  const cutoff = 255 - Math.max(1, whiteLevel) * 1.6
  const feather = 28
  const ink = tint ? hexToRgb(tint) : null
  for (let index = 0; index < data.length; index += 4) {
    if (removeWhite) {
      const lightest = Math.min(data[index], data[index + 1], data[index + 2])
      if (lightest >= cutoff) data[index + 3] = 0
      else if (lightest > cutoff - feather) data[index + 3] *= (cutoff - lightest) / feather
    }
    if (ink) {
      data[index] = ink[0]
      data[index + 1] = ink[1]
      data[index + 2] = ink[2]
    }
  }
  context.putImageData(pixels, 0, 0)
  return canvas
}

/** Render a text layer to a transparent canvas. */
export function renderText({ value, font, color, bold, italic }) {
  const size = 160
  const lineHeight = size * 1.18
  const padding = size * 0.18
  const lines = String(value || ' ').split('\n')
  const fontText = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${size}px ${font}`
  const measure = createCanvas(1, 1).getContext('2d')
  measure.font = fontText
  const width = Math.max(...lines.map((line) => measure.measureText(line || ' ').width), size * 0.5)
  const canvas = createCanvas(width + padding * 2, lines.length * lineHeight + padding * 2)
  const context = canvas.getContext('2d')
  context.font = fontText
  context.fillStyle = color
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  lines.forEach((line, index) => {
    context.fillText(line, canvas.width / 2, padding + lineHeight * (index + 0.5))
  })
  return canvas
}

export const WARP_PAD = 0.5 // warped art may move this far (× height) above or below its box

/**
 * Bend a logo like a print on a real product: `curve` arcs it, `wrap` squeezes the
 * sides like a cylinder seen from the front, `tilt` makes one side larger (perspective).
 * Returns a canvas `width` wide and `height × (1 + 2 × WARP_PAD)` tall.
 */
export function warpCanvas(source, width, height, { curve = 0, wrap = 0, tilt = 0 }) {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  const pad = h * WARP_PAD
  const canvas = createCanvas(w, h + pad * 2)
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  if (!curve && !wrap && !tilt) {
    context.drawImage(source, 0, pad, w, h)
    return canvas
  }
  const theta = (wrap / 100) * Math.PI * 0.92
  const mapX = theta > 0.001
    ? (u) => (Math.sin((u - 0.5) * theta) / Math.sin(theta / 2) + 1) / 2
    : (u) => u
  const bend = (curve / 100) * h * 0.35
  const skew = (tilt / 100) * 0.6
  const slices = Math.max(24, Math.min(320, Math.round(w / 2)))
  for (let index = 0; index < slices; index++) {
    const u0 = index / slices
    const u1 = (index + 1) / slices
    const middle = (u0 + u1) / 2
    const x0 = mapX(u0) * w
    const x1 = mapX(u1) * w
    const sliceHeight = h * (1 + skew * (middle - 0.5) * 2)
    const arc = bend * (1 - (2 * middle - 1) ** 2 - 0.5)
    const y = pad + (h - sliceHeight) / 2 + arc
    context.drawImage(
      source,
      u0 * source.width, 0, Math.max(1, (u1 - u0) * source.width), source.height,
      x0, y, x1 - x0 + 0.6, sliceHeight,
    )
  }
  if (theta > 0.001) {
    // Darken the edges a little, as light falls off around a cylinder.
    const shade = context.createLinearGradient(0, 0, w, 0)
    const depth = 0.32 * (wrap / 100)
    shade.addColorStop(0, `rgba(0,0,0,${depth})`)
    shade.addColorStop(0.28, 'rgba(0,0,0,0)')
    shade.addColorStop(0.72, 'rgba(0,0,0,0)')
    shade.addColorStop(1, `rgba(0,0,0,${depth})`)
    context.globalCompositeOperation = 'source-atop'
    context.fillStyle = shade
    context.fillRect(0, 0, w, canvas.height)
  }
  return canvas
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * Encode a finished mockup. PNG first (keeps transparency); if it is too big for
 * the image library, fall back to WebP, then JPEG on white.
 */
export async function encodeCanvas(canvas) {
  let blob
  try {
    blob = await toBlob(canvas, 'image/png')
  } catch (error) {
    if (error?.name === 'SecurityError') {
      throw new MockupImageError('This photo cannot be saved because its storage blocks editing. Upload the photo from your computer instead.', 'IMAGE_BLOCKED')
    }
    throw error
  }
  if (blob && blob.size <= MAX_UPLOAD_BYTES) return blob
  blob = await toBlob(canvas, 'image/webp', 0.92)
  if (blob?.type === 'image/webp' && blob.size <= MAX_UPLOAD_BYTES) return blob
  const flat = createCanvas(canvas.width, canvas.height)
  const context = flat.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, flat.width, flat.height)
  context.drawImage(canvas, 0, 0)
  blob = await toBlob(flat, 'image/jpeg', 0.9)
  if (!blob) throw new MockupImageError('The mockup image could not be created.', 'EXPORT_FAILED')
  return blob
}

export function extensionFor(blob) {
  return { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[blob.type] || 'png'
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  const safe = (name || '').replace(/[^\w\- ]+/g, ' ').replace(/\s+/g, ' ').trim()
  link.download = `${safe || 'mockup'}.${extensionFor(blob)}`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
