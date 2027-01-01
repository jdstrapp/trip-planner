// Web and other platforms: the iPhone trip screen is iOS only, so the menu just shows its button.
import type { ReactNode } from 'react';

export type TripMenuItem = { id: string; label: string; icon?: string; section?: string; on?: boolean; red?: boolean; run: () => void };

export function TripMenu({ children }: { items: TripMenuItem[]; children: ReactNode }) {
  return <>{children}</>;
}
