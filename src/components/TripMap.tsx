// Stand-in for the map outside the website: V1 is web only (maps are TripMap.web.tsx).
import { Text, View } from 'react-native';

import { colors, font, space } from '@/theme/tokens';
import type { TripMapProps } from './tripMapTypes';

export type { MapLine, MapPoint, TripMapProps } from './tripMapTypes';

export function TripMap({ height = 280, label }: TripMapProps) {
  return (
    <View accessibilityLabel={label} style={{ height, alignItems: 'center', justifyContent: 'center', padding: space.lg, borderRadius: 10, borderWidth: 1, borderColor: colors.line }}>
      <Text style={{ fontFamily: font.family, fontSize: 13, color: colors.mute }}>Maps show on the website.</Text>
    </View>
  );
}
