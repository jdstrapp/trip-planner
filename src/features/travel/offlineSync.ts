// The offline copy is for the iPhone only (offlineSync.native.ts); the website loads live.
import type { QueryClient } from '@tanstack/react-query';

export function startOfflineCopy(_client: QueryClient): () => void {
  return () => undefined;
}
export async function clearOfflineCopy(): Promise<void> {}
export async function offlineSavedAt(): Promise<string | null> {
  return null;
}
