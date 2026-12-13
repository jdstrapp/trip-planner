// Addresses added without a Google lookup (by Claude through the connector) are looked up once,
// one at a time, while the trip is open (change G). A failed lookup is saved as "failed", so it is
// not repeated; the owner can look it up again from the details panel. Renders nothing.
import { useEffect, useRef } from 'react';

import type { Entry } from '@/data/models';
import { needsAutoLookup } from './findAll';

export function AutoLookup({ entries, lookUp }: { entries: Entry[]; lookUp: (e: Entry) => Promise<unknown> }) {
  const tried = useRef(new Set<string>());
  const busy = useRef(false);
  const run = useRef(lookUp);
  useEffect(() => {
    run.current = lookUp;
  });
  useEffect(() => {
    if (busy.current) return;
    const next = entries.find((e) => needsAutoLookup(e) && !tried.current.has(e.id));
    if (!next) return;
    tried.current.add(next.id);
    busy.current = true;
    run.current(next)
      .catch(() => undefined)
      .finally(() => {
        busy.current = false;
      });
  }, [entries]);
  return null;
}
