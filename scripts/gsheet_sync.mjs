// Reads the people-edited columns of the Google Sheet tracker and turns them into site data.
// Runs in the 30-minute data job; no Claude, no Google credentials (the sheet is link-viewable,
// read through its CSV export).
//
//   Maps tab:          # | ...imported data... | Cut | Rating | Video link | Video title
//   Compilations tab:  Map # | Runner | Video link | Title
//
// Writes data/classify.json and data/videos.json. Each tag and each map video remembers which
// best-TAS time it was added for; once a faster TAS replaces it, it's flagged outdated
// (the sheet paints it red via the "outdated" columns of data/sheet_extra.csv).
import { readFile, writeFile } from 'node:fs/promises';
import { parseCsv } from './lib/csv.mjs';
import { guardAlert } from './lib/guard_alert.mjs';
import { missingColumns, lostTooMany, SHEET_MAPS_COLS, SHEET_COMP_COLS } from './lib/guards.mjs';

const rd = async (f, d) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } };
const cfg = await rd('data/gsheet.json', null);
if (!cfg?.id) { console.log('gsheet: no data/gsheet.json, skipping'); process.exit(0); }

// Google's export sometimes hiccups (network error, 5xx, an HTML error page): 3 tries, 2 s then 5 s apart.
// GSHEET_RETRY_MS multiplies the waits (default 1; tests set 0).
const RETRY = Number(process.env.GSHEET_RETRY_MS ?? 1) || 0;
const BACKOFF = [2000, 5000];
const wait = (ms) => new Promise((r) => setTimeout(r, ms * RETRY));

async function tab(gid) {
  const url = `https://docs.google.com/spreadsheets/d/${cfg.id}/export?format=csv&gid=${gid}`;
  let text;
  for (let i = 0; ; i++) {
    let status = 0, transient = true;
    try {
      const res = await fetch(url, { redirect: 'follow', signal: globalThis.AbortSignal.timeout(60_000) });
      status = res.status;
      text = await res.text();
      if (res.ok && !/^\s*<(!doctype|html)/i.test(text)) break;
      transient = res.ok || status >= 500; // HTML page or 5xx: retry; 4xx (not shared, wrong gid): give up
    } catch { /* network error or timeout: retry */ }
    if (!transient || i >= BACKOFF.length) throw Object.assign(new Error(`sheet tab ${gid}: ${status ? 'HTTP ' + status : 'request failed'} (is the sheet shared "anyone with the link can view"?)`), { lasting: [401, 403, 404].includes(status) });
    await wait(BACKOFF[i]);
  }
  const [head, ...rows] = parseCsv(text);
  const ix = (name) => head.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
  return { head: head || [], rows, ix };
}

// The sheet can't be used until someone fixes it: keep the previous tags/videos, say so (once a day) and stop.
async function stop(why) {
  console.warn(`gsheet: ${why} — keeping previous tags/videos`);
  await guardAlert('sheet-read', `The tracker sheet can't be read: ${why}. The site keeps the previous tags and videos until it's fixed.`);
  process.exit(0);
}

let maps, comp;
try { maps = await tab(cfg.mapsGid); comp = cfg.compGid != null ? await tab(cfg.compGid) : null; }
catch (e) {
  if (e.lasting) await stop(e.message); // not shared any more, or the tab is gone; anything else is a passing hiccup
  console.warn('gsheet: ' + e.message + ' — keeping previous tags/videos'); process.exit(0);
}
// A renamed or deleted column would read as "no tags / no videos" and wipe them: stop instead.
const missing = [...missingColumns(maps.head, SHEET_MAPS_COLS).map((c) => 'Maps: ' + c), ...(comp ? missingColumns(comp.head, SHEET_COMP_COLS).map((c) => 'Compilations: ' + c) : [])];
if (missing.length) await stop(`missing column(s) ${missing.join(', ')}`);

const mapList = await rd('data/maps.json', []);
const tas = await rd('data/tas.json', {});
const prevCls = await rd('data/classify.json', {});
const prevVid = await rd('data/videos.json', []);
const byId = Object.fromEntries(mapList.map((m) => [m.id, m]));
const bestSec = (m) => { const r = (tas[m.uid] || []).slice().sort((a, b) => a.t - b.t)[0]; return r ? r.t / 1000 : null; };
const S = (v) => String(v ?? '').trim();

// A Maps tab that comes back without its map rows (sheet mid-edit, broken import) would wipe every tag: stop instead.
const mapRows = maps.rows.filter((r) => byId[Number(S(r[maps.ix('#')]))]).length;
if (mapList.length && mapRows < mapList.length * 0.9) await stop(`Maps tab has only ${mapRows} of ${mapList.length} map rows`);

const iNum = maps.ix('#'), iCut = maps.ix('Cut'), iRate = maps.ix('Rating'), iLink = maps.ix('Video link'), iTitle = maps.ix('Video title'), iBy = maps.ix('TAS by');
const classify = {}, videos = [];
for (const r of maps.rows) {
  const m = byId[Number(S(r[iNum]))];
  if (!m) continue;
  const cur = bestSec(m);
  const cut = S(r[iCut]), rating = S(r[iRate]);
  if (cut || rating) {
    const p = prevCls[m.uid];
    const same = p && p.cut === cut && p.rating === rating;
    const forTas = same && p.forTas !== undefined ? p.forTas : cur; // new/changed tag = about the current TAS
    classify[m.uid] = { cut, rating, forTas, outdated: forTas != null && cur != null && forTas !== cur };
  }
  const url = S(r[iLink]);
  if (/^https?:\/\//.test(url)) {
    const p = prevVid.find((v) => v.map === m.id && v.url === url);
    const forTas = p ? p.forTas : cur;
    videos.push({ map: m.id, url, title: S(r[iTitle]), runner: p?.runner || S(r[iBy]), forTas, outdated: forTas != null && cur != null && forTas !== cur });
  }
}
if (comp) {
  const cMap = comp.ix('Map #'), cBy = comp.ix('Runner'), cLink = comp.ix('Video link'), cTitle = comp.ix('Title');
  for (const r of comp.rows) {
    const url = S(r[cLink]);
    if (!/^https?:\/\//.test(url)) continue;
    videos.push({ map: Number(S(r[cMap]).replace('#', '')) || null, url, title: S(r[cTitle]), runner: S(r[cBy]), forTas: null, outdated: false });
  }
}
// Rows present but the typed columns suddenly (half) empty = a broken formula in the sheet, not a clean-up: keep what we had.
// GSHEET_ALLOW_DROP=1 (update.yml's "allow_drop" option) lets a real mass deletion through.
const force = process.env.GSHEET_ALLOW_DROP === '1';
async function save(file, what, prev, next) {
  const before = Object.keys(prev).length, after = Object.keys(next).length;
  if (!force && lostTooMany(before, after)) {
    const msg = `The sheet went from ${before} to ${after} ${what}, so the site kept the previous ones. If that was on purpose, run "Update data & deploy" with allow_drop ticked.`;
    console.log(`::warning::gsheet: ${msg}`);
    await guardAlert(what, msg);
    return;
  }
  await writeFile(file, JSON.stringify(next, null, 1));
}
await save('data/classify.json', 'tags', prevCls, classify);
await save('data/videos.json', 'videos', prevVid, videos);
console.log(`gsheet: ${Object.keys(classify).length} tagged (${Object.values(classify).filter((c) => c.outdated).length} outdated), ${videos.length} videos (${videos.filter((v) => v.outdated).length} outdated)`);
