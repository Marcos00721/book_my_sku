// Names suppliers commonly use. An approximate dot next to the name, never data.
const SWATCHES = {
  aqua: '#3fc1c9',
  ash: '#c9ccd0',
  beige: '#e3d5b8',
  black: '#1f1f22',
  blue: '#2563c9',
  bronze: '#a1713a',
  brown: '#6f4a2f',
  burgundy: '#6d1f33',
  cardinal: '#8f1d2c',
  charcoal: '#45484f',
  copper: '#b4683c',
  coral: '#f27e6b',
  cream: '#f5ecd2',
  forest: '#25452f',
  fuchsia: '#cf2f8b',
  gold: '#d9a520',
  graphite: '#4b4e55',
  gray: '#8d929a',
  green: '#2f8a48',
  grey: '#8d929a',
  indigo: '#3f3d8f',
  ivory: '#f6f0dc',
  kelly: '#1f8f4d',
  khaki: '#b9a77c',
  lavender: '#b7a3dc',
  lime: '#9acb35',
  magenta: '#c9267c',
  maroon: '#641e2b',
  mint: '#a5dcc1',
  mustard: '#cf9f2b',
  natural: '#ece2cb',
  navy: '#1f2b4a',
  olive: '#656b35',
  orange: '#ee7623',
  peach: '#f8bd98',
  pink: '#f08fb4',
  purple: '#6b3fa0',
  red: '#c62838',
  royal: '#2450b5',
  rust: '#a8482a',
  sand: '#d8c6a0',
  silver: '#c0c4ca',
  sky: '#8fb8de',
  stainless: '#c7cacf',
  tan: '#cbb08a',
  teal: '#14807f',
  turquoise: '#2fb9b3',
  violet: '#7c4fc4',
  white: '#ffffff',
  yellow: '#f5cf2e',
}

/**
 * A dot color for a color name, or null when the name is not recognised.
 * "Navy Blue" and "Heather Navy" are both navy; "Navy/White" is neither.
 */
export function colorSwatch(label) {
  const words = label.trim().toLowerCase().split(/[\s-]+/)
  if (!words.every((word) => /^[a-z]+$/.test(word))) return null
  const known = words.filter((word) => Object.hasOwn(SWATCHES, word))
  // "Navy Blue", "Forest Green": the first word is the more exact shade.
  return known.length ? SWATCHES[known[0]] : null
}
