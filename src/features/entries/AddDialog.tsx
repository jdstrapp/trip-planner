import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button, Dialog, Field, MenuChip, Segmented, text } from '@/components/ui';
import { STANDARD_TYPES } from '@/domain/entryTypes';
import { titleFromUrl } from '@/domain/quickAdd';
import { space } from '@/theme/tokens';

export type AddStart =
  | { via: 'manual'; title: string; type: string }
  | { via: 'link'; url: string; title: string; type: string };

type Tab = 'link' | 'manual' | 'claude';

/**
 * Full Add: explains the three ways to add (paste a link, enter manually, ask Claude in V2)
 * and hands over to the details editor with every field available.
 */
export function AddDialog({
  visible,
  onClose,
  onStart,
  initial,
}: {
  visible: boolean;
  onClose: () => void;
  onStart: (start: AddStart) => void;
  initial?: { tab?: 'link' | 'manual'; url?: string; title?: string; type?: string };
}) {
  const [tab, setTab] = useState<Tab>('manual');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<string>('Sites');
  const [error, setError] = useState<string | undefined>();

  // Reset the form each time the dialog opens (adjusting state during render, not in an effect).
  const [openedWith, setOpenedWith] = useState<{ visible: boolean; initial: typeof initial }>({ visible: false, initial: undefined });
  if (openedWith.visible !== visible || openedWith.initial !== initial) {
    setOpenedWith({ visible, initial });
    if (visible) {
      setTab(initial?.tab ?? (initial?.url ? 'link' : 'manual'));
      setUrl(initial?.url ?? '');
      setTitle(initial?.title ?? '');
      setType(initial?.type ?? 'Sites');
      setError(undefined);
    }
  }

  function next() {
    if (tab === 'link') {
      const u = url.trim();
      if (!/^https?:\/\/\S+$/i.test(u)) {
        setError('Paste a full link starting with https://');
        return;
      }
      onStart({ via: 'link', url: u, title: titleFromUrl(u), type });
    } else {
      if (!title.trim()) {
        setError('Enter a name.');
        return;
      }
      onStart({ via: 'manual', title: title.trim(), type });
    }
  }

  return (
    <Dialog
      visible={visible}
      title="Add an entry"
      onClose={onClose}
      footer={
        tab === 'claude' ? (
          <Button label="Close" variant="secondary" onPress={onClose} />
        ) : (
          <>
            <Button label="Cancel" variant="secondary" onPress={onClose} />
            <Button label="Continue" onPress={next} />
          </>
        )
      }
    >
      <Segmented<Tab>
        label="How to add"
        value={tab}
        onChange={(v) => {
          setTab(v);
          setError(undefined);
        }}
        options={[
          { value: 'link', label: 'Paste a link' },
          { value: 'manual', label: 'Enter manually' },
          { value: 'claude', label: 'Ask Claude' },
        ]}
      />
      {tab === 'link' ? (
        <View style={{ gap: space.md }}>
          <Field
            label="Link"
            value={url}
            onChangeText={(v) => {
              setUrl(v);
              setError(undefined);
            }}
            placeholder="https://"
            autoCapitalize="none"
            autoCorrect={false}
            inputMode="url"
            error={error}
            autoFocus
          />
          <Text style={text.mute}>
            The link is kept as the entry&apos;s source. A name is guessed from the link and marked for review. To fill in
            the rest from the page, ask Claude in a chat, for example &ldquo;Fill in the details of Café Lua in my Lisbon
            trip from its link.&rdquo;
          </Text>
        </View>
      ) : null}
      {tab === 'manual' ? (
        <View style={{ gap: space.md }}>
          <Field
            label="Name"
            value={title}
            onChangeText={(v) => {
              setTitle(v);
              setError(undefined);
            }}
            error={error}
            autoFocus
            onSubmitEditing={next}
          />
          <View style={{ gap: space.xs }}>
            <Text style={{ fontSize: 13, fontWeight: '600' }}>Type</Text>
            <MenuChip label="Type" value={type} onChange={setType} options={STANDARD_TYPES.map((t) => ({ value: t, label: t }))} />
          </View>
          <Text style={text.mute}>Continue to fill in dates, booking details and anything else.</Text>
        </View>
      ) : null}
      {tab === 'claude' ? (
        <View style={{ gap: space.md }}>
          <Text style={text.body}>
            You can add and change entries from any Claude chat, for example &ldquo;Add Plum Rain Dumplings to my
            Lisbon trip, dinner on May 4 at 7 pm,&rdquo; or &ldquo;Find the address, phone and opening hours of the
            entries I added today.&rdquo; Anything Claude adds is marked To check for you to review.
          </Text>
          <Text style={text.mute}>
            To connect: in Claude, open Settings, then Connectors, add a custom connector with the Trip Planner address,
            and approve it here when asked. Connected apps in the top bar shows what is connected.
          </Text>
        </View>
      ) : null}
    </Dialog>
  );
}
