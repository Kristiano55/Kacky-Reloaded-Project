// GitHub Pages copy only (deploy.yml): the site moved to SITE_URL. Every page in _site/ becomes a short
// "we moved" notice that sends the visitor to the same page there (path, ?query and #hash kept).
// The service worker is swapped for one that removes itself, so returning visitors don't get the old cached app.
// Cloudflare Pages builds with `npm run pages`, which never runs this.
// Usage: node scripts/gh_moved.mjs [dir=_site]
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SITE_URL } from './lib/site_url.mjs';

const OUT = process.argv[2] || '_site';
const BASE = '/Kacky-Reloaded-Project/'; // GitHub Pages project path

export const movedPage = (site = SITE_URL) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Kacky Reloaded TAS has moved</title>
<link rel="canonical" href="${site}/">
<meta property="og:title" content="Kacky Reloaded TAS has moved">
<meta property="og:description" content="The site now lives at ${site.replace(/^https:\/\//, '')}">
<meta property="og:image" content="${site}/icons/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<script>
(function () {
  var base = ${JSON.stringify(BASE)}, path = location.pathname;
  var rest = path.indexOf(base) === 0 ? path.slice(base.length) : path.replace(/^\\//, '');
  rest = rest.replace(/(^|\\/)index\\.html$/, '$1');
  var to = ${JSON.stringify(site)} + '/' + rest + location.search + location.hash;
  document.addEventListener('DOMContentLoaded', function () { document.getElementById('go').href = to; });
  setTimeout(function () { location.replace(to); }, 3000);
})();
</script>
<style>
  html,body{margin:0;background:#07080c;color:#e9ecf4;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  main{min-height:100vh;display:grid;place-content:center;text-align:center;padding:24px}
  h1{margin:0 0 8px;font-size:28px;font-style:italic}
  h1 span{color:#c6ff3d}
  p{margin:0 0 20px;color:#8a93a8}
  a{display:inline-block;padding:10px 18px;border-radius:10px;background:#c6ff3d;color:#07080c;font-weight:700;text-decoration:none}
  a:focus-visible{outline:2px solid #e9ecf4;outline-offset:3px}
</style>
</head><body><main>
  <h1>We <span>moved</span></h1>
  <p>Kacky Reloaded TAS now lives at <b>${site.replace(/^https:\/\//, '')}</b>.<br>Taking you there in a few seconds…</p>
  <div><a id="go" href="${site}/">Go to the new site</a></div>
</main></body></html>
`;

const SW = `// The site moved (${SITE_URL}): remove this worker and its caches.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
})()));
`;

async function htmlFiles(dir) {
  const out = [];
  for (const d of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...await htmlFiles(p));
    else if (d.name.endsWith('.html')) out.push(p);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = await htmlFiles(OUT);
  const html = movedPage();
  await Promise.all(files.map((f) => writeFile(f, html)));
  await writeFile(join(OUT, 'sw.js'), SW);
  console.log(`gh_moved: ${files.length} pages now point to ${SITE_URL}`);
}
