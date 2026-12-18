// iPhone travel screens: colours that follow the iPhone's Light/Dark setting and Increase
// Contrast by themselves (iOS dynamic colours), with no setting in the app (Apple: "Avoid
// offering an app-specific appearance setting"; owner, Dec 18, 2026).
import { DynamicColorIOS, type ColorValue } from 'react-native';
import { PALETTE, type ColourName } from './palette';

export const t = {
  ...(Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, DynamicColorIOS(v)])) as Record<ColourName, ColorValue>),
  font: undefined as string | undefined, // the iPhone's own font (SF Pro)
};
