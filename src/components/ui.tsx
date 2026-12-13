import { useRef, useState, type ReactNode } from 'react';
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

import { colors, control, dense, font, space } from '@/theme/tokens';
import { Icon, type IconName } from './Icon';

type PressState = { pressed: boolean; hovered?: boolean };

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'link';
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
  compact?: boolean;
  icon?: IconName;
};

/**
 * Buttons. At most one primary (filled teal) button per screen; everything else is secondary
 * (outlined), link (teal text) or an IconButton.
 */
export function Button({ label, onPress, variant = 'primary', disabled, busy, accessibilityHint, compact, icon }: ButtonProps) {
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
      style={({ pressed, hovered }: PressState) => [
        styles.button,
        compact && styles.compact,
        v.box,
        hovered && !isDisabled && v.hover,
        pressed && !isDisabled && v.press,
        isDisabled && styles.disabled,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={variant === 'primary' || variant === 'danger' ? '#ffffff' : colors.accent} />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <Icon name={icon} size={14} color={variant === 'primary' || variant === 'danger' ? '#ffffff' : variant === 'link' ? colors.accent : colors.ink} strokeWidth={2.2} /> : null}
          <Text style={[styles.buttonText, v.text]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const variantStyles = {
  primary: StyleSheet.create({
    box: { backgroundColor: colors.accent, borderColor: colors.accent },
    hover: { backgroundColor: colors.accentHover, borderColor: colors.accentHover },
    press: { backgroundColor: colors.accentPress, borderColor: colors.accentPress },
    text: { color: '#ffffff' },
  }),
  secondary: StyleSheet.create({
    box: { backgroundColor: colors.card, borderColor: colors.line },
    hover: { backgroundColor: colors.hover },
    press: { backgroundColor: colors.sel },
    text: { color: colors.ink },
  }),
  danger: StyleSheet.create({
    box: { backgroundColor: colors.red, borderColor: colors.red },
    hover: { opacity: 0.92 },
    press: { opacity: 0.85 },
    text: { color: '#ffffff' },
  }),
  link: StyleSheet.create({
    box: { backgroundColor: 'transparent', borderColor: 'transparent', paddingHorizontal: space.xs },
    hover: { backgroundColor: colors.hover },
    press: { backgroundColor: colors.sel },
    text: { color: colors.accent },
  }),
};

type FieldProps = TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  aiFilled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Hide the label visually (it stays the accessible name), for in-place editing. */
  bare?: boolean;
};

export function Field({ label, error, hint, aiFilled, style, multiline, bare, ...input }: FieldProps) {
  return (
    <View style={[styles.field, style]}>
      {bare ? null : (
        <View style={styles.labelRow}>
          <Text style={styles.label}>{label}</Text>
          {aiFilled ? <AiDot /> : null}
        </View>
      )}
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={colors.faint}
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

export function Notice({ tone, children, icon }: { tone: 'info' | 'error' | 'success' | 'warn'; children: ReactNode; icon?: IconName }) {
  const toneStyle = { error: styles.errorBox, success: styles.success, warn: styles.warn, info: styles.info }[tone];
  const ink = { error: colors.red, success: colors.green, warn: colors.amber, info: colors.mute }[tone];
  return (
    <View accessibilityRole={tone === 'error' ? 'alert' : 'summary'} style={[styles.notice, toneStyle]}>
      <Icon name={icon ?? (tone === 'error' || tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'info')} size={14} color={ink} />
      <Text style={[styles.noticeText, { color: tone === 'info' ? colors.ink : ink }]}>{children}</Text>
    </View>
  );
}

export type Tone = 'neutral' | 'amber' | 'green' | 'red' | 'blue' | 'accent';

const TONES: Record<Tone, { bg: string; fg: string; line: string }> = {
  neutral: { bg: colors.sel, fg: colors.mute, line: colors.line },
  amber: { bg: colors.amberBg, fg: colors.amber, line: colors.amberLine },
  green: { bg: colors.greenBg, fg: colors.green, line: colors.greenLine },
  red: { bg: colors.redBg, fg: colors.red, line: colors.redLine },
  blue: { bg: colors.blueBg, fg: colors.blue, line: colors.blueLine },
  accent: { bg: colors.accentTint, fg: colors.accent, line: colors.focusRing },
};

/** Small status label. Pass an icon so the status never relies on colour alone. */
export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const t = TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      {icon ? <Icon name={icon} size={12} color={t.fg} strokeWidth={2.2} /> : null}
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
  icon,
  dashed,
  filled,
  plain,
}: {
  label: string;
  value: T;
  options: MenuOption<T>[];
  onChange: (v: T) => void;
  tone?: Tone;
  aiFilled?: boolean;
  disabled?: boolean;
  extra?: { label: string; onPress: () => void };
  icon?: IconName;
  /** Dashed border: To book and Idea (a second, non-colour cue). */
  dashed?: boolean;
  /** Tinted background (Booked, To book). */
  filled?: boolean;
  /** Plain text until clicked (no border or caret), as in the details panel's Entry type row. */
  plain?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label ?? value;
  const t = TONES[tone];
  const ink = tone === 'neutral' ? colors.ink : t.fg;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
        accessibilityHint={disabled ? undefined : 'Opens a list of choices'}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed, hovered }: PressState) => [
          styles.chip,
          plain && styles.chipPlain,
          tone !== 'neutral' && { borderColor: t.line },
          filled && { backgroundColor: t.bg },
          dashed && styles.dashed,
          hovered && !disabled && !filled && styles.chipHover,
          pressed && !disabled && styles.chipPress,
        ]}
      >
        {aiFilled ? <AiDot /> : null}
        {icon ? <Icon name={icon} size={13} color={ink} strokeWidth={2} /> : null}
        <Text style={[styles.chipText, { color: ink }]}>{current}</Text>
        {disabled || plain ? null : <Icon name="caret" size={11} color={colors.mute} strokeWidth={2} />}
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
                  style={({ hovered, pressed }: PressState) => [styles.menuItem, (hovered || o.value === value) && styles.menuItemOn, pressed && styles.chipPress]}
                >
                  <View style={styles.menuRow}>
                    <View style={{ width: 16 }}>{o.value === value ? <Icon name="check" size={14} color={colors.accent} strokeWidth={2.2} /> : null}</View>
                    <Text style={styles.menuItemText}>{o.label}</Text>
                  </View>
                  {o.hint ? <Text style={[styles.hint, { paddingLeft: 24 }]}>{o.hint}</Text> : null}
                </Pressable>
              ))}
              {extra ? (
                <Pressable
                  accessibilityRole="menuitem"
                  onPress={() => {
                    setOpen(false);
                    extra.onPress();
                  }}
                  style={({ hovered }: PressState) => [styles.menuItem, hovered && styles.menuItemOn]}
                >
                  <Text style={[styles.menuItemText, { color: colors.accent, paddingLeft: 24 }]}>{extra.label}</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/** A teal text button ("+ Add detail") that opens a short list of actions. */
export function ActionMenu({ label, icon = 'add', title, items }: { label: string; icon?: IconName; title?: string; items: { label: string; onPress: () => void }[] }) {
  const [open, setOpen] = useState(false);
  // The chosen item runs only after the list has closed: closing gives the focus back to the
  // button, which would otherwise take it from a box the item just opened (and close that box).
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const fn = pending.current;
    pending.current = null;
    if (fn) setTimeout(fn, 0);
  };
  if (!items.length) return null;
  return (
    <>
      <Button label={label} icon={icon} variant="link" compact onPress={() => setOpen(true)} accessibilityHint="Opens a list" />
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)} onDismiss={runPending}>
        <Pressable accessibilityLabel="Close list" style={styles.menuBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => undefined} accessibilityRole="menu">
            <Text style={styles.menuTitle}>{title ?? label}</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {items.map((it) => (
                <Pressable
                  key={it.label}
                  accessibilityRole="menuitem"
                  onPress={() => {
                    pending.current = it.onPress;
                    setOpen(false);
                    // In case the closing is not reported (it is on the web): run it after the fade.
                    setTimeout(runPending, 350);
                  }}
                  style={({ hovered, pressed }: PressState) => [styles.menuItem, hovered && styles.menuItemOn, pressed && styles.chipPress]}
                >
                  <Text style={styles.menuItemText}>{it.label}</Text>
                </Pressable>
              ))}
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
            <IconButton label="Close" icon="close" onPress={onClose} />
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
          <Button label="Cancel" variant="secondary" compact onPress={onCancel} />
          <Button label={confirmLabel} variant={danger ? 'danger' : 'primary'} compact onPress={onConfirm} busy={busy} />
        </>
      }
    >
      <Text style={styles.body}>{message}</Text>
    </Dialog>
  );
}

