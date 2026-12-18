// The iPhone colour theme "Clear Blue" (owner, Dec 18, 2026; change request 34): cool neutral
// greys, one main colour (blue: only for things you can tap or have chosen) and three status
// colours (green Booked, amber closes soon or To book, red closed). Place types use icons, not
// colours. Each colour has a day and a night value, and stronger ones for Increase Contrast.
// Small text reaches about 7:1 on its background (Apple: "strive for 7:1, especially in small text").
export type Tone = { light: string; dark: string; highContrastLight?: string; highContrastDark?: string };

export const PALETTE = {
  bg: { light: '#EEF2F6', dark: '#0B0E13' },
  panel: { light: '#FFFFFF', dark: '#161B23' },
  line: { light: '#DDE3EA', dark: '#2A3340', highContrastLight: '#A9B4C2', highContrastDark: '#4A5568' },
  border: { light: '#DDE3EA', dark: '#2A3340', highContrastLight: '#8A96A6', highContrastDark: '#5B687B' },
  chip: { light: '#EEF2F6', dark: '#232B37' },
  ink: { light: '#0E1621', dark: '#F2F5F8', highContrastLight: '#000000', highContrastDark: '#FFFFFF' },
  sub: { light: '#4A5567', dark: '#A3AEBD', highContrastLight: '#2A3443', highContrastDark: '#D0D7E0' },
  mute: { light: '#4A5567', dark: '#A3AEBD', highContrastLight: '#2A3443', highContrastDark: '#D0D7E0' },
  grey: { light: '#4A5567', dark: '#A3AEBD', highContrastLight: '#2A3443', highContrastDark: '#D0D7E0' },
  blue: { light: '#0A66C2', dark: '#5AB0FF', highContrastLight: '#004E9E', highContrastDark: '#8CC8FF' },
  onBlue: { light: '#FFFFFF', dark: '#04182B' },
  blueTint: { light: '#E6F0FA', dark: '#12304F' },
  green: { light: '#17663A', dark: '#5BE39A' },
  greenTint: { light: '#E3F5EA', dark: '#123D2A' },
  amber: { light: '#8A5300', dark: '#FFB020' },
  amberTint: { light: '#FFF1D6', dark: '#3A2A08' },
  red: { light: '#A11F1F', dark: '#FF6B6B' },
  redTint: { light: '#FDECEC', dark: '#3A1414' },
  overlay: { light: 'rgba(14,22,33,0.32)', dark: 'rgba(0,0,0,0.5)' },
  handle: { light: '#B8C2CF', dark: '#4A5568' },
  // Map pins: ink-coloured, with the panel colour inside (dark pins by day, light pins at night).
  pin: { light: '#0E1621', dark: '#F2F5F8' },
  onPin: { light: '#FFFFFF', dark: '#0B0E13' },
} satisfies Record<string, Tone>;

export type ColourName = keyof typeof PALETTE;
