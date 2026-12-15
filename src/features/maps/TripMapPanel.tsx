// The trip map for a scope, as the main screen and the map pop-out (change H) both show it:
// pins from the shared filter, the day's route, a place's numbers and when to refit the zoom.
import { useMemo } from 'react';

import type { Entry, Place, PlaceGuide, TripDay } from '@/data/models';
import { addDays } from '@/domain/dates';
import { applyFilters, type Filters } from '@/domain/filters';
import { stayForNight } from '@/features/entries/facts';
import { placeNumbers, scopeDays, scopePins } from '@/features/plan/itineraryRules';
import type { Scope } from '@/features/trip/Sidebar';
import { ScopeMap } from './ScopeMap';
import { useDayRoute } from './useDayRoute';

export function TripMapPanel({
  scope,
  places,
  days,
  entries,
  guides,
  filters,
  selectedId,
  onSelect,
  onHide,
  onPopOut,
  height,
  needPins,
  onFindPins,
  findingPins,
  focus,
}: {
  /** Changes on every tap of an entry (see TripMap). */
  focus?: string;
  scope: Scope;
  places: Place[];
  days: TripDay[];
  entries: Entry[];
  guides: PlaceGuide[];
  filters: Filters;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onHide?: () => void;
  onPopOut?: () => void;
  height?: number;
  needPins: number;
  onFindPins: () => void;
  findingPins: string | null;
}) {
  const scopeDay = scope.kind === 'day' ? days.find((d) => d.id === scope.id) : undefined;
  const placeId = scope.kind === 'place' ? scope.id : scopeDay?.place_id ?? null;
  const place = placeId ? places.find((p) => p.id === placeId) : undefined;
  const mode = place ? guides.find((g) => g.place_key === place.place_key)?.travel_mode ?? null : null;
  const shown = useMemo(() => applyFilters(entries, filters), [entries, filters]);
  const route = useDayRoute(scopeDay ?? null, entries, shown, mode, scope.kind === 'day', selectedId);
  const pins = useMemo(() => scopePins(scope, entries, days, filters), [scope, entries, days, filters]);
  const numbers = useMemo(() => (scope.kind === 'place' ? placeNumbers(scopeDays(scope, days), shown) : null), [scope, days, shown]);
  // Keep the zoom for filters and for the next day in the same hotel (owner, Dec 13, 2026).
  const fitKey =
    scope.kind === 'trip'
      ? 'trip'
      : scope.kind === 'place'
        ? `place:${scope.id}`
        : `hotel:${(scopeDay && (stayForNight(entries, scopeDay.date) ?? stayForNight(entries, addDays(scopeDay.date, -1)))?.id) ?? scopeDay?.place_id ?? scope.id}`;
  return (
    <ScopeMap
      scope={scope}
      places={places}
      days={days}
      entries={entries}
      pins={pins.pins}
      fitKey={fitKey}
      hidden={pins.hidden}
      route={scope.kind === 'day' ? route : null}
      numbers={numbers}
      selectedId={selectedId}
      onSelect={onSelect}
      onHide={onHide}
      onPopOut={onPopOut}
      height={height}
      needPins={needPins}
      onFindPins={onFindPins}
      findingPins={findingPins}
      focus={focus}
    />
  );
}