/**
 * Small square icon button with a tooltip-style accessible label. `tone="accent"` is for row
 * actions that open something (directions, call, website): teal, because it is clickable.
 */
export function IconButton({
  label,
  glyph,
  icon,
  onPress,
  tone = 'neutral',
  disabled,
  onDark,
}: {
  label: string;
  glyph?: string;
  icon?: IconName;
  onPress: () => void;
  tone?: 'neutral' | 'accent';
  disabled?: boolean;
  /** On the dark sidebar or top bar. */
  onDark?: boolean;
}) {
  const ink = onDark ? colors.sideInk : tone === 'accent' ? colors.accent : colors.mute;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      // Web tooltip.
      {...({ title: label } as object)}
      style={({ hovered, pressed }: PressState) => [
        styles.iconButton,
        hovered && !disabled && { backgroundColor: onDark ? colors.sideHover : colors.sel },
        pressed && !disabled && { backgroundColor: onDark ? colors.sidePress : colors.press },
        disabled && styles.disabled,
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={ink} /> : <Text style={[styles.iconGlyph, { color: ink }]}>{glyph}</Text>}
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
          style={({ hovered }: PressState) => [styles.segment, hovered && o.value !== value && { backgroundColor: colors.press }, o.value === value && styles.segmentOn]}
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
      style={({ hovered }: PressState) => [styles.toggle, hovered && !on && styles.chipHover, on && styles.toggleOn]}
    >
      {on ? <Icon name="check" size={12} color="#ffffff" strokeWidth={2.4} /> : null}
      <Text style={[styles.chipText, on && { color: '#ffffff' }]}>{label}</Text>
    </Pressable>
  );
}

