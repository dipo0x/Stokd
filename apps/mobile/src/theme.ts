// Tokens from the Figma "Foundations" frame: warm dark, Plus Jakarta Sans.
// Champagne (gold) only where it matters: progress, boosts, the one key action.
export const colors = {
  bg: '#0C0B0A',
  card: '#1A1917',
  card2: '#232120',
  fg: '#EDEBE6',
  mute: '#8F8B83',
  dim: '#5F5C56',
  gold: '#B8AE7E',
  goldSoft: '#D9D0AE',
  // Sharp, saturated gain/loss: these carry the whole dashboard, so they must read at a glance.
  up: '#2FD574',
  down: '#FF4D4F',
  pill: '#EDEBE6',
  ink: '#121110',
  body: '#BDB9B0',
  subtle: '#C9C5BC',
  faint: '#A9A59C',
} as const;

export const fonts = {
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
} as const;

/** Figma letter spacing is a percentage of the font size. */
export const tracking = (percent: number, fontSize: number) => (percent / 100) * fontSize;

/** Artboards are drawn at 393pt wide (iPhone 15 Pro). */
export const ARTBOARD_WIDTH = 393;

/** Brighter accents for the lived-in parts of the app: tiles, chips, hero glows. */
export const vivid = {
  violet: '#8B7CFF',
  mint: '#6EE7B7',
  coral: '#FF8A6B',
  sky: '#6BB6FF',
  amber: '#FFC857',
  pink: '#FF7AC8',
} as const;
