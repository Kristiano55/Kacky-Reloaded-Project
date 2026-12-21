// Generates share pages with link-preview (Open Graph) tags, run at deploy time (not committed):
//   m/<map #>.html   -> preview: map thumbnail, best TAS vs WR      -> redirects to /?map=<#>
//   p/<slug>.html    -> preview: player's TAS count and time saved  -> redirects to /?player=<name>
// Discord, Twitter/X, WhatsApp etc. read these tags; people are sent straight to the real page.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fmt, esc, slug } from '../js/format.js';
import { runnersOf, credit } from '../js/model.js';
import { toCsv, feedVersion } from './lib/csv.mjs';
import { siteData } from './lib/site.mjs';
import { SITE_URL } from './lib/site_url.mjs';

const BASE = SITE_URL;
const rd = async (f, d) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } };
const maps = await rd('data/maps.json', []);
const wr = await rd('data/wr.json', {});
const tas = await rd('data/tas.json', {});
const COL = ['', '#ffffff', '#5bff8a', '#3da5ff', '#ff4d6d', '#b06bff', '#ffc83d', '#35e0ff'];

/** Preview image for a map: the 600x315 og/<id>.jpg made by scripts/thumbs.py (shown whole by Twitter/X,
 *  Discord, WhatsApp), else the square original, which those crop. */
const mapImage = (m) => (existsSync(`og/${m.id}.jpg`)
  ? { url: `${BASE}/og/${m.id}.jpg`, wide: true, alt: `Kacky Reloaded map #${m.id}` }
  : m.thumb ? { url: m.thumb, wide: false, alt: `Kacky Reloaded map #${m.id}` } : null);
const gapTxt = (d) => (d < 0 ? '−' : '+') + fmt(Math.abs(d));

const page = ({ title, desc, image, color, target, self }) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Kacky Reloaded · TAS Project">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(self)}">
${image ? `<meta property="og:image" content="${esc(image.url)}">${image.wide ? '\n<meta property="og:image:width" content="600">\n<meta property="og:image:height" content="315">' : ''}
<meta property="og:image:alt" content="${esc(image.alt)}">
<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:image" content="${esc(image.url)}">` : '<meta name="twitter:card" content="summary">'}
<meta name="theme-color" content="${color}">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<script>location.replace(${JSON.stringify(target)})</script>
</head><body style="background:#07080c;color:#e9ecf4;font-family:system-ui">
<p><a style="color:#c6ff3d" href="${esc(target)}">${esc(title)}</a></p></body></html>`;

await mkdir('m', { recursive: true });
await mkdir('p', { recursive: true });
const players = {};
for (const m of maps) {
  const w = wr[m.uid]?.t ? wr[m.uid] : null;
  const runs = (tas[m.uid] || []).slice().sort((a, b) => a.t - b.t);
  const best = runs[0];
  for (const [i, r] of runs.entries()) {
    const names = runnersOf(r.by);
    for (const n of names) (players[n] ||= []).push({ m, r, top: i === 0, share: 1 / names.length, gap: w ? r.t - w.t : null });
  }
  const desc = best
    ? `TAS ${fmt(best.t)} by ${best.by}${w ? ` (${gapTxt(best.t - w.t)} vs WR ${fmt(w.t)} by ${w.by})` : ''}` + (runs.length > 1 ? ` · ${runs.length} TAS runs` : '')
    : `No TAS yet · WR ${fmt(w?.t)}${w ? ` by ${w.by}` : ''} · author ${m.author}`;
  await writeFile(`m/${m.id}.html`, page({
    title: `KR${m.ed} #${m.id} · Kacky Reloaded TAS`, desc, image: mapImage(m), color: COL[m.ed], target: `${BASE}/?map=${m.id}`, self: `${BASE}/m/${m.id}.html`,
  }));
}
for (const [name, list] of Object.entries(players)) {
  const tops = list.filter((x) => x.top);
  const saved = tops.reduce((s, x) => s + x.share * Math.min(x.gap ?? 0, 0), 0);
  const count = tops.reduce((s, x) => s + x.share, 0);
  const best = tops.slice().sort((a, b) => (a.gap ?? 0) - (b.gap ?? 0))[0];
  const desc = `${credit(count)} best TAS${count === 1 ? '' : 'es'} · ${list.length} run${list.length === 1 ? '' : 's'}` +
    (saved ? ` · ${gapTxt(saved)} vs WR in total` : '') + (best?.gap < 0 ? ` · biggest: KR${best.m.ed} #${best.m.id} (${gapTxt(best.gap)})` : '');
  await writeFile(`p/${slug(name)}.html`, page({
    title: `${name} · Kacky Reloaded TAS`, desc, image: mapImage(best?.m || tops[0]?.m || {}), color: '#c6ff3d',
    target: `${BASE}/?player=${encodeURIComponent(name)}`, self: `${BASE}/p/${slug(name)}.html`,
  }));
}
console.log(`share pages: ${maps.length} maps, ${Object.keys(players).length} players`);

