// Plain data for the mockup editor: layer shape, placement presets and 3D products.
// Layer coordinates are "surface pixels": the base photo's own pixels in photo mode,
// or the unwrapped print area in 3D mode. The editor scales them only for display.

export const MAX_SURFACE_EDGE = 2048
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const MAX_FILE_MB = 10

export const BLEND_MODES = [
  { value: 'source-over', label: 'Normal' },
  { value: 'multiply', label: 'Printed on a light product' },
  { value: 'screen', label: 'Printed on a dark product' },
  { value: 'overlay', label: 'Soft blend' },
]

export const FONTS = [
  { label: 'Sans', value: 'Inter, "Segoe UI", Arial, sans-serif' },
  { label: 'Serif', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Bold block', value: 'Impact, "Arial Black", sans-serif' },
  { label: 'Rounded', value: '"Trebuchet MS", "Arial Rounded MT Bold", sans-serif' },
  { label: 'Script', value: '"Segoe Script", "Brush Script MT", cursive' },
  { label: 'Typewriter', value: '"Courier New", Courier, monospace' },
]

// Where a logo starts on a product photo. cx/cy are the centre, w the width,
// all as a fraction of the photo.
export const PLACEMENT_PRESETS = [
  { id: 'center', label: 'Center', cx: 0.5, cy: 0.5, w: 0.34 },
  { id: 'full-front', label: 'Full front', cx: 0.5, cy: 0.46, w: 0.5 },
  { id: 'left-chest', label: 'Left chest', cx: 0.63, cy: 0.34, w: 0.15 },
  { id: 'right-chest', label: 'Right chest', cx: 0.37, cy: 0.34, w: 0.15 },
  { id: 'upper-back', label: 'Upper back', cx: 0.5, cy: 0.28, w: 0.36 },
  { id: 'sleeve', label: 'Sleeve', cx: 0.2, cy: 0.38, w: 0.1 },
  { id: 'lower', label: 'Lower front', cx: 0.5, cy: 0.72, w: 0.3 },
  { id: 'wrap', label: 'Wrap around', cx: 0.5, cy: 0.5, w: 0.62, wrap: 55 },
]

const LOCATION_WORDS = [
  [/left\s*chest|lc\b/i, 'left-chest'],
  [/right\s*chest|rc\b/i, 'right-chest'],
  [/full\s*front|front\s*full/i, 'full-front'],
  [/back/i, 'upper-back'],
  [/sleeve|arm/i, 'sleeve'],
  [/wrap|around|360/i, 'wrap'],
  [/bottom|lower|hem/i, 'lower'],
  [/front|center|centre|side|barrel|body/i, 'center'],
]

/** Best starting preset for a decoration location label such as "Left chest". */
export function presetForLocation(label) {
  const match = LOCATION_WORDS.find(([pattern]) => pattern.test(label || ''))
  return match ? match[1] : 'center'
}

export function presetById(id) {
  return PLACEMENT_PRESETS.find((preset) => preset.id === id) || PLACEMENT_PRESETS[0]
}

/** Size and centre for a layer with this aspect ratio, placed by a preset. */
export function placeByPreset(presetId, surface, aspect) {
  const preset = presetById(presetId)
  let width = surface.width * preset.w
  let height = width / aspect
  const maxHeight = surface.height * 0.8
  if (height > maxHeight) {
    height = maxHeight
    width = height * aspect
  }
  return {
    x: surface.width * preset.cx,
    y: surface.height * preset.cy,
    width,
    height,
    rotation: 0,
    ...(preset.wrap ? { wrap: preset.wrap } : {}),
  }
}

export function createLayer({ kind, name, logo, text, aspect, surface, presetId }) {
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    ...(kind === 'logo' ? { logo } : {}),
    ...(kind === 'text' ? { text } : {}),
    removeWhite: false,
    whiteLevel: 20,
    tint: '',
    opacity: 1,
    blend: 'source-over',
    curve: 0,
    wrap: 0,
    tilt: 0,
    visible: true,
    ...placeByPreset(presetId, surface, aspect),
  }
}

export const DEFAULT_TEXT = {
  value: 'Your text',
  font: FONTS[0].value,
  color: '#1d1d1f',
  bold: true,
  italic: false,
}

// ---------- 3D products ----------
// Measurements are in scene units. `band` is the printable sleeve: its
// unwrapped size sets the print-area aspect ratio.

export const PRODUCT_COLORS = [
  { label: 'White', value: '#f3f3f1' },
  { label: 'Black', value: '#1f1f22' },
  { label: 'Navy', value: '#1f2b4a' },
  { label: 'Red', value: '#b42230' },
  { label: 'Forest', value: '#25452f' },
  { label: 'Sky', value: '#8fb8de' },
  { label: 'Stainless', value: '#c7cacf', metal: true },
]

export const SHAPES = {
  mug: {
    label: 'Mug',
    height: 2.2,
    band: { bottom: 0.2, top: 2.0, radiusBottom: 1.004, radiusTop: 1.004 },
    guides: [{ at: 0.75, label: 'Handle' }],
  },
  tumbler: {
    label: 'Tumbler',
    height: 3.45,
    band: { bottom: 0.45, top: 2.65, radiusBottom: 0.827, radiusTop: 0.953 },
    guides: [],
  },
  bottle: {
    label: 'Water bottle',
    height: 3.75,
    band: { bottom: 0.35, top: 2.3, radiusBottom: 0.854, radiusTop: 0.854 },
    guides: [],
  },
}

/** Print-area size in surface pixels for a 3D product (width is the full wrap). */
export function printArea(shapeId) {
  const { band } = SHAPES[shapeId]
  const circumference = Math.PI * (band.radiusBottom + band.radiusTop)
  const aspect = circumference / (band.top - band.bottom)
  return { width: MAX_SURFACE_EDGE, height: Math.round(MAX_SURFACE_EDGE / aspect) }
}

/** Photo size capped to the longest edge the image library keeps. */
export function surfaceForPhoto(width, height) {
  const scale = Math.min(1, MAX_SURFACE_EDGE / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** "3D mug · 7 Dec, 4:05 pm" */
export function mockupSummary(item) {
  const kind = item.mode === '3d' ? `3D ${SHAPES[item.product?.shape]?.label.toLowerCase() || 'product'}` : 'Photo'
  return `${kind} · ${dateFormat.format(new Date(item.updatedAt))}`
}

export function fileProblem(file, types) {
  if (!types.includes(file.type)) {
    return types.includes('image/svg+xml')
      ? 'Choose a PNG, JPG, WebP or SVG file.'
      : 'Choose a PNG, JPG or WebP file.'
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `Choose a file under ${MAX_FILE_MB} MB.`
  return ''
}
