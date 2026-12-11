// Refreshes data/maps.json, data/wr.json and data/tas.json.
// Sources: Trackmania.io (maps + human world records) and TMTAS Exchange (TAS runs).
// Run: node scripts/update.mjs   (Node 18+)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { videoLinks } from './lib/tmtas.mjs';
import { replayDates, categoryDates } from './lib/dates.mjs';
import { newRuns, buildPayload, postWebhook } from './lib/discord.mjs';
import { tmioGet, tmtasGet, isWrResponse } from './lib/http.mjs';
import { guardRuns, unposted, remember } from './lib/guards.mjs';

const CLUB = 3074;
const CAMPAIGNS = {
  1: [4398, 4399, 4400], 2: [13182, 13183, 13184], 3: [29580, 29581, 29583],
  4: [50111, 50112, 50113], 5: [81240, 81241, 81242], 6: [114976, 114977, 114978],
  7: [164289, 164293, 164294],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (s) => (s || '').replace(/\$([0-9a-f]{3}|[a-z$<>])/gi, '').trim();

async function readJson(f, d) { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } }

await mkdir('data', { recursive: true });
// Bookkeeping that changes every run (when each WR was last checked, TMTAS cursor) lives in .state/,
// which the workflow keeps in the Actions cache — not in git — so commits only happen on real changes.
await mkdir('.state', { recursive: true });

// 1. Maps (only re-fetched if missing or with --maps)
let maps = await readJson('data/maps.json', []);
if (!maps.length || !('file' in maps[0]) || process.argv.includes('--maps')) {
  maps = [];
  for (const ed in CAMPAIGNS) {
    for (let p = 0; p < 3; p++) {
      const id = CAMPAIGNS[ed][p];
      const c = await tmioGet(`/campaign/${CLUB}/${id}`);
      c.playlist.forEach((m, i) => maps.push({
        id: (ed - 1) * 75 + p * 25 + i + 1, ed: +ed, part: p + 1, uid: m.mapUid,
        name: strip(m.name), author: m.authorplayer?.name || '', at: m.authorScore,
        lb: c.leaderboarduid, campaign: id, thumb: m.thumbnailUrl || '',
        file: m.fileUrl || '', tmx: m.exchangeid || 0,
      }));
      await sleep(1500);
    }
  }
  await writeFile('data/maps.json', JSON.stringify(maps));
}

// 2. TAS runs from TMTAS Exchange — incremental to keep requests minimal:
//    1 request lists uploads since the last check; only maps with new uploads are re-fetched.
//    A full 525-map sweep runs once a day as a safety net (deleted/edited runs).
const tget = (path) => tmtasGet(path); // null on failure or timeout
const tstate = await readJson('.state/tmtas_state.json', await readJson('data/tmtas_state.json', { lastCheck: 0, lastFull: 0, tracks: {} }));
const tas = await readJson('data/tas.json', {});
const tasBefore = JSON.parse(JSON.stringify(tas)); // to spot new runs for the Discord post
const byId = Object.fromEntries(maps.map((m) => [m.id, m]));
const byUid = Object.fromEntries(maps.map((m) => [m.uid, m]));
const dates = await readJson('data/tas_dates.json', {}); // replay id -> upload time (unix s), for "latest TASes"
let requests = 0;

async function fetchMapTas(m) {
  requests++;
  const j = await tget('/tick/leaderboard?map_uid=' + m.uid);
  if (!j || !Array.isArray(j.records)) return false;
  // Backfill upload dates from data we fetch anyway (records / categories carry them when TMTAS sends one)
  const recDates = replayDates((j.records || []).map((r) => ({ ...r, id: Number(new URL(r.replay_url).searchParams.get('id')) })));
  for (const [id, d] of Object.entries(recDates)) dates[id] ??= d;
  const cats = Object.fromEntries((j.categories || []).map((c) => [c.id, c.name]));
  const runs = (j.records || []).map((r) => ({
    by: r.name, t: r.time_ms, replay: r.replay_url,
    id: Number(new URL(r.replay_url).searchParams.get('id')), cat: cats[r.category_id] || '',
  }));
  // Video attached to a run on TMTAS (only /leaderboardCategories has it, keyed by TMTAS track id).
  // If that request fails, keep the links we already had.
  const prev = Object.fromEntries((tas[m.uid] || []).filter((r) => r.video).map((r) => [r.id, r.video]));
  const track = trackOf[m.id];
  let vids = prev;
  if (runs.length && track) {
    requests++;
    const c = await tget(`/leaderboardCategories?track_id=${track}&amount=50`);
    if (c) { vids = videoLinks(c); for (const [id, d] of Object.entries(categoryDates(c))) dates[id] ??= d; }
  }
  for (const r of runs) if (vids[r.id]) r.video = vids[r.id];
  // An empty or much shorter list is far more often a TMTAS hiccup than real deletions: keep what we had
  // (a manual --full-tas run trusts TMTAS, for when runs really were deleted)
  const g = guardRuns(tas[m.uid], runs, { force: process.argv.includes('--full-tas') });
  if (g.kept) console.warn(`TAS: map #${m.id} came back with ${runs.length} of ${tas[m.uid].length} runs, keeping the saved ones`);
  if (g.runs.length) tas[m.uid] = g.runs; else delete tas[m.uid];
  return true;
}

