import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { mealPicks, type Entry, type EntryPayload, type PlaceGuidePatch, type Profile, type TripPayload } from './models';
import { fetchEntryEvents, fetchGoogleStatus, fetchTripCalendar, soonSync, type TripCalendar } from './gcal';
import { withNewTimes } from './optimistic';
import * as repo from './repository';

export const keys = {
  profile: ['profile'] as const,
  trips: ['trips'] as const,
  trip: (id: string) => ['trip', id] as const,
  entries: (tripId: string) => ['entries', tripId] as const,
  guides: (tripId: string) => ['guides', tripId] as const,
  publicTrip: (slug: string) => ['public-trip', slug] as const,
  google: ['google-status'] as const,
  calendar: (tripId: string) => ['trip-calendar', tripId] as const,
  calendarEvents: (tripId: string) => ['trip-calendar', tripId, 'events'] as const,
};

export function useProfile() {
  return useQuery({ queryKey: keys.profile, queryFn: repo.fetchProfile });
}

/** Lunch and Dinner as one-click times, from the owner's meal-time preferences. */
export function useMealPicks() {
  return mealPicks(useProfile().data?.ui_preferences);
}

export function useTimeFormat(): Profile['time_format'] {
  return useProfile().data?.time_format ?? '24h';
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof repo.updateProfile>[1] }) =>
      repo.updateProfile(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.profile }),
  });
}

export function useTrips() {
  return useQuery({ queryKey: keys.trips, queryFn: repo.fetchTrips });
}

export function useTrip(id: string) {
  return useQuery({ queryKey: keys.trip(id), queryFn: () => repo.fetchTrip(id), enabled: !!id });
}

export function useEntries(tripId: string) {
  return useQuery({ queryKey: keys.entries(tripId), queryFn: () => repo.fetchEntries(tripId), enabled: !!tripId });
}

/** After any write: places, days, summaries and entries may all have changed. */
function useInvalidateTrip() {
  const qc = useQueryClient();
  return (tripId?: string) => {
    // With Google Calendar sync on, the change goes to Google a few seconds later.
    if (tripId && qc.getQueryData<TripCalendar>(keys.calendar(tripId))?.enabled) {
      soonSync(tripId, () => void qc.invalidateQueries({ queryKey: keys.calendar(tripId) }));
    }
    return Promise.all([
      qc.invalidateQueries({ queryKey: keys.trips }),
      tripId ? qc.invalidateQueries({ queryKey: keys.trip(tripId) }) : null,
      tripId ? qc.invalidateQueries({ queryKey: keys.entries(tripId) }) : null,
    ]);
  };
}

/** Which entries have a Google event (only while sync is on). */
export function useEntryEvents(tripId: string, on: boolean) {
  return useQuery({ queryKey: keys.calendarEvents(tripId), queryFn: () => fetchEntryEvents(tripId), enabled: on, staleTime: 30_000 });
}

export function useGoogleStatus() {
  return useQuery({ queryKey: keys.google, queryFn: fetchGoogleStatus });
}

/** The trip's Google Calendar sync status; refreshed every minute while sync is on. */
export function useTripCalendar(tripId: string) {
  return useQuery({
    queryKey: keys.calendar(tripId),
    queryFn: () => fetchTripCalendar(tripId),
    enabled: !!tripId,
    refetchInterval: (q) => (q.state.data?.enabled ? 60_000 : false),
  });
}

export function useSaveTrip() {
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: (p: TripPayload) => repo.saveTrip(p),
    onSuccess: (id) => invalidate(id),
  });
}

export function useSetTripArchived() {
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => repo.setTripArchived(id, archived),
    onSuccess: (_r, v) => invalidate(v.id),
  });
}

/**
 * Saving an existing entry shows its new times at once (an optimistic update), so a calendar drag
 * lands where it was dropped instead of jumping back until the server answers. The server's copy
 * replaces it when the save finishes; on an error the old list comes back.
 */
export function useSaveEntry() {
  const qc = useQueryClient();
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: (p: EntryPayload) => repo.saveEntry(p),
    onMutate: async (p) => {
      if (!p.id) return { prev: undefined };
      const key = keys.entries(p.trip_id);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Entry[]>(key);
      if (prev) qc.setQueryData<Entry[]>(key, prev.map((e) => (e.id === p.id ? withNewTimes(e, p) : e)));
      return { prev };
    },
    onError: (_e, p, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.entries(p.trip_id), ctx.prev);
    },
    onSettled: (_id, _e, p) => invalidate(p.trip_id),
  });
}

export function useSetEntryArchived(tripId: string) {
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => repo.setEntryArchived(id, archived),
    onSuccess: () => invalidate(tripId),
  });
}

export function usePlaceGuides(tripId: string) {
  return useQuery({ queryKey: keys.guides(tripId), queryFn: () => repo.fetchPlaceGuides(tripId), enabled: !!tripId });
}

export function useSavePlaceGuide(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ placeKey, patch }: { placeKey: string; patch: PlaceGuidePatch }) => repo.savePlaceGuide(tripId, placeKey, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.guides(tripId) }),
  });
}

export function useDeleteEntry(tripId: string) {
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: (id: string) => repo.deleteEntry(id),
    onSuccess: () => invalidate(tripId),
  });
}

/** Publish or unpublish (Phase 6); the trip reloads with its new address. */
export function usePublishTrip(tripId: string) {
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: (publish: boolean) => (publish ? repo.publishTrip(tripId) : repo.unpublishTrip(tripId).then(() => null)),
    onSuccess: () => invalidate(tripId),
  });
}

/** A published trip as visitors see it; null when there is none at that address. */
export function usePublicTrip(slug: string) {
  return useQuery({ queryKey: keys.publicTrip(slug), queryFn: () => repo.fetchPublicTrip(slug), enabled: !!slug, retry: 1 });
}
