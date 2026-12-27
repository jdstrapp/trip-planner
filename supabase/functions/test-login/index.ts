// Test sign-in (owner, Dec 26, 2026): lets Claude's test runs sign in to the website as a separate
// test account, never as the owner. Sign-in is otherwise by email link only (sign-up is off).
//
//  * Answers only a POST that carries the secret TEST_LOGIN_KEY in the X-Test-Login-Key header.
//    The key is a Supabase secret and a network secret of the owner's Claude cloud environment
//    (added to requests by its proxy); it is never in the app, the repository or a chat.
//  * Signs in only TEST_EMAIL, creating that account the first time. The test account sees only
//    its own trips (row-level security), so it can never read or change the owner's.
//  * Without TEST_LOGIN_KEY set (or shorter than 32 characters) it refuses everything.
//
// Returns the test account's session (access and refresh token) for the website to use.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@^2.57.0';

import { sameSecret } from '../gcal/logic.ts';

export const TEST_EMAIL = 'trip-planner-test@example.com';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const KEY = Deno.env.get('TEST_LOGIN_KEY') ?? '';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const client = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function magicLink(admin: ReturnType<typeof client>) {
  return await admin.auth.admin.generateLink({ type: 'magiclink', email: TEST_EMAIL });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Not allowed.' }, 405);
  if (KEY.length < 32 || !sameSecret(req.headers.get('x-test-login-key'), KEY)) return json({ error: 'Not allowed.' }, 401);
  let step = 'link';
  try {
    const admin = client();
    let link = await magicLink(admin);
    if (link.error) {
      // First use: create the test account (email confirmed, no password), then try again.
      step = 'create';
      const made = await admin.auth.admin.createUser({ email: TEST_EMAIL, email_confirm: true });
      if (made.error) throw made.error;
      step = 'link again';
      link = await magicLink(admin);
      if (link.error) throw link.error;
    }
    const hash = link.data.properties?.hashed_token;
    if (!hash) throw new Error('No sign-in token.');
    step = 'verify';
    // A separate client, so the service-role client never holds the test session.
    const { data, error } = await client().auth.verifyOtp({ token_hash: hash, type: 'email' });
    if (error || !data.session) throw error ?? new Error('No session.');
    const s = data.session;
    return json({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at, expires_in: s.expires_in, token_type: s.token_type, user: { id: s.user.id, email: s.user.email } });
  } catch (e) {
    // Only a caller with the key gets here, so the failing step and message are safe to return.
    const message = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
    console.error('test-login failed', step, e);
    return json({ error: 'Test sign-in failed.', step, message }, 500);
  }
});
