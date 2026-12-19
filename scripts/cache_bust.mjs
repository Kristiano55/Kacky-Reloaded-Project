// Deploy step: stamp asset URLs so browsers never mix old and new files, and keep them unchanged
// when the files didn't change (data-only deploys don't re-download the app or reset the offline cache).
//   index.html:  style.min.css?v=dev, js/app.min.js?v=dev, data/site.json?v=dev  ->  ?v=<hash of that file>
//   js/**/*.js:  import ... from './x.js'                                         ->  './x.js?v=<version>'
//   sw.js:       const VERSION = 'dev';   ->  a hash of the app's code (a new cache only when the code changes)
// Usage: node scripts/cache_bust.mjs <version>   (version: fallback stamp, e.g. the commit)
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { stampHtmlByContent, stampImports, stampSw } from './lib/stamp.mjs';

const v = process.argv[2];
if (!v) { console.error('usage: node scripts/cache_bust.mjs <version>'); process.exit(1); }

const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);
const hashOf = (p) => (existsSync(p) ? hash(readFileSync(p)) : null);

async function* jsFiles(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) yield* jsFiles(join(dir, e.name));
    else if (e.name.endsWith('.js')) yield join(dir, e.name);
  }
}

// Modules first (only the unbundled source tree has imports), so their stamps feed the code hash
const code = [];
for await (const f of jsFiles('js')) {
  const out = stampImports(await readFile(f, 'utf8'), v);
  await writeFile(f, out); code.push(out);
}
const html = await readFile('index.html', 'utf8');
await writeFile('index.html', stampHtmlByContent(html, hashOf, v));
const sw = existsSync('sw.js');
if (sw) {
  const src = await readFile('sw.js', 'utf8');
  const css = ['style.min.css', 'style.css'].filter(existsSync).map((f) => readFileSync(f, 'utf8'));
  await writeFile('sw.js', stampSw(src, hash([html, src, ...code, ...css].join('\0'))));
}
console.log(`cache-bust: index.html + ${code.length} modules${sw ? ' + sw.js' : ''} stamped by content`);
