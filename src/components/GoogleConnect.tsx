// Account and preferences > Google Calendar (V1.2, docs/15 §7): connect the owner's Google
// account, or disconnect it (the token is revoked and sync stops for every trip; the calendars
// stay in Google).
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';

import { disconnectGoogle, RETURN_KEY, startGoogleSignIn } from '@/data/gcal';
import { useGoogleStatus } from '@/data/hooks';
import { space } from '@/theme/tokens';
import { Button, Notice, text } from './ui';

export function GoogleConnect() {
  const status = useGoogleStatus();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [going, setGoing] = useState(false);
  const disconnect = useMutation({
    mutationFn: disconnectGoogle,
    onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'google-status' || q.queryKey[0] === 'trip-calendar' }),
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not disconnect. Try again.'),
  });

  const connect = async () => {
    setError(null);
    setGoing(true);
    try {
      if (Platform.OS === 'web') sessionStorage.setItem(RETURN_KEY, `${window.location.pathname}${window.location.search}`);
      const url = await startGoogleSignIn();
      window.location.assign(url);
    } catch (e) {
      setGoing(false);
      setError(e instanceof Error ? e.message : 'Could not reach Google. Try again.');
    }
  };

  const s = status.data;
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-end', flexShrink: 1 }}>
      {s?.connected ? (
        <>
          <Text style={text.mute}>{s.email ? `Connected as ${s.email}` : 'Connected'}</Text>
          {s.status === 'error' && s.last_error ? <Notice tone="error">{s.last_error}</Notice> : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {s.status === 'error' ? <Button label="Connect again" compact busy={going} onPress={() => void connect()} /> : null}
            <Button label="Disconnect" variant="link" compact busy={disconnect.isPending} onPress={() => disconnect.mutate()} />
          </View>
        </>
      ) : (
        <Button label="Connect" variant="secondary" compact icon="calendar" busy={going} disabled={status.isPending} onPress={() => void connect()} />
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </View>
  );
}
