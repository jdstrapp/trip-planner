import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { EntryPayload, PlaceGuidePatch, Profile, TripPayload } from './models';
import * as repo from './repository';

export const keys = {
  profile: ['profile'] as const,
  trips: ['trips'] as const,
  trip: (id: string) => ['trip', id] as const,
  entries: (tripId: string) => ['entries', tripId] as const,
  guides: (tripId: string) => ['guides', tripId] as const,
};

export function useProfile() {
  return useQuery({ queryKey: keys.profile, queryFn: repo.fetchProfile });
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
  return (tripId?: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.trips }),
      tripId ? qc.invalidateQueries({ queryKey: keys.trip(tripId) }) : null,
      tripId ? qc.invalidateQueries({ queryKey: keys.entries(tripId) }) : null,
    ]);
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

export function useSaveEntry() {
  const invalidate = useInvalidateTrip();
  return useMutation({
    mutationFn: (p: EntryPayload) => repo.saveEntry(p),
    onSuccess: (_id, p) => invalidate(p.trip_id),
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
