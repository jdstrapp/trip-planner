// Line icons (24 x 24 grid, stroke = current colour), as in the approved design canvas.
// The app ships as a web export, so icons are inline SVG; other platforms get a text glyph.
import { createElement } from 'react';
import { Platform, Text } from 'react-native';

const PATHS = {
  add: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  archive: 'M3 4h18v4H3zM5 8v11h14V8M10 12h4',
  restore: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronRight: 'M9 6l6 6-6 6',
  first: 'M11 6l-6 6 6 6M19 6l-6 6 6 6',
  last: 'M13 6l6 6-6 6M5 6l6 6-6 6',
  caret: 'M6 9l6 6 6-6',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4',
  sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4',
  pin: 'M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11zM12 8a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
  directions: 'M12 3l9 9-9 9-9-9zM10 14v-2a2 2 0 0 1 2-2h3M13 8l2 2-2 2',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  open: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  money: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
  note: 'M5 4h10l4 4v12H5zM9 12h6M9 16h4',
  translate: 'M4 5h8M8 3v2M6 5c0 4 3 7 6 8M10 5c0 3-3 7-6 8M13 21l4-9 4 9M14.5 18h5',
  calendar: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  check: 'M5 12l5 5 9-10',
  alert: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v6M12 17h.01',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 8h.01',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  moon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  coffee: 'M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M8 3v3M12 3v3',
  // Entry types
  stay: 'M3 18V7M3 13h18v5M21 13a3 3 0 0 0-3-3h-7v3M7 8.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3',
  plane: 'M2 13l20-7-5 14-4-6zM13 14l-3 5',
  train: 'M6 4h12v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM6 10h12M9 20l-2 2M15 20l2 2M9 14h.01M15 14h.01',
  car: 'M4 16v-4l2-5h12l2 5v4zM4 16v2M20 16v2M7 13h.01M17 13h.01',
  bus: 'M6 3h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM5 11h14M5 7h14M8 17v3M16 17v3M8 14h.01M16 14h.01',
  ferry: 'M3 15l2 4h14l2-4zM6 15v-4h12v4M9 11V7h6v4M12 4v3M2 21c2 0 2-1 4-1s2 1 4 1 2-1 4-1 2 1 4 1 2-1 4-1',
  food: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 3-3 6s1 4 3 4v8',
  ticket: 'M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4zM14 7v10',
  museum: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18',
  bag: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
  tree: 'M12 3l6 9h-4l4 6H6l4-6H6zM12 18v3',
  dot: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M4 21c0-4 3.6-6 8-6s8 2 8 6',
  /** Six dots: a handle to drag by (draw with a thick stroke). */
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  /** A padlock: a fixed time (a booking, a flight). */
  lock: 'M8 11V8a4 4 0 0 1 8 0v3M6 11h12v9H6z',
} as const;

export type IconName = keyof typeof PATHS;

const FALLBACK: Partial<Record<IconName, string>> = { add: '+', close: '×', chevronLeft: '‹', chevronRight: '›', first: '«', last: '»', caret: '▾', check: '✓' };

export function Icon({ name, size = 16, color = 'currentColor', strokeWidth = 1.8, fill = 'none' }: { name: IconName; size?: number; color?: string; strokeWidth?: number; fill?: string }) {
  if (Platform.OS !== 'web') return <Text style={{ fontSize: size, color: color === 'currentColor' ? undefined : color }}>{FALLBACK[name] ?? '•'}</Text>;
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill,
      stroke: color,
      strokeWidth,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      focusable: false,
      style: { flexShrink: 0, display: 'block' },
    },
    createElement('path', { d: PATHS[name] }),
  );
}

/** Icon for an entry type (standard types; custom types get a plain tag, change A). */
export function typeIcon(type: string, transportMode?: string | null): IconName {
  switch (type) {
    case 'Stay':
      return 'stay';
    case 'Getting around':
      return transportMode === 'train'
        ? 'train'
        : transportMode === 'bus'
          ? 'bus'
          : transportMode === 'ferry'
            ? 'ferry'
            : transportMode === 'ride' || transportMode === 'rental_car'
              ? 'car'
              : 'plane';
    case 'Restaurants':
      return 'food';
    case 'Cafés and treats':
      return 'coffee';
    case 'Tours and tickets':
      return 'ticket';
    case 'Activities':
      return 'flag';
    case 'Sites':
      return 'pin';
    case 'Museums and galleries':
      return 'museum';
    case 'Nature and walks':
      return 'tree';
    case 'Markets':
    case 'Shopping':
    case 'To buy or try':
      return 'bag';
    default:
      return 'tag';
  }
}
