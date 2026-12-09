// GitHub Pages has no SPA rewrites: serve the app shell for unknown paths
// (deep links like /trip-planner/sign-in) by copying index.html to 404.html.
// Expo emits folders starting with "_"; .nojekyll stops Pages from dropping them.
import { copyFileSync, writeFileSync } from 'node:fs';

copyFileSync('dist/index.html', 'dist/404.html');
writeFileSync('dist/.nojekyll', '');
console.log('Wrote dist/404.html and dist/.nojekyll');
