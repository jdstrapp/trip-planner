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

/** Stage colours (02-information-architecture §7): Planned teal/green, Idea grey, Shortlisted indigo. */
export const stageColors = {
  idea: '#9b9a97',
  shortlisted: '#5b5fc7',
  planned: '#2a6a70',
  done: '#2b6b3f',
  archived: '#d3d2ce',
} as const;

/** Calendar item and band colours (prototype legend: Planned, Booked, Stay, To book, Missing, Day, Night). */
export const calColors = {
  plain: { bg: '#ffffff', border: '#e9e9e7', ink: '#37352f' },
  booked: { bg: '#e6eef5', border: '#c9d8e6', ink: '#24425e' },
  stay: { bg: '#edf3ec', border: '#cfe1cc', ink: '#2b6b3f' },
  to_book: { bg: '#fbecdd', border: '#f0c896', ink: '#9a4f0b' },
  missing: { bg: '#fdebec', border: '#b42318', ink: '#b42318' },
  deadline: { bg: '#fbecdd', border: '#f0c896', ink: '#9a4f0b' },
  sun: '#fffaf0',
  moon: '#eef0f8',
  moonInk: '#4a4f7a',
  today: '#f1f1ef',
} as const;

export const font = {
  family:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Consolas, monospace',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Minimum touch target (Handover/docs/07-testing-and-quality.md). */
export const touchTarget = 44;
