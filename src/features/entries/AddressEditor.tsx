// Address box with place suggestions (Phase 5). Typing shows up to five suggestions from Google,
// asked only after a pause so the daily limit lasts. Choosing one gives an exact pin; Enter or
// clicking away saves what was typed, and the app then looks it up (exact or approximate pin).
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { newSessionToken, suggestPlaces, type LatLng, type Suggestion } from '@/data/maps';
import { colors, font, space } from '@/theme/tokens';

const PAUSE_MS = 450;
const MIN_CHARS = 4;
const BLUR_WAIT_MS = 300;

export function AddressEditor({
  label,
  value,
  onChangeText,
  onPick,
  onCommit,
  onCancel,
  near,
  error,
  inputStyle,
  searchFor,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  /** A suggestion was chosen: its place id and the session it belongs to. */
  onPick: (s: Suggestion, sessionToken: string) => void;
  /** Enter or clicking away with typed text. */
  onCommit: () => void;
  onCancel: () => void;
  near?: LatLng | null;
  error?: string;
  inputStyle?: object;
  /** Opened to find a place: show suggestions for this text straight away. */
  searchFor?: string;
}) {
  const [session] = useState(newSessionToken);
  const [list, setList] = useState<Suggestion[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  // Suggestions follow the owner's typing; before any typing, only a "find on map" search.
  const [userTyped, setUserTyped] = useState(false);
  const ended = useRef(false);
  const picking = useRef(false);
  // Password managers (1Password, LastPass, the browser) treat a box called "Address" as a form
  // to fill in and pop up over the suggestions. This box is a place search, not a form. The
  // "ignore me" marks go on as the box is created, and only then does it take the focus: a
  // manager looks at the box the moment it is focused.
  const box = useCallback((node: ComponentRef<typeof TextInput> | null) => {
    const el = node as unknown as HTMLInputElement | null;
    if (Platform.OS !== 'web' || !el?.setAttribute) return;
    for (const [k, v] of [['autocomplete', 'off'], ['data-1p-ignore', 'true'], ['data-lpignore', 'true'], ['data-bwignore', 'true'], ['data-form-type', 'other'], ['name', 'place-search'], ['type', 'search']]) el.setAttribute(k, v);
    el.focus();
  }, []);
  const end = (fn: () => void) => {
    if (ended.current) return;
    ended.current = true;
    fn();
  };

  // Suggestions after a pause in typing (for the opening text only when asked to find a place).
  const query = userTyped ? value : searchFor ?? '';
  useEffect(() => {
    if (query.trim().length < MIN_CHARS) return;
    let live = true;
    const t = setTimeout(() => {
      suggestPlaces(query.trim(), session, near)
        .then((s) => {
          if (!live) return;
          setList(s);
          setActive(-1);
          setProblem(null);
        })
        .catch((e: Error) => live && setProblem(e.message));
    }, PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // near is a fresh object each render; the text and session decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, session]);

  const shown = query.trim().length >= MIN_CHARS ? list : [];
  const pick = (s: Suggestion) => end(() => onPick(s, session));

  return (
    <View style={styles.wrap}>
      <TextInput
        ref={box}
        autoFocus={Platform.OS !== 'web'}
        autoComplete="off"
        accessibilityLabel={`${label}: search for a place`}
        value={value}
        onChangeText={(v) => {
          setUserTyped(true);
          onChangeText(v);
        }}
        placeholder="Type an address or a place name"
        placeholderTextColor={colors.faint}
        onFocus={() => {
          ended.current = false;
        }}
        onSubmitEditing={() => (active >= 0 && shown[active] ? pick(shown[active]) : end(onCommit))}
        // Pressing a suggestion takes the focus away from this box first. Wait a moment before
        // saving the typed text, so the press on a suggestion always arrives first and wins.
        onBlur={() => {
          setTimeout(() => {
            if (!picking.current) end(onCommit);
          }, BLUR_WAIT_MS);
        }}
        onKeyPress={(e) => {
          const ev = e.nativeEvent as { key: string };
          const stop = () => (e as unknown as { preventDefault?: () => void }).preventDefault?.();
          if (ev.key === 'Escape') {
            stop();
            end(onCancel);
          } else if (ev.key === 'ArrowDown' && shown.length) {
            stop();
            setActive((i) => Math.min(i + 1, shown.length - 1));
          } else if (ev.key === 'ArrowUp' && shown.length) {
            stop();
            setActive((i) => Math.max(i - 1, -1));
          }
        }}
        style={[inputStyle, !!error && { borderColor: colors.red }]}
      />
      {shown.length ? (
        <View accessibilityRole="list" style={styles.list}>
          {shown.map((s, i) => (
            <Pressable
              key={s.placeId}
              accessibilityRole="button"
              accessibilityLabel={`Use ${s.text}`}
              // Choose on press-down, before the box loses focus, so the click can never be
              // overtaken by the save-on-leaving. (Enter on a focused suggestion uses onPress.)
              onPressIn={() => {
                picking.current = true;
                pick(s);
              }}
              onPress={() => pick(s)}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.item, (hovered || i === active) && styles.itemOn]}
            >
              <Icon name="pin" size={14} color={colors.mute} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.main} numberOfLines={1}>
                  {s.main}
                </Text>
                {s.secondary ? (
                  <Text style={styles.secondary} numberOfLines={1}>
                    {s.secondary}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
          <Text style={styles.credit}>Suggestions by Google</Text>
        </View>
      ) : null}
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : problem ? (
        <Text style={styles.tip}>{problem} You can still type the address.</Text>
      ) : (
        <Text style={styles.tip}>Choose a suggestion for an exact pin · Enter saves what you typed · Esc cancels</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 4, minWidth: 0 },
  list: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, backgroundColor: colors.card, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingVertical: 6 },
  itemOn: { backgroundColor: colors.accentTint },
  main: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  secondary: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  credit: { fontFamily: font.family, fontSize: 10, color: colors.mute, textAlign: 'right', paddingHorizontal: space.sm, paddingBottom: 4 },
  tip: { fontFamily: font.family, fontSize: 11, color: colors.mute },
  error: { fontFamily: font.family, fontSize: 12, color: colors.red },
});
