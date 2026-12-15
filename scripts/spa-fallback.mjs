// GitHub Pages has no SPA rewrites: serve the app shell for unknown paths
// (deep links like /trip-planner/sign-in) by copying index.html to 404.html.
// Public pages that others check (Google reads the privacy policy) get their own copy, so they
// answer 200 rather than 404.
// Expo emits folders starting with "_"; .nojekyll stops Pages from dropping them.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';

const PUBLIC_PAGES = ['privacy', 'health', 'pwindow'];

copyFileSync('dist/index.html', 'dist/404.html');
for (const page of PUBLIC_PAGES) {
  mkdirSync(`dist/${page}`, { recursive: true });
  copyFileSync('dist/index.html', `dist/${page}/index.html`);
}
writeFileSync('dist/.nojekyll', '');
console.log(`Wrote dist/404.html, ${PUBLIC_PAGES.map((p) => `dist/${p}/index.html`).join(', ')} and dist/.nojekyll`);
