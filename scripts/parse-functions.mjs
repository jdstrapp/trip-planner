// Edge Functions are not in the app's tsconfig, so a syntax slip there would only show up
// when deploying. This parses every function file and fails the check if any does not parse.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const root = 'supabase/functions';
const files = [];
for (const fn of readdirSync(root)) {
  const dir = join(root, fn);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir)) if (f.endsWith('.ts')) files.push(join(dir, f));
}
let bad = 0;
for (const f of files) {
  const r = ts.transpileModule(readFileSync(f, 'utf8'), { fileName: f, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  for (const d of r.diagnostics ?? []) {
    bad++;
    const pos = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null;
    console.error(`${f}${pos ? `:${pos.line + 1}:${pos.character + 1}` : ''} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  }
}
if (bad) process.exit(1);
console.log(`parse-functions: ${files.length} files parse.`);
