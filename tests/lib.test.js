import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv } from '../scripts/lib/csv.mjs';
import { stampHtml, stampHtmlByContent, stampImports, stampSw } from '../scripts/lib/stamp.mjs';
import { readFileSync } from 'node:fs';

test('CSV round-trips quotes, commas and newlines', () => {
  const rows = [['#', 'Title'], ['1', 'My, "best" run'], ['2', 'two\nlines'], ['3', '']];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});

test('CSV parses Windows line endings and a missing final newline', () => {
  assert.deepEqual(parseCsv('a,b\r\n1,2'), [['a', 'b'], ['1', '2']]);
});

test('cache-busting stamps html and relative module imports only', () => {
  assert.equal(stampHtml('<script src="js/main.js?v=dev">', 'abc'), '<script src="js/main.js?v=abc">');
  const src = `import { a } from './a.js';\nimport { b } from "../b.js";\nimport x from 'https://cdn/x.js';\nconst c = await import('./c.js');`;
  assert.equal(stampImports(src, 'abc'),
    `import { a } from './a.js?v=abc';\nimport { b } from "../b.js?v=abc";\nimport x from 'https://cdn/x.js';\nconst c = await import('./c.js?v=abc');`);
  assert.equal(stampImports(stampImports(src, 'abc'), 'def'), stampImports(src, 'abc'), 'already stamped imports are left alone');
});

test('cache-busting names the service worker cache after the version', () => {
  const src = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(src, /^const VERSION = 'dev';$/m);
  const out = stampSw(src, 'abc123');
  assert.match(out, /^const VERSION = 'abc123';$/m);
  assert.equal(out.replace("'abc123'", "'dev'"), src, 'nothing else changes');
  assert.equal(stampSw(out, 'abc123'), out, 'stamping twice with the same version is a no-op');
  assert.throws(() => stampSw('const x = 1;', 'abc'), /VERSION/);
});

test('content stamping: each ?v=dev gets its own file hash, missing files the fallback', () => {
  const html = '<link href="style.min.css?v=dev"><script src="js/app.min.js?v=dev"></script><link href="data/site.json?v=dev">';
  const hashes = { 'style.min.css': 'c55', 'js/app.min.js': 'a99' };
  assert.equal(stampHtmlByContent(html, (p) => hashes[p] || null, 'sha1'),
    '<link href="style.min.css?v=c55"><script src="js/app.min.js?v=a99"></script><link href="data/site.json?v=sha1">');
});

test('_headers sets security headers and long caching only for versioned or fixed assets', () => {
  const h = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
  assert.match(h, /^\/\*\n {2}X-Content-Type-Options: nosniff/m);
  assert.match(h, /frame-ancestors 'self'/);
  assert.match(h, /^\/js\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/m);
  assert.match(h, /^\/data\/version\.json\n {2}Cache-Control: no-cache/m);
  assert.doesNotMatch(h, /^\/index\.html|^\/data\/site\.json/m, 'the page and its data stay revalidated');
});
