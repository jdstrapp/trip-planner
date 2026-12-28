// The website has no widget; the iPhone version is sync.native.ts.
import type { widgetTimeline } from '@/domain/widget';

export async function syncWidget(_opts: Omit<Parameters<typeof widgetTimeline>[0], 'legs'>): Promise<void> {}
export async function markWidget(_type: string | undefined, _tripId: string | undefined): Promise<void> {}
export function clearWidget(): void {}
