// iPhone travel screens: colours (web and tests: the night values; the iPhone uses theme.ios.ts,
// which follows the iPhone's Light/Dark setting).
import type { ColorValue } from 'react-native';
import { PALETTE, type ColourName } from './palette';

export const t = {
  ...(Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, v.dark])) as Record<ColourName, ColorValue>),
  font: undefined as string | undefined, // the iPhone's own font (SF Pro)
};
