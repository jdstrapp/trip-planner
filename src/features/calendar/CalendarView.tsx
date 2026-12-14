// Week and Month (change P, Dec 12, 2026). They follow the Days panel's scope and the shared
// filter; the view bar above them holds the view switch and « ‹ › ».
import { View } from 'react-native';

import { Notice } from '@/components/ui';
import { LinkButton } from '@/features/plan/shared';
import { space } from '@/theme/tokens';
import { MonthGrid } from './MonthGrid';
import { Legend, type CalendarProps } from './parts';
import { WeekGrid } from './WeekGrid';

export function CalendarView(p: CalendarProps & { onEditTrip: () => void }) {
  if (!p.days.length) {
    return (
      <View style={{ gap: space.md }}>
        <Notice tone="info">Set exact trip dates to see the calendar.</Notice>
        <LinkButton label="Set dates" onPress={p.onEditTrip} />
      </View>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      {p.view === 'week' ? <WeekGrid {...p} /> : <MonthGrid {...p} />}
      <Legend view={p.view} />
    </View>
  );
}
