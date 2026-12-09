// Fails the build if any file in the static output contains a server credential.
// Usage: node scripts/check-no-secrets.mjs dist
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { findSecrets } from './secret-patterns.mjs';

const root = process.argv[2] ?? 'dist';
const TEXT = /\.(html|js|mjs|css|json|map|txt|xml|svg)$/i;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (TEXT.test(name)) yield path;
  }
}

let problems = 0;
let scanned = 0;
for (const file of walk(root)) {
  scanned += 1;
  for (const f of findSecrets(readFileSync(file, 'utf8'))) {
    problems += 1;
    console.error(`SECRET FOUND: ${f.name} in ${file} (${f.sample})`);
  }
}

if (problems > 0) {
  console.error(`check-no-secrets: ${problems} problem(s) in ${scanned} files. Build rejected.`);
  process.exit(1);
}
console.log(`check-no-secrets: ${scanned} files scanned, no secrets found.`);
