// True inside the public page (Phase 6): nothing there may call the owner-only services (travel
// times, airport lookups), which need a signed-in owner and cost money.
import { createContext, useContext } from 'react';

export const PublicMode = createContext(false);

export function usePublicMode(): boolean {
  return useContext(PublicMode);
}
