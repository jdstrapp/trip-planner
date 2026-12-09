import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { supabase } from '@/data/supabase/client';
import { space } from '@/theme/tokens';
import { Button, Dialog, Notice, text } from './ui';

type Grant = { clientId: string; name: string; grantedAt: string };

async function fetchGrants(): Promise<Grant[]> {
  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) throw error;
  return (data ?? []).map((g) => ({ clientId: g.client.id, name: g.client.name || 'App', grantedAt: g.granted_at }));
}

/** "Connected apps" (V1.1): shows whether Claude is connected and lets the owner disconnect it. */
export function ConnectedApps() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const grants = useQuery({ queryKey: ['oauth-grants'], queryFn: fetchGrants, staleTime: 60_000 });
  const revoke = useMutation({
    mutationFn: async (clientId: string) => {
      const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['oauth-grants'] }),
  });

  const list = grants.data ?? [];
  const label = list.length ? `Connected: ${list.map((g) => g.name).join(', ')}` : 'Connected apps';

  return (
    <>
      <Button label={label} variant="link" compact onPress={() => setOpen(true)} accessibilityHint="Shows apps connected to your trips" />
      <Dialog
        visible={open}
        title="Connected apps"
        onClose={() => setOpen(false)}
        footer={<Button label="Close" variant="secondary" onPress={() => setOpen(false)} />}
      >
        <View style={{ gap: space.md }}>
          {grants.error ? <Notice tone="error">Could not load connected apps. Try again later.</Notice> : null}
          {revoke.error ? <Notice tone="error">Could not disconnect. Try again.</Notice> : null}
          {!grants.isPending && !list.length ? (
            <Text style={text.body}>
              Nothing is connected. To add and change entries from Claude chats, add the Trip Planner connector in
              Claude&rsquo;s settings and approve it here when asked.
            </Text>
          ) : null}
          {list.map((g) => (
            <View key={g.clientId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, justifyContent: 'space-between' }}>
              <View style={{ flexShrink: 1 }}>
                <Text style={text.body}>{g.name}</Text>
                <Text style={text.mute}>Connected {new Date(g.grantedAt).toLocaleDateString()}. Can read and change your trips.</Text>
              </View>
              <Button
                label="Disconnect"
                variant="danger"
                compact
                busy={revoke.isPending && revoke.variables === g.clientId}
                onPress={() => revoke.mutate(g.clientId)}
              />
            </View>
          ))}
        </View>
      </Dialog>
    </>
  );
}
