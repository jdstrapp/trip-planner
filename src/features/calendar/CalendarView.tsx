// Week and Month (change P, Dec 12, 2026). They follow the Days panel's scope and the shared
// filter; the view bar above them holds the view switch and « ‹ › ».
import { StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/components/ui';
import { LinkButton } from '@/features/plan/shared';
import { colors, font, space } from '@/theme/tokens';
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
      <Text style={styles.hint}>Missing nights and travel always show. Click a date to see that day in the Itinerary.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
