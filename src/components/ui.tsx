import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { colors, font, space, touchTarget } from '@/theme/tokens';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'link';
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
  compact?: boolean;
};

export function Button({ label, onPress, variant = 'primary', disabled, busy, accessibilityHint, compact }: ButtonProps) {
  const isDisabled = disabled || busy;
  const v = variantStyles[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!isDisabled, busy: !!busy }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.button,
        compact && styles.compact,
        v.box,
        (pressed || hovered) && !isDisabled && v.active,
        isDisabled && styles.disabled,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'primary' ? '#fff' : colors.accent} />
      ) : (
        <Text style={[styles.buttonText, v.text]}>{label}</Text>
      )}
    </Pressable>
  );
}

const variantStyles = {
  primary: StyleSheet.create({
    box: { backgroundColor: colors.accent, borderColor: colors.accent },
    active: { backgroundColor: colors.side, borderColor: colors.side },
    text: { color: '#fff' },
  }),
  secondary: StyleSheet.create({
    box: { backgroundColor: colors.card, borderColor: colors.line },
    active: { backgroundColor: colors.hover },
    text: { color: colors.ink },
  }),
  danger: StyleSheet.create({
    box: { backgroundColor: colors.red, borderColor: colors.red },
    active: { opacity: 0.9 },
    text: { color: '#fff' },
  }),
  link: StyleSheet.create({
    box: { backgroundColor: 'transparent', borderColor: 'transparent', paddingHorizontal: space.xs },
    active: { backgroundColor: colors.hover },
    text: { color: colors.accent },
  }),
};

type FieldProps = TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  aiFilled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Field({ label, error, hint, aiFilled, style, multiline, ...input }: FieldProps) {
  return (
    <View style={[styles.field, style]}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {aiFilled ? <AiDot /> : null}
      </View>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={colors.mute}
        multiline={multiline}
        style={[styles.input, multiline && styles.multiline, !!error && styles.inputError]}
        {...input}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

/** Amber review marker for AI-filled (or locally guessed) values. */
export function AiDot() {
  return <View accessibilityLabel="Needs review" style={styles.aiDot} />;
}

export function Notice({ tone, children }: { tone: 'info' | 'error' | 'success' | 'warn'; children: ReactNode }) {
  const toneStyle = { error: styles.errorBox, success: styles.success, warn: styles.warn, info: styles.info }[tone];
  return (
    <View accessibilityRole={tone === 'error' ? 'alert' : 'summary'} style={[styles.notice, toneStyle]}>
      <Text style={[styles.noticeText, tone === 'error' && { color: colors.red }]}>{children}</Text>
    </View>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'amber' | 'green' | 'red' | 'accent' }) {
  const t = {
    neutral: { bg: colors.sel, fg: colors.mute },
    amber: { bg: colors.amberBg, fg: colors.amber },
    green: { bg: colors.greenBg, fg: colors.green },
    red: { bg: colors.redBg, fg: colors.red },
    accent: { bg: '#e3eff0', fg: colors.accent },
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export type MenuOption<T extends string> = { value: T; label: string; hint?: string };

/**
 * A bordered chip that opens a list of choices (not a browser-native select).
 * The list opens in a lightweight modal so it is never clipped by scroll containers.
 */
export function MenuChip<T extends string>({
  label,
  value,
  options,
  onChange,
  tone = 'neutral',
  aiFilled,
  disabled,
  extra,
}: {
  label: string;
  value: T;
  options: MenuOption<T>[];
  onChange: (v: T) => void;
  tone?: 'neutral' | 'amber';
  aiFilled?: boolean;
  disabled?: boolean;
  extra?: { label: string; onPress: () => void };
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
        accessibilityHint={disabled ? undefined : 'Opens a list of choices'}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.chip,
          tone === 'amber' && styles.chipAmber,
          hovered && !disabled && styles.chipHover,
        ]}
      >
        {aiFilled ? <AiDot /> : null}
        <Text style={[styles.chipText, tone === 'amber' && { color: colors.amber }]}>{current}</Text>
        {disabled ? null : <Text style={styles.chipCaret}>▾</Text>}
      </Pressable>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Close list" style={styles.menuBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => undefined} accessibilityRole="menu">
            <Text style={styles.menuTitle}>{label}</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {options.map((o) => (
                <Pressable
                  key={o.value}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: o.value === value }}
                  onPress={() => {
                    setOpen(false);
                    if (o.value !== value) onChange(o.value);
                  }}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                    styles.menuItem,
                    (hovered || o.value === value) && styles.menuItemOn,
                  ]}
                >
                  <Text style={styles.menuItemText}>
                    {o.value === value ? '✓ ' : '   '}
                    {o.label}
                  </Text>
                  {o.hint ? <Text style={styles.hint}>{o.hint}</Text> : null}
                </Pressable>
              ))}
              {extra ? (
                <Pressable
                  accessibilityRole="menuitem"
                  onPress={() => {
                    setOpen(false);
                    extra.onPress();
                  }}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.menuItem, hovered && styles.menuItemOn]}
                >
                  <Text style={[styles.menuItemText, { color: colors.accent }]}>{extra.label}</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/** Centered dialog with a title, scrollable body and footer actions. Escape/backdrop closes. */
