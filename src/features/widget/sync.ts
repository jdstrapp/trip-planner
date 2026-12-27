// The website has no Home Screen widget; the iPhone version is sync.native.ts.
import type { widgetTimeline } from '@/domain/widget';

export function syncWidget(_opts: Parameters<typeof widgetTimeline>[0]): void {}
export function clearWidget(): void {}
