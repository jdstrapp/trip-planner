// Liquid Glass for what floats over the map (change request 35): the search, the menu and the map
// buttons. On an iPhone without it (before iOS 26) they keep the panel colour and a soft shadow.
// iOS itself makes the glass solid when Reduce Transparency is on.
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { t } from './theme';

const GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export function Glass({ style, touch, children }: { style?: StyleProp<ViewStyle>; touch?: boolean; children: ReactNode }) {
  return GLASS ? (
    <GlassView glassEffectStyle="regular" isInteractive={touch} style={style}>
      {children}
    </GlassView>
  ) : (
    <View style={[styles.solid, style]}>{children}</View>
  );
}

/** A floating button. Its content dims when pressed: fading the glass itself would break the effect. */
export function GlassButton({ style, glass, children, ...props }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; glass: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable {...props} style={style}>
      {({ pressed }) => (
        <Glass touch style={glass}>
          <View style={[styles.inside, pressed && { opacity: 0.55 }]}>{children}</View>
        </Glass>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  solid: { backgroundColor: t.panel, borderWidth: 1, borderColor: t.line, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  inside: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
