// Visual tokens. Colour system approved by the owner on Dec 10, 2026 (Handover/status.md,
// queued item 3; design canvas "Colour system"): one teal scale, one teal-tinted grey scale
// (option C) and small status scales. Use only these values; no one-off shades.
//   * Teal means "you can click this": links, buttons, focus ring, the selected entry.
//   * Status is never shown by colour alone: always an icon or a word as well.
import { Platform } from 'react-native';

export const teal = {
  50: '#eef6f6',
  100: '#d5e9ea',
  200: '#acd2d4',
  300: '#7fb6b9',
  400: '#4f9599',
  500: '#2f7a7f',
  600: '#2a6a70',
  700: '#22585d',
  800: '#1a4448',
  900: '#0f2c2f',
} as const;

export const grey = {
  50: '#f5f8f8',
  100: '#eef2f2',
  200: '#e3e8e8',
  300: '#cfd6d7',
  400: '#a5afb0',
  500: '#848e8f',
  600: '#646e6f',
  700: '#4b5455',
  800: '#323a3b',
  900: '#1f2627',
} as const;

/** Status scales: 50 background, 300 border, 700 text. */
export const status = {
  booked: { 50: '#e6eef5', 300: '#9db6cc', 700: '#24425e' },
  toBook: { 50: '#fbecdd', 300: '#f0c896', 700: '#9a4f0b' },
  planned: { 50: '#edf3ec', 300: '#9fc9b0', 700: '#1f6b3d' },
  danger: { 50: '#fdebec', 300: '#f0b4ae', 700: '#b42318' },
  sun: { 50: '#fcf4de', 700: '#7a5a12' },
  moon: { 50: '#eceaf7', 700: '#4b4b8f' },
} as const;

/** Map pin colours by broad kind of entry (owner, Dec 13, 2026); the key names each one. */
export const mapColors = {
  stay: teal[700],
  eat: '#b4441b',
  see: '#3b5ba5',
  shop: '#7a4a9a',
  travel: grey[700],
} as const;

export const colors = {
  bg: '#ffffff',
  card: '#ffffff',
  side: teal[900],
  sideInk: teal[50],
  sideMute: teal[200],
  sideHover: teal[800],
  sidePress: teal[700],
  ink: grey[800],
  mute: grey[600],
  faint: grey[400],
  line: grey[200],
  lineStrong: grey[300],
  accent: teal[600],
  accentHover: teal[700],
  accentPress: teal[800],
  accentTint: teal[50],
  focusRing: teal[100],
  sel: grey[100],
  seg: grey[100],
  hover: grey[50],
  press: grey[200],
  green: status.planned[700],
  greenBg: status.planned[50],
  greenLine: status.planned[300],
  amber: status.toBook[700],
  amberBg: status.toBook[50],
  amberLine: status.toBook[300],
  blue: status.booked[700],
  blueBg: status.booked[50],
  blueLine: status.booked[300],
  red: status.danger[700],
  redBg: status.danger[50],
  redLine: status.danger[300],
  note: status.sun[50],
} as const;

/** Stage colours. Planned green, Done grey, Idea grey, Shortlisted violet (teal is kept for clickable things). */
export const stageColors = {
  idea: grey[500],
  shortlisted: status.moon[700],
  planned: status.planned[700],
  done: grey[700],
  archived: grey[300],
} as const;

/** Calendar item and band colours (prototype legend: Planned, Booked, Stay, To book, Missing, Day, Night). */
export const calColors = {
  plain: { bg: '#ffffff', border: grey[300], ink: grey[800] },
  booked: { bg: status.booked[50], border: status.booked[300], ink: status.booked[700] },
  stay: { bg: status.planned[50], border: status.planned[300], ink: status.planned[700] },
  to_book: { bg: status.toBook[50], border: status.toBook[700], ink: status.toBook[700] },
  missing: { bg: status.danger[50], border: status.danger[700], ink: status.danger[700] },
  deadline: { bg: status.toBook[50], border: status.toBook[300], ink: status.toBook[700] },
  sun: status.sun[50],
  moon: status.moon[50],
  moonInk: status.moon[700],
  today: grey[100],
} as const;

export const font = {
  family:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Consolas, monospace',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Minimum touch target (Handover/docs/07-testing-and-quality.md). */
export const touchTarget = 44;

/**
 * Compact controls for a mouse (fine pointer), full 44 px touch targets for fingers.
 * The design's 28-30 px rows apply on desktop; iPad and phone keep the spec's 44 px.
 */
export const dense =
  Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: fine)').matches
    : false;

/** Height for buttons, chips, inputs and rows: compact with a mouse, 44 px for touch. */
export const control = dense ? 28 : touchTarget;
