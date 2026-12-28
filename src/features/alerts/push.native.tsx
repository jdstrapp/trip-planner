// Push notifications on the iPhone (V3.3 part 3a). The phone's Expo push address is saved in
// push_devices (the owner's own rows, RLS) so the server can send briefings and urgent alerts.
// Permission is asked only when the owner turns notifications on in Settings; after that the
// address is refreshed quietly at each start. Tapping a notification opens the trip on its
// briefings and alerts; the nearby-alert buttons are handled here too (part 3c).
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import * as TaskManager from 'expo-task-manager';
import { useEffect, useRef } from 'react';

import { supabase } from '@/data/supabase/client';
import { pushData } from '@/domain/alertMarks';
import { useAuth } from '@/providers/AuthProvider';
import { markWidget } from '@/features/widget/sync';
import { handleNearbyAction } from './nearby';

export type PushState = 'on' | 'off' | 'denied' | 'unavailable';

// While the app is open, notifications still show as a banner.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// A briefing or an alert arrived: iOS runs this even with the app closed (unless you swiped the app
// away), and the widget gets its mark (change request 88).
const WIDGET_TASK = 'trip-planner.widget-mark';
TaskManager.defineTask<Notifications.NotificationTaskPayload>(WIDGET_TASK, async ({ data, error }) => {
  if (error || !data || 'actionIdentifier' in data) return;
  const d = pushData(data.data);
  await markWidget(d.type, d.trip_id);
});
void Notifications.registerTaskAsync(WIDGET_TASK).catch(() => undefined);

const projectId = () => (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

async function saveToken(): Promise<boolean> {
  const id = projectId();
  if (!id || !Device.isDevice) return false;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return false;
  const { error } = await supabase.from('push_devices').upsert({ token, owner_id: user.user.id, platform: 'ios', last_seen_at: new Date().toISOString() }, { onConflict: 'token' });
  return !error;
}

export async function pushState(): Promise<PushState> {
  if (!Device.isDevice) return 'unavailable';
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return 'on';
  return p.canAskAgain ? 'off' : 'denied';
}

/** Asks for permission (once; after a No, iOS Settings is the only way) and saves the address. */
export async function enablePush(): Promise<PushState> {
  if (!Device.isDevice) return 'unavailable';
  let p = await Notifications.getPermissionsAsync();
  if (!p.granted && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
  if (!p.granted) return p.canAskAgain ? 'off' : 'denied';
  await saveToken();
  return 'on';
}

type Data = { type?: string; trip_id?: string; id?: string; entry_id?: string };

export function PushListener() {
  const router = useRouter();
  const { session } = useAuth();
  const last = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  // Refresh the saved address quietly when notifications are already allowed.
  useEffect(() => {
    if (!session) return;
    void Notifications.getPermissionsAsync().then((p) => (p.granted ? saveToken() : false)).catch(() => false);
  }, [session]);

  useEffect(() => {
    if (!last || !session) return;
    const key = `${last.notification.request.identifier}:${last.actionIdentifier}`;
    if (handled.current === key) return;
    handled.current = key;
    const data = (last.notification.request.content.data ?? {}) as Data;
    if (data.type === 'nearby') {
      void handleNearbyAction(last.actionIdentifier, data, (tripId, entryId, go) => router.push({ pathname: '/trip/[id]', params: go ? { id: tripId, entry: entryId, go: '1' } : { id: tripId, entry: entryId } }));
      return;
    }
    if ((data.type === 'briefing' || data.type === 'alert') && data.trip_id) {
      router.push({ pathname: '/trip/[id]', params: { id: data.trip_id, open: 'alerts' } });
    }
  }, [last, session, router]);

  return null;
}
