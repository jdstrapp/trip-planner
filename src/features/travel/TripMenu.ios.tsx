// An iOS pull-down menu (UIMenu) with SF Symbols: HIG, Action sheets: people expect a menu when they
// open one (change request 32, Dec 18, 2026). Items with a `section` are grouped, with a line
// between the groups (change request 101); `on` ticks the one chosen.
import { MenuView, type MenuAction } from '@react-native-menu/menu';
import type { ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { PALETTE } from './palette';

export type TripMenuItem = { id: string; label: string; icon?: string; section?: string; on?: boolean; red?: boolean; run: () => void };

export function TripMenu({ items, children }: { items: TripMenuItem[]; children: ReactNode }) {
  const red = PALETTE.red[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const action = (i: TripMenuItem): MenuAction => ({ id: i.id, title: i.label, image: i.icon, ...(i.red ? { imageColor: red } : {}), ...(i.on ? { state: 'on' as const } : {}) });
  const sections = [...new Set(items.map((i) => i.section ?? ''))];
  return (
    <MenuView
      shouldOpenOnLongPress={false}
      actions={
        sections.length < 2
          ? items.map(action)
          : sections.map((s) => ({ id: `section-${s}`, title: '', displayInline: true, subactions: items.filter((i) => (i.section ?? '') === s).map(action) }))
      }
      onPressAction={({ nativeEvent }) => items.find((i) => i.id === nativeEvent.event)?.run()}
    >
      {children}
    </MenuView>
  );
}
