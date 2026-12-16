// Pieces shared by the trip screen's views: alert lines, link buttons and the undo toast.
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { DayIssue, QuickFix } from '@/domain/alerts';
import { colors, font, grey, space, teal } from '@/theme/tokens';

/** One alert line: text plus Fix (overlaps), Open, or Add. */
export function IssueLine({
  issue,
  fixes,
  onFix,
  onOpen,
  onDay,
  onAdd,
  prefix,
}: {
  issue: DayIssue;
  fixes?: QuickFix[];
  onFix?: (f: QuickFix) => void;
  onOpen?: (id: string) => void;
  onDay?: () => void;
  onAdd?: () => void;
  prefix?: string;
}) {
  // A flexible time running into another: a quiet grey note, not an amber alert.
  const soft = issue.kind === 'overlap' && issue.soft;
  return (
    <View accessibilityRole={soft ? undefined : 'alert'} style={[styles.issue, issue.kind === 'night' && styles.issueNight, soft && styles.issueSoft]}>
      <Text style={[styles.issueIcon, soft && { color: colors.mute }]}>{soft ? '~' : '!'}</Text>
      <Text style={styles.issueText}>
        {prefix ? `${prefix}: ` : ''}
        {issue.text}
      </Text>
      {onDay ? <LinkButton label="Go to day" onPress={onDay} /> : null}
      {issue.kind === 'overlap' && fixes?.length && onFix ? (
        <FixMenu fixes={fixes} onFix={onFix} />
      ) : issue.kind === 'overlap' && onOpen ? (
        <LinkButton label="Open" onPress={() => onOpen(issue.a.id)} />
      ) : !onDay && onAdd ? (
        <LinkButton label="Add" onPress={onAdd} />
      ) : null}
    </View>
  );
}

function FixMenu({ fixes, onFix }: { fixes: QuickFix[]; onFix: (f: QuickFix) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <LinkButton label="Fix ▾" onPress={() => setOpen(true)} hint="Shows ways to resolve this overlap" />
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Close list" style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => undefined} accessibilityRole="menu">
            <Text style={styles.menuTitle}>Fix overlap</Text>
            {fixes.map((f) => (
              <Pressable
                key={f.label}
                accessibilityRole="menuitem"
                onPress={() => {
                  setOpen(false);
                  onFix(f);
                }}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.menuItem, hovered && { backgroundColor: colors.sel }]}
              >
                <Text style={styles.menuText}>{f.label}</Text>
              </Pressable>
            ))}
            <Text style={styles.menuNote}>Booked entries and tour nights are never moved. You can undo any fix.</Text>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export function LinkButton({ label, onPress, hint }: { label: string; onPress: () => void; hint?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      hitSlop={8}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.link, hovered && { backgroundColor: colors.hover }]}
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}
/** Short message at the bottom of the screen, with an optional Undo. */
export function Toast({ message, onUndo, onDone }: { message: string | null; onUndo?: () => void; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 8000);
    return () => clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.toast}>
      <Text style={styles.toastText}>{message}</Text>
      {onUndo ? (
        <Pressable accessibilityRole="button" onPress={onUndo} style={styles.toastBtn}>
          <Text style={styles.toastUndo}>Undo</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDone} style={styles.toastBtn}>
        <Text style={styles.toastX}>×</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  issue: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', backgroundColor: colors.amberBg, borderRadius: 8, paddingHorizontal: space.md, paddingVertical: 6, minHeight: 40 },
  issueNight: { backgroundColor: colors.redBg },
  issueSoft: { backgroundColor: colors.hover, minHeight: 32, paddingVertical: 3 },
  issueIcon: { fontFamily: font.family, fontWeight: '800', color: colors.amber, width: 12, textAlign: 'center' },
  issueText: { fontFamily: font.family, fontSize: 14, color: colors.ink, flex: 1, minWidth: 160 },
  link: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 6 },
  linkText: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.accent },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  menu: { width: '100%', maxWidth: 420, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.line, paddingVertical: space.sm },
  menuTitle: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, paddingHorizontal: space.md, paddingBottom: space.xs, textTransform: 'uppercase' },
  menuItem: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md },
  menuText: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  menuNote: { fontFamily: font.family, fontSize: 12, color: colors.mute, paddingHorizontal: space.md, paddingTop: space.sm },
  toast: { position: 'absolute', left: space.lg, right: space.lg, bottom: space.lg, alignSelf: 'center', maxWidth: 560, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: grey[900], borderRadius: 10, paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.xs, minHeight: 48 },
  toastText: { fontFamily: font.family, fontSize: 14, color: grey[50], flex: 1 },
  toastBtn: { minHeight: 40, minWidth: 40, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.sm },
  toastUndo: { fontFamily: font.family, fontSize: 14, fontWeight: '700', color: teal[200] },
  toastX: { fontSize: 20, color: grey[300] },
});
