// Visual tokens from the approved prototype (v13+ palette: calm content area, deep-teal
// sidebar, neutral buttons, light only). See web-prototype/index.html.
export const colors = {
  bg: '#ffffff',
  side: '#174a4f',
  sideInk: '#ffffff',
  card: '#ffffff',
  ink: '#37352f',
  mute: '#6f6e69',
  line: '#e9e9e7',
  accent: '#2a6a70',
  sel: '#f1f1ef',
  seg: '#f1f1ef',
  hover: '#f7f6f3',
  green: '#2b6b3f',
  greenBg: '#edf3ec',
  amber: '#9a4f0b',
  amberBg: '#fbecdd',
  red: '#b42318',
  redBg: '#fdebec',
  note: '#fbf3db',
} as const;

export const font = {
  family:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Consolas, monospace',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Minimum touch target (Handover/docs/07-testing-and-quality.md). */
export const touchTarget = 44;
