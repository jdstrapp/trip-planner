import type { LatLng } from './travel';

export type MapMark = {
  id: string;
  at: LatLng;
  label: string;
  /** hotel: H; next: the amber pin; stop: a numbered stop; near: a grey dot. */
  kind: 'hotel' | 'next' | 'stop' | 'near';
  number?: string;
};

export type TravelMapProps = {
  marks: MapMark[];
  selectedId: string | null;
  dropped: LatLng | null;
  /** Fit these when the day changes. */
  fitKey: string;
  bottomInset: number;
  /** Room kept clear at the top for the search bar. */
  topInset?: number;
  /** Where you are (for the "centre on me" button); null without a location. */
  you?: LatLng | null;
  onSelect: (id: string) => void;
  onDrop: (at: LatLng) => void;
  /** What's this? and the journal (V3.4): buttons above the location button. */
  onWhatsThis?: () => void;
  onJournal?: () => void;
};
