// The ☰ menu as an iOS pull-down menu (UIMenu) with SF Symbols, in place of an action sheet:
// HIG, Action sheets: people expect a menu when they open one (change request 32, Dec 18, 2026).
import { MenuView } from '@react-native-menu/menu';
import type { ReactNode } from 'react';

export type TripMenuItem = { id: string; label: string; icon: string; run: () => void };

export function TripMenu({ items, children }: { items: TripMenuItem[]; children: ReactNode }) {
  return (
    <MenuView
      shouldOpenOnLongPress={false}
      actions={items.map((i) => ({ id: i.id, title: i.label, image: i.icon }))}
      onPressAction={({ nativeEvent }) => items.find((i) => i.id === nativeEvent.event)?.run()}
    >
      {children}
    </MenuView>
  );
}
