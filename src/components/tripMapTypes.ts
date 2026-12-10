// Shapes shared by the map component (TripMap.web.tsx) and its stand-in on phones (TripMap.tsx).

export type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  /** Text inside the pin: "H" for a hotel, 1, 2, 3… for stops. */
  mark: string;
  title: string;
  kind: 'hotel' | 'stop';
  approximate?: boolean;
  selected?: boolean;
};

/** A route line: Google's encoded road path, or a straight (dashed) path between points. */
export type MapLine = { encoded?: string | null; path?: { lat: number; lng: number }[] };

export type TripMapProps = {
  points: MapPoint[];
  lines?: MapLine[];
  onSelect?: (id: string) => void;
  height?: number;
  label: string;
};
