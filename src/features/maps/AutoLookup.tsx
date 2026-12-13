// Background work while the trip is open, one entry at a time and once per entry per visit:
// addresses added without a Google lookup (by Claude through the connector, change G), and
// opening hours that are missing or stale before the trip (change N). Renders nothing.
import { useEffect, useRef, useState } from 'react';

import type { Entry } from '@/data/models';

export function AutoLookup({ entries, needs, run }: { entries: Entry[]; needs: (e: Entry) => boolean; run: (e: Entry) => Promise<unknown> }) {
  const tried = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const latest = useRef({ needs, run });
  useEffect(() => {
    latest.current = { needs, run };
  });
  useEffect(() => {
    if (busy) return;
    const next = entries.find((e) => latest.current.needs(e) && !tried.current.has(e.id));
    if (!next) return;
    tried.current.add(next.id);
    setBusy(true);
    latest.current
      .run(next)
      .catch(() => undefined)
      // Done: look for the next one (the entries may not have changed if nothing was saved).
      .finally(() => setBusy(false));
  }, [entries, busy]);
  return null;
}