/** A checkbox with its label; the whole line is the target. */
export function Checkbox({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={() => onChange(!checked)}
      style={({ hovered }: PressState) => [styles.checkRow, hovered && { backgroundColor: colors.hover }]}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>{checked ? <Icon name="check" size={12} color="#ffffff" strokeWidth={2.6} /> : null}</View>
      <Text style={styles.checkText}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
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
  body: { fontFamily: font.family, fontSize: 14, color: colors.ink, lineHeight: 20 },
  mute: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
});

const inputHeight = dense ? 32 : control;

const styles = StyleSheet.create({
  button: {
    minHeight: dense ? 32 : control,
    paddingHorizontal: space.md,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  compact: { minHeight: control, paddingHorizontal: 10 },
  buttonInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  disabled: { opacity: 0.45 },
  buttonText: { fontFamily: font.family, fontSize: 13, fontWeight: '600' },
  field: { gap: 3, minWidth: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontFamily: font.family, fontSize: 12, fontWeight: '600', color: colors.mute },
  input: {
    minHeight: inputHeight,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 6,
    paddingHorizontal: space.sm,
    fontFamily: font.family,
    fontSize: 14,
    color: colors.ink,
    backgroundColor: colors.card,
  },
  multiline: { minHeight: 64, paddingVertical: 6, textAlignVertical: 'top' },
  inputError: { borderColor: colors.red },
  error: { fontFamily: font.family, fontSize: 12, color: colors.red },
  hint: { fontFamily: font.family, fontSize: 11.5, color: colors.mute },
  aiDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.amber },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 6, paddingHorizontal: space.sm, paddingVertical: 6 },
  info: { backgroundColor: colors.hover },
  errorBox: { backgroundColor: colors.redBg },
  success: { backgroundColor: colors.greenBg },
  warn: { backgroundColor: colors.amberBg },
  noticeText: { flex: 1, fontFamily: font.family, fontSize: 12.5, color: colors.ink, lineHeight: 18 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1, alignSelf: 'flex-start' },
  badgeText: { fontFamily: font.family, fontSize: 11.5, fontWeight: '600' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: dense ? 24 : control,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  dashed: { borderStyle: 'dashed' },
  chipPlain: { borderColor: 'transparent', backgroundColor: 'transparent', paddingHorizontal: 4 },
  chipHover: { backgroundColor: colors.hover },
  chipPress: { backgroundColor: colors.sel },
  chipText: { fontFamily: font.family, fontSize: 12.5, fontWeight: '500', color: colors.ink },
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(15,44,47,0.18)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  menu: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: space.xs,
    shadowColor: colors.ink,
    shadowOpacity: 0.15,
    shadowRadius: 16,
  },
  menuTitle: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, paddingHorizontal: space.md, paddingVertical: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  menuItem: { minHeight: dense ? 30 : control, justifyContent: 'center', paddingHorizontal: space.sm },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menuItemOn: { backgroundColor: colors.sel },
  menuItemText: { fontFamily: font.family, fontSize: 14, color: colors.ink },
  dialogBackdrop: { flex: 1, backgroundColor: 'rgba(15,44,47,0.3)', alignItems: 'center', justifyContent: 'center', padding: space.md },
  dialog: {
    width: '100%',
    maxHeight: '92%',
    backgroundColor: colors.card,
    borderRadius: 10,
    overflow: 'hidden',
  },
  dialogHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  dialogTitle: { fontFamily: font.family, fontSize: 16, fontWeight: '700', color: colors.ink },
  dialogBody: { padding: space.lg, gap: space.md },
  dialogFoot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space.sm,
    padding: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  body: { fontFamily: font.family, fontSize: 14, color: colors.ink, lineHeight: 20 },
  iconButton: { width: control, height: control, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  iconGlyph: { fontSize: 18, color: colors.mute, lineHeight: 20 },
  segmented: { flexDirection: 'row', backgroundColor: colors.seg, borderRadius: 7, padding: 2, alignSelf: 'flex-start' },
  segment: { minHeight: dense ? 24 : control - 4, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 5 },
  segmentOn: { backgroundColor: colors.card, shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 2 },
  segmentText: { fontFamily: font.family, fontSize: 12.5, color: colors.mute, fontWeight: '500' },
  segmentTextOn: { color: colors.ink, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: dense ? 24 : control, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.line },
  toggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: dense ? 28 : control, paddingHorizontal: 4, borderRadius: 6, alignSelf: 'flex-start' },
  checkBox: { width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkText: { fontFamily: font.family, fontSize: 14, color: colors.ink },
  sectionTitle: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
});