export function Dialog({
  visible,
  title,
  onClose,
  children,
  footer,
  width = 560,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.dialogBackdrop}>
        <View style={[styles.dialog, { maxWidth: width }]} accessibilityRole="none" aria-modal accessibilityLabel={title}>
          <View style={styles.dialogHead}>
            <Text accessibilityRole="header" style={styles.dialogTitle}>
              {title}
            </Text>
            <IconButton label="Close" glyph="×" onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={styles.dialogBody}>{children}</ScrollView>
          {footer ? <View style={styles.dialogFoot}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  danger,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <Dialog
      visible={visible}
      title={title}
      onClose={onCancel}
      width={440}
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={onCancel} />
          <Button label={confirmLabel} variant={danger ? 'danger' : 'primary'} onPress={onConfirm} busy={busy} />
        </>
      }
    >
      <Text style={styles.body}>{message}</Text>
    </Dialog>
  );
}

export function IconButton({ label, glyph, onPress }: { label: string; glyph: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.iconButton, hovered && { backgroundColor: colors.hover }]}
    >
      <Text style={styles.iconGlyph}>{glyph}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segmented}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          onPress={() => onChange(o.value)}
          style={[styles.segment, o.value === value && styles.segmentOn]}
        >
          <Text style={[styles.segmentText, o.value === value && styles.segmentTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function ToggleChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={[styles.toggle, on && styles.toggleOn]}
    >
      <Text style={[styles.chipText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.sectionTitle}>
      {children}
    </Text>
  );
}

export function Row({ children, wrap = true }: { children: ReactNode; wrap?: boolean }) {
  return <View style={[styles.row, wrap && { flexWrap: 'wrap' }]}>{children}</View>;
}

export const text = StyleSheet.create({
  body: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
  mute: { fontFamily: font.family, fontSize: 13, color: colors.mute },
});

const styles = StyleSheet.create({
  button: {
    minHeight: touchTarget,
    paddingHorizontal: space.lg,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  compact: { minHeight: 36, paddingHorizontal: space.md },
  disabled: { opacity: 0.5 },
  buttonText: { fontFamily: font.family, fontSize: 15, fontWeight: '600' },
  field: { gap: space.xs, minWidth: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  input: {
    minHeight: touchTarget,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    paddingHorizontal: space.md,
    fontFamily: font.family,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.card,
  },
  multiline: { minHeight: 80, paddingVertical: space.sm, textAlignVertical: 'top' },
  inputError: { borderColor: colors.red },
  error: { fontFamily: font.family, fontSize: 13, color: colors.red },
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  aiDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#e8a33d' },
  notice: { borderRadius: 8, padding: space.md },
  info: { backgroundColor: colors.sel },
  errorBox: { backgroundColor: colors.redBg },
  success: { backgroundColor: colors.greenBg },
  warn: { backgroundColor: colors.amberBg },
  noticeText: { fontFamily: font.family, fontSize: 14, color: colors.ink, lineHeight: 20 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' },
  badgeText: { fontFamily: font.family, fontSize: 12, fontWeight: '600' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  chipAmber: { borderColor: '#f0c896', backgroundColor: colors.amberBg },
  chipHover: { backgroundColor: colors.hover },
  chipText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  chipCaret: { fontSize: 10, color: colors.mute },
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  menu: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: space.sm,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
  },
  menuTitle: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, paddingHorizontal: space.md, paddingBottom: space.xs, textTransform: 'uppercase' },
  menuItem: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md },
  menuItemOn: { backgroundColor: colors.sel },
  menuItemText: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  dialogBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center', padding: space.md },
  dialog: {
    width: '100%',
    maxHeight: '92%',
    backgroundColor: colors.card,
    borderRadius: 12,
    overflow: 'hidden',
  },
  dialogHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: space.xl,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  dialogTitle: { fontFamily: font.family, fontSize: 18, fontWeight: '700', color: colors.ink },
  dialogBody: { padding: space.xl, gap: space.lg },
  dialogFoot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  body: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
  iconButton: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  iconGlyph: { fontSize: 22, color: colors.mute, lineHeight: 24 },
  segmented: { flexDirection: 'row', backgroundColor: colors.seg, borderRadius: 8, padding: 3, alignSelf: 'flex-start' },
  segment: { minHeight: 36, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: 6 },
  segmentOn: { backgroundColor: colors.card, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 2 },
  segmentText: { fontFamily: font.family, fontSize: 14, color: colors.mute, fontWeight: '600' },
  segmentTextOn: { color: colors.ink },
  toggle: { minHeight: 36, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.line, justifyContent: 'center' },
  toggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  sectionTitle: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.4 },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
});
