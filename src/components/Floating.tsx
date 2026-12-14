// Something that follows the pointer (a drag label), drawn straight on the page. Inside a
// scrolling pane, "fixed" positions are measured from the pane, not the window, which put the
// label a sidebar's width away from the pointer. Web only.
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Platform } from 'react-native';

export function Floating({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