// TMTAS track id -> map # ("Kacky Reloaded #123"), refreshed only when an unknown track shows up
async function refreshTracks() {
  for (let from = 1; from < 2000; from += 50) {
    requests++;
    const j = await tget(`/tracks?exchange=tm2020&name=${encodeURIComponent('Kacky Reloaded')}&amount=50&fromResultIndex=${from}`);
    const res = j?.results || [];
    for (const t of res) {
      // Match on the map uid first; the name can carry a suffix like "#12 [v2]"
      const n = byUid[t.uid]?.id ?? Number(String(t.track_name || '').match(/Kacky Reloaded #(\d+)(?!\d)/i)?.[1]);
      if (byId[n]) tstate.tracks[t.track_id] = n;
    }
    if (res.length < 50 || from + 50 > (j?.total || 0)) break;
  }
}

// map # -> TMTAS track id (reverse of tstate.tracks)
let trackOf = {};
const indexTracks = () => { trackOf = {}; for (const [t, n] of Object.entries(tstate.tracks)) if (n) trackOf[n] = t; };
indexTracks();

const now = Math.floor(Date.now() / 1000);
let cursorOk = true; // false if the incremental /replays request failed: keep lastCheck so nothing is skipped
// `videos`: one full sweep the first time this runs with video links, so every run gets its link right away
const full = process.argv.includes('--full-tas') || now - tstate.lastFull > 86400 || !tstate.lastCheck || !tstate.videos;
if (full) {
  // Video links need each map's TMTAS track id: look them up once if any map with runs lacks one
  if (maps.some((m) => tas[m.uid] && !trackOf[m.id])) { await refreshTracks(); indexTracks(); }
  for (let i = 0; i < maps.length; i += 8) { await Promise.all(maps.slice(i, i + 8).map(fetchMapTas)); await sleep(150); }
  tstate.lastFull = now;
  tstate.videos = 1;
  console.log('TAS: full sweep');
} else {
  requests++;
  // TMTAS `date` is the run's own date, which uploaders often set hours or days back,
  // so look 2 days back; runs we already have are filtered out by id below.
  const got = await tget(`/replays?minDate=${tstate.lastCheck - 2 * 86400}`);
  cursorOk = Array.isArray(got);
  if (!cursorOk) console.warn('TAS: /replays request failed, keeping lastCheck');
  const recent = cursorOk ? got : [];
  for (const r of recent) dates[r.id] = r.date;
  const known = new Set(Object.values(tas).flat().map((r) => r.id));
  const fresh = recent.filter((r) => !known.has(r.id));
  if (fresh.some((r) => !(r.track_id in tstate.tracks))) {
    await refreshTracks();
    // anything still unknown is not a Kacky Reloaded map: remember that too
    for (const r of fresh) if (!(r.track_id in tstate.tracks)) tstate.tracks[r.track_id] = 0;
    indexTracks();
  }
  const ids = [...new Set(fresh.map((r) => tstate.tracks[r.track_id]).filter(Boolean))];
  for (const id of ids) await fetchMapTas(byId[id]);
  console.log(`TAS: ${fresh.length} new uploads, ${ids.length} Kacky maps re-checked`);
}
// Upload dates for runs we don't have one for yet (1 request, at most once every 6 h)
const undated = Object.values(tas).flat().filter((r) => !dates[r.id]);
if (undated.length && now - (tstate.datesTried || 0) > 6 * 3600) {
  requests++;
  const minId = Math.min(...undated.map((r) => r.id));
  const list = (await tget(`/replays?minDate=${now - 180 * 86400}`)) || [];
  for (const r of list) if (r.id >= minId) dates[r.id] = r.date;
  tstate.datesTried = now;
}
// Still undated (older than the window above): look them up per map by TMX id, at most 10 maps per run
const stillUndated = Object.entries(tas).filter(([, rs]) => rs.some((r) => !dates[r.id]));
for (const [uid] of stillUndated.slice(0, 10)) {
  const m = maps.find((x) => x.uid === uid);
  if (!m?.tmx) continue;
  requests++;
  for (const r of (await tget(`/replays?tmx_id=${m.tmx}`)) || []) if (r.date) dates[r.id] = r.date;
}
await writeFile('data/tas_dates.json', JSON.stringify(dates));
if (cursorOk) tstate.lastCheck = now;
await writeFile('data/tas.json', JSON.stringify(tas));
await writeFile('.state/tmtas_state.json', JSON.stringify(tstate));
console.log(`TAS: ${Object.keys(tas).length} maps with runs, ${requests} TMTAS requests this run`);

// Post new TAS runs to Discord right away, before the slow WR refresh (up to 10 min).
// Gap vs WR uses the last saved WRs. Webhook URL only from the env; a failure never fails the job.
// Runs already posted are remembered in .state (Actions cache, saved even when the job fails),
// so a run whose tas.json commit was lost is not posted a second time.
const fresh = unposted(newRuns(tasBefore, tas), tstate.posted);
const hook = process.env.DISCORD_TAS_WEBHOOK;
console.log(`Discord: ${fresh.length} new TAS runs`);
if (!hook) console.log('Discord: no webhook set');
else if (fresh.length) {
  const body = buildPayload(fresh, { maps, tas, wr: await readJson('data/wr.json', {}) });
  if (body && await postWebhook(hook, body)) {
    tstate.posted = remember(tstate.posted, fresh.map((f) => f.run.id));
    await writeFile('.state/tmtas_state.json', JSON.stringify(tstate));
  }
}

// 3. Human WRs from Trackmania.io — rate limited, so each run gets a time budget
//    and refreshes the maps that were checked longest ago first.
const BUDGET = Number(process.env.WR_BUDGET_MIN || 10) * 60_000;
const wr = await readJson('data/wr.json', {});
const checked = await readJson('.state/wr_checked.json', Object.fromEntries(Object.entries(wr).map(([u, w]) => [u, w.c || 0])));
for (const w of Object.values(wr)) delete w.c;
// Maps whose WR moved in the last 30 days are checked every run; the rest take turns, oldest check first,
// WR_PER_RUN maps per run (default 130: every map at least every ~2 h at two runs an hour).
const PER_RUN = Number(process.env.WR_PER_RUN || 130);
const hotSince = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
const hot = (m) => (wr[m.uid]?.date || '') >= hotSince;
const hotMaps = maps.filter(hot);
const queue = [...hotMaps, ...maps.filter((m) => !hot(m)).sort((a, b) => (checked[a.uid] || 0) - (checked[b.uid] || 0)).slice(0, PER_RUN)];
const t0 = Date.now();
let nChecked = 0;
for (const m of queue) {
  if (Date.now() - t0 > BUDGET) break;
  try {
    const j = await tmioGet(`/leaderboard/${m.lb}/${m.uid}?offset=0&length=1`);
    if (!isWrResponse(j)) throw new Error('tm.io: no tops for ' + m.uid); // not a real check: stay queued
    const t = j.tops[0];
    if (t) wr[m.uid] = { t: t.time, by: t.player?.name, date: (t.timestamp || '').slice(0, 10) };
    checked[m.uid] = Date.now();
    nChecked++;
  } catch (e) { console.warn(e.message); }
  await sleep(700);
}
await writeFile('data/wr.json', JSON.stringify(wr));
await writeFile('.state/wr_checked.json', JSON.stringify(checked));
console.log(`WR: refreshed ${nChecked}/${maps.length} (${hotMaps.length} recently changed + ${queue.length - hotMaps.length} oldest) in ${Math.round((Date.now() - t0) / 1000)}s`);

