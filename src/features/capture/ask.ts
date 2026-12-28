// One question to What's this?, with what the phone knows about the position (V3.4). Used by the
// What's this? page and by a journal entry (change request 92).
import type { QueryClient } from '@tanstack/react-query';

import { askWhatsThis, type Answer } from '@/data/whatsThis';
import type { LatLng } from '@/features/travel/travel';
import { spotAt } from './where';

/** The question count shown on the What's this? page. */
export const LEFT = ['questions-left'] as const;

export type NearNames = (at: LatLng) => { name: string; metres: number }[];

export async function askAt(
  qc: QueryClient,
  q: { photo: string | null; question: string; at: LatLng | null; standing: boolean; heading: number | null; near: NearNames },
): Promise<Answer> {
  const spot = await spotAt(q.at);
  const r = await askWhatsThis({
    photo: q.photo,
    question: q.question.trim() || null,
    at: q.at,
    standing: !!q.at && q.standing,
    heading: q.heading,
    address: spot.address,
    town: spot.town,
    country: spot.country,
    near: q.at ? q.near(q.at) : [],
  });
  qc.setQueryData(LEFT, r.left);
  return r.answer;
}
