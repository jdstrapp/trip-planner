// A Pressable with a pressed look (HIG, Buttons: "Always include a press state for a custom
// button"). Used for every button in the iPhone screens (change request 32, Dec 18, 2026).
import { Pressable, StyleSheet, type PressableProps } from 'react-native';

export function Tap({ style, ...props }: PressableProps) {
  return <Pressable {...props} style={(state) => [typeof style === 'function' ? style(state) : style, state.pressed && styles.pressed]} />;
}

const styles = StyleSheet.create({ pressed: { opacity: 0.55 } });
