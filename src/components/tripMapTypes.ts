// Shapes shared by the map component (TripMap.web.tsx) and its stand-in on phones (TripMap.tsx).

export type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  /** Text inside the pin: "H" for a hotel, 1, 2, 3… for stops (none on a small pin). */
  mark: string;
  title: string;
  /** `small`: an Idea or Shortlisted entry, a small unnumbered pin (change M). */
  kind: 'hotel' | 'stop' | 'airport' | 'small';
  /** Name shown beside the pin (hotels and airports), so the map reads without hovering. */
  label?: string;
  approximate?: boolean;
  selected?: boolean;
  /** Pin colour, by the entry's broad kind (hotels are always filled teal). */
  color?: string;
};

/** A route line: Google's encoded road path, or a straight (dashed) path between points. */
export type MapLine = { encoded?: string | null; path?: { lat: number; lng: number }[] };

export type TripMapProps = {
  points: MapPoint[];
  lines?: MapLine[];
  onSelect?: (id: string) => void;
  height?: number;
  label: string;
  /** Where to look when there are no pins: the trip's region (its hotels), never the globe. */
  region?: { lat: number; lng: number }[];
  /**
   * The map fits its pins only when this changes (a new place, or a day with another hotel);
   * filters and choosing an entry keep the owner's zoom. Without it, any change of pins refits.
   */
  fitKey?: string;
  /**
   * Changes on every tap of an entry (even the same one again): the map then centres the chosen
   * pin, and zooms in to street level if it is zoomed out further (owner, Dec 15, 2026).
   * Without it, a change of the selected entry does the same.
   */
  focus?: string;
};
