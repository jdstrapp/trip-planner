// Claude's website checks (owner, Dec 26, 2026): signs in as the TEST account through the
// test-login function, then opens pages and takes screenshots. Never the owner's account.
//
//   NODE_USE_ENV_PROXY=1 node scripts/web-test.mjs <page URL> <screenshot.png> [more URL/file pairs]
//
// The key comes from the TEST_LOGIN_KEY environment variable of the Claude cloud environment
// (entered by the owner in its settings); it is never in the repository or the chat. A network
// secret for the Supabase host does not work: the proxy then drops every request's own
// Authorization header, so the test account's database calls arrive signed out.
// Works on the live website (https://jdstrapp.github.io/trip-planner/...) or a local build.
// Playwright is installed on the machine, not in package.json: load it with require.
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROJECT = 'fhardgtsnacrrlndmtkn';
const FUNCTION_URL = `https://${PROJECT}.supabase.co/functions/v1/test-login`;
const STORAGE_KEY = `sb-${PROJECT}-auth-token`;

const pairs = process.argv.slice(2);
if (!pairs.length || pairs.length % 2) {
  console.error('Usage: node scripts/web-test.mjs <page URL> <screenshot.png> [...]');
  process.exit(2);
}

const KEY = process.env.TEST_LOGIN_KEY;
if (!KEY) {
  console.error('TEST_LOGIN_KEY is not set: the owner adds it as an environment variable of the cloud environment.');
  process.exit(1);
}
const res = await fetch(FUNCTION_URL, { method: 'POST', headers: { 'X-Test-Login-Key': KEY } });
if (!res.ok) {
  console.error(`Test sign-in refused (${res.status}): ${await res.text()}`);
  process.exit(1);
}
const session = await res.json();
console.log(`Signed in as ${session.user.email}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
for (let i = 0; i < pairs.length; i += 2) {
  const url = new URL(pairs[i]);
  if (i === 0) {
    await page.goto(url.origin + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(session)]);
  }
  await page.goto(url.href, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: pairs[i + 1] });
  console.log(`${url.pathname} → ${pairs[i + 1]}`);
}
await browser.close();
