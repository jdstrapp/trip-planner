// Maps: address suggestions, map pins and travel times for the signed-in owner (Phase 5).
//
// The private Google key (GOOGLE_MAPS_SERVER_KEY, a Supabase secret) never leaves this function.
// Every request must carry the owner's session (withSupabase auth: 'user'); the function only
// calls the fixed Google endpoints in logic.ts. Daily quotas in Google Cloud are the hard cap.
// It does not read or write the database: the app saves the pins it returns.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { pipeline } from 'npm:@supabase/middleware@^1.0.0';
import { withSupabase } from 'npm:@supabase/server@^1.10.0';

import {
  autocompleteBody,
  corsHeaders,
  DETAILS_FIELDS,
  foundFrom,
  geocodeUrl,
  GOOGLE,
  HOURS_FIELDS,
  hoursFrom,
  ID_FIELDS,
  legFrom,
  LOCAL_FIELDS,
  localFrom,
  localUrl,
  parseRequest,
  PHOTO_FIELDS,
  photoFrom,
  photoMediaUrl,
  photoRefsFrom,
  pinFromDetails,
  pinFromGeocode,
  refreshedIdFrom,
  ROUTE_FIELDS,
  routeBody,
  SEARCH_FIELDS,
  searchBody,
  suggestionsFrom,
} from './logic.ts';

const KEY = Deno.env.get('GOOGLE_MAPS_SERVER_KEY') ?? '';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function google(url: string, init: RequestInit = {}, fieldMask?: string): Promise<unknown> {
  const headers = new Headers(init.headers);
  if (url.startsWith('https://places.') || url.startsWith('https://routes.')) headers.set('X-Goog-Api-Key', KEY);
  if (fieldMask) headers.set('X-Goog-FieldMask', fieldMask);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(10_000) });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // Quota reached or a bad request: log the reason for the owner's dashboard, answer plainly.
    console.error('Google request failed', res.status, JSON.stringify(body).slice(0, 500));
    throw new Error(res.status === 429 ? 'quota' : res.status === 404 ? 'not_found' : 'google');
  }
  return body;
}

const handle = pipeline([withSupabase({ auth: 'user' })], async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!KEY) return json({ error: 'The maps key is not set up.' }, 503);
  const r = parseRequest(await req.json().catch(() => null));
  if (typeof r === 'string') return json({ error: r }, 400);
  try {
    switch (r.action) {
      case 'autocomplete':
        return json({ suggestions: suggestionsFrom(await google(GOOGLE.autocomplete, { method: 'POST', body: JSON.stringify(autocompleteBody(r)) })) });
      case 'details': {
        const url = `${GOOGLE.details}${encodeURIComponent(r.placeId)}?sessionToken=${encodeURIComponent(r.sessionToken)}`;
        return json({ pin: pinFromDetails(await google(url, {}, DETAILS_FIELDS)) });
      }
      case 'hours':
        return json({ hours: hoursFrom(await google(`${GOOGLE.details}${encodeURIComponent(r.placeId)}`, {}, HOURS_FIELDS)) });
      case 'photos': {
        const refs = photoRefsFrom(await google(`${GOOGLE.details}${encodeURIComponent(r.placeId)}`, {}, PHOTO_FIELDS));
        const photos = await Promise.all(refs.map(async (ref) => photoFrom(ref, await google(photoMediaUrl(ref.name)).catch(() => null))));
        return json({ photos: photos.filter(Boolean) });
      }
      case 'local':
        return json({ local: localFrom(await google(localUrl(r), {}, LOCAL_FIELDS)) });
      case 'refreshId':
        try {
          return json({ id: refreshedIdFrom(await google(`${GOOGLE.details}${encodeURIComponent(r.placeId)}`, {}, ID_FIELDS)) });
        } catch (e) {
          // Google no longer knows this place: the app drops the ID and keeps the address.
          if (e instanceof Error && e.message === 'not_found') return json({ id: null });
          throw e;
        }
      case 'geocode':
        return json({ pin: pinFromGeocode(await google(geocodeUrl(r, KEY))) });
      case 'find':
        return json({ places: foundFrom(await google(GOOGLE.search, { method: 'POST', body: JSON.stringify(searchBody(r)) }, SEARCH_FIELDS)) });
      case 'route':
        return json({ leg: legFrom(await google(GOOGLE.routes, { method: 'POST', body: JSON.stringify(routeBody(r)) }, ROUTE_FIELDS), r.mode) });
    }
  } catch (e) {
    const quota = e instanceof Error && e.message === 'quota';
    return json({ error: quota ? "Today's map limit is reached. It resets tomorrow." : 'The map service did not answer. Try again.' }, quota ? 429 : 502);
  }
});

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});
