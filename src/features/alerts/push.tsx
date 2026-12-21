// Website and other platforms: no push notifications (briefings and alerts show on the trip).
export type PushState = 'on' | 'off' | 'denied' | 'unavailable';

export async function pushState(): Promise<PushState> {
  return 'unavailable';
}

export async function enablePush(): Promise<PushState> {
  return 'unavailable';
}

export function PushListener() {
  return null;
}
