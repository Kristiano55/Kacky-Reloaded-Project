// Deploy step: assemble _site/ with only what visitors need —
//   one minified JS bundle (instead of 14 modules), minified CSS (inlined in index.html, so the first paint waits for one file), fonts, thumbnails,
//   data/site.json + data/inputs + sheet feeds, the m/ p/ share pages + og/ preview images, sitemap.xml, icons/ + manifest, 404.html, and the service worker (sw.js).
// Development keeps the readable sources (index.html → js/main.js); only _site/ is rewritten.
// Run after scripts/build_pages.mjs. Usage: node scripts/bundle.mjs
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SITE_URL } from './lib/site_url.mjs';

const OUT = '_site';
const esbuild = (args) => execFileSync('npx', ['--yes', 'esbuild@0.28.2', ...args], { stdio: 'inherit' });

await rm(OUT, { recursive: true, force: true });
await mkdir(`${OUT}/js`, { recursive: true });
await mkdir(`${OUT}/data`, { recursive: true });

esbuild(['js/main.js', '--bundle', '--minify', '--format=esm', '--target=es2020', '--legal-comments=none', `--outfile=${OUT}/js/app.min.js`]);
esbuild(['style.css', '--minify', `--outfile=${OUT}/style.min.css`]);

const css = (await readFile(`${OUT}/style.min.css`, 'utf8')).trim();
if (/<\/style/i.test(css)) throw new Error('bundle: the stylesheet cannot be inlined');
await rm(`${OUT}/style.min.css`);
const html = (await readFile('index.html', 'utf8'))
  .replace('src="js/main.js?v=dev"', 'src="js/app.min.js?v=dev"')
  .replace('<link rel="stylesheet" href="style.css?v=dev">', () => `<style>${css}</style>`)
  .replaceAll('%SITE_URL%', SITE_URL); // canonical, og:url/og:image, JSON-LD
if (!html.includes('app.min.js') || !html.includes('<style>')) throw new Error('bundle: index.html references not found');
await writeFile(`${OUT}/index.html`, html);
await writeFile(`${OUT}/.nojekyll`, '');
await cp('sw.js', `${OUT}/sw.js`); // offline support; registered by the bundled page only

const copy = async (from, to = from) => { if (existsSync(from)) await cp(from, `${OUT}/${to}`, { recursive: true }); };
for (const d of ['fonts', 'thumbs', 'og', 'icons', 'm', 'p', 'data/inputs']) await copy(d);
for (const f of ['manifest.webmanifest', '404.html', 'sitemap.xml', 'robots.txt', '_headers']) await copy(f); // installable app, not-found page, search engines, Cloudflare headers
for (const f of ['site.json', 'version.json', 'sheet_core.csv', 'sheet_extra.csv']) await copy(`data/${f}`);
// raw JSON stays published for anyone building on the data (bots, other sites)
for (const f of ['maps.json', 'wr.json', 'tas.json', 'classify.json', 'videos.json', 'tas_dates.json', 'updated.json']) await copy(`data/${f}`);
console.log(`bundle: ${OUT}/ ready`);