// ---- CSV feeds for the Google Sheet (IMPORTDATA), one row per map in map order ----
const classify = await rd('data/classify.json', {});
const videos = await rd('data/videos.json', []);
const core = [['#', 'Edition', 'Author', 'WR (s)', 'WR holder', 'Best TAS (s)', 'TAS by', 'Gap vs WR (s)']];
const extra = [['Status', 'Author time (s)', 'WR date', 'Map UID', 'Replay', 'Video outdated', 'Tags outdated', 'TAS runs']];
for (const m of maps) {
  const w = wr[m.uid]?.t ? wr[m.uid] : null;
  const runs = (tas[m.uid] || []).slice().sort((a, b) => a.t - b.t);
  const best = runs[0];
  const gap = best && w ? (best.t - w.t) / 1000 : null;
  core.push([m.id, 'KR' + m.ed, m.author, w ? w.t / 1000 : '', w?.by || '', best ? best.t / 1000 : '', best?.by || '', gap ?? '']);
  extra.push([
    !best ? 'No TAS' : gap != null && gap < 0 ? 'TAS < WR' : 'TAS > WR', m.at / 1000, w?.date || '', m.uid, best?.replay || '',
    videos.some((v) => v.map === m.id && v.outdated) ? 'TRUE' : 'FALSE', classify[m.uid]?.outdated ? 'TRUE' : 'FALSE', runs.length,
  ]);
}
const coreCsv = toCsv(core), extraCsv = toCsv(extra);
await writeFile('data/sheet_core.csv', coreCsv);
await writeFile('data/sheet_extra.csv', extraCsv);

// ---- data/site.json: everything the page needs in one request, only the fields it uses ----
const site = siteData({
  maps, wr, tas, classify, videos, dates: await rd('data/tas_dates.json', {}), updated: (await rd('data/updated.json', {})).at || null,
}, (id) => existsSync(`thumbs/${id}.webp`));
// "s" names this version, in site.json itself and in version.json, so an open tab knows which one it has (js/live.js)
const s = createHash('sha256').update(JSON.stringify(site)).digest('hex').slice(0, 12);
const siteText = JSON.stringify({ s, ...site });
await writeFile('data/site.json', siteText);
console.log(`site data: data/site.json (${Math.round(siteText.length / 1024)} KB)`);
// Written after site.json, so a page that sees a new "s" can fetch the matching site.json (js/live.js).
// The sheet's Apps Script polls this and re-imports the feeds only when "v" changes (sheet/webhook.gs)
// the commit this build is from (GitHub Actions or Cloudflare Pages): scripts/stale_check.mjs compares it with main
const commit = process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA;
const version = { v: feedVersion(coreCsv, extraCsv), at: new Date().toISOString(), s, ...(commit ? { sha: commit.slice(0, 8) } : {}) };
await writeFile('data/version.json', JSON.stringify(version));
console.log(`sheet feeds: data/sheet_core.csv, data/sheet_extra.csv (version ${version.v})`);


// ---- search engines: sitemap.xml (the share pages only redirect, so only the home page is listed).
// robots.txt only counts at the domain root: Cloudflare Pages serves it there (the GitHub Pages copy is ignored).
const lastmod = (version.at || '').slice(0, 10);
await writeFile('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${esc(BASE)}/</loc><lastmod>${lastmod}</lastmod><changefreq>hourly</changefreq></url>
</urlset>
`);
await writeFile('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n`);
console.log('search: sitemap.xml, robots.txt');
