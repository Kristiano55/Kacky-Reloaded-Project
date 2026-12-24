// Refreshes data/maps.json, data/wr.json and data/tas.json.
// Sources: Trackmania.io (maps + human world records) and TMTAS Exchange (TAS runs).
// Run: node scripts/update.mjs [--tas-only | --wr-only] [--maps] [--full-tas]   (Node 18+)
//   --tas-only: maps + TAS runs + Discord/Sheet posts, no WR sweep.
//   --wr-only: maps + WR sweep only; skipped when the last sweep was < WR_MIN_GAP_MIN (default 25) min ago.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { videoLinks } from './lib/tmtas.mjs';
import { replayDates, categoryDates } from './lib/dates.mjs';
import { newRuns, buildPayload, postWebhook } from './lib/discord.mjs';
import { runRows, runsEvent, postSheet } from './lib/sheet.mjs';
import { tmioGet, tmtasGet, isWrResponse } from './lib/http.mjs';
import { guardRuns, unposted, toRetry, remember } from './lib/guards.mjs';
import { replayId, parseLeaderboard, isFullSweep, replaysSince, newUploads, mapsToCheck, trackMapId, wrQueue, wrEntry, campaignMaps, wrDue, runMode, keepListedDates } from './lib/update.mjs';

const CLUB = 3074;
const CAMPAIGNS = {
  1: [4398, 4399, 4400], 2: [13182, 13183, 13184], 3: [29580, 29581, 29583],
  4: [50111, 50112, 50113], 5: [81240, 81241, 81242], 6: [114976, 114977, 114978],
  7: [164289, 164293, 164294],
};
const mode = runMode(process.argv);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      maps.push(...campaignMaps(await tmioGet(`/campaign/${CLUB}/${id}`), +ed, p + 1, id));
      await sleep(1500);
    }
  }
  await writeFile('data/maps.json', JSON.stringify(maps));
}

if (mode.tas) {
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
    const runs = parseLeaderboard(j);
    if (!runs) return false; // failed request: keep what we have
    // Backfill upload dates from data we fetch anyway (records / categories carry them when TMTAS sends one)
    const recDates = replayDates(j.records.map((r) => ({ ...r, id: replayId(r.replay_url) })));
    for (const [id, d] of Object.entries(recDates)) dates[id] ??= d;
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

  // TMTAS track id -> map #, refreshed only when an unknown track shows up. Lists every TM2020 track and
  // matches by map uid: a name search misses tracks whose names carry colour codes ("$f00Kacky Re$0f0loaded #177").
  // `want`: track ids we're looking for; the list is newest first, so paging stops once all of them are found.
  async function refreshTracks(want = null) {
    const left = want && new Set([...want].map(String));
    let done = false;
    for (let from = 1; from < 20000; from += 50) {
      requests++;
      const j = await tget(`/tracks?exchange=tm2020&amount=50&fromResultIndex=${from}`);
      const res = j?.results;
      if (!Array.isArray(res)) return false; // failed request: try again next time
      for (const t of res) {
        const n = trackMapId(t, byUid, byId);
        if (n) tstate.tracks[t.track_id] = n;
        // the track with the map's own uid is the one whose runs and videos the site shows (not a "[v2]" copy)
        if (n && byUid[t.uid]) (tstate.trackByUid ||= {})[n] = t.track_id;
        left?.delete(String(t.track_id));
      }
      if (left && !left.size) break;
      if (res.length < 50 || from + 50 > (j.total || 0)) { done = true; break; }
    }
    if (done && !want) tstate.tracksByUid = 1;
    return true;
  }

  // Older runs looked tracks up by name only, and remembered colour-coded Kacky tracks as "not ours" (0):
  // forget those once so the uid lookup can place them.
  if (!tstate.tracksByUid) for (const [t, n] of Object.entries(tstate.tracks)) if (!n) delete tstate.tracks[t];

  // map # -> TMTAS track id (reverse of tstate.tracks)
  let trackOf = {};
  const indexTracks = () => {
    trackOf = {};
    for (const [t, n] of Object.entries(tstate.tracks)) if (n) trackOf[n] = t;
    Object.assign(trackOf, tstate.trackByUid);
  };
  indexTracks();

  const now = Math.floor(Date.now() / 1000);
  let cursorOk = true; // false if TMTAS didn't answer (/replays, or the full sweep): keep lastCheck so nothing is skipped
  // `videos`: one full sweep the first time this runs with video links, so every run gets its link right away
  const full = isFullSweep(tstate, now, process.argv.includes('--full-tas'));
  if (full) {
    // Video links need each map's TMTAS track id: look them up once if any map with runs lacks one
    if (!tstate.tracksByUid || maps.some((m) => tas[m.uid] && !trackOf[m.id] && now - (tstate.tracksTried || 0) > 7 * 86400)) {
      await refreshTracks(); tstate.tracksTried = now; indexTracks();
    }
    for (let i = 0; i < maps.length && cursorOk; i += 8) {
      cursorOk = (await Promise.all(maps.slice(i, i + 8).map(fetchMapTas))).some(Boolean); // 8 failures in a row: it's down
      await sleep(150);
    }
    if (cursorOk) { tstate.lastFull = now; tstate.videos = 1; console.log('TAS: full sweep'); }
    else console.warn('TAS: TMTAS is not answering, stopped the full sweep; the next run tries again');
  } else {
    requests++;
    // TMTAS `date` is the run's own date, which uploaders often backdate; runs we already have are skipped by id
    const got = await tget(`/replays?minDate=${replaysSince(tstate.lastCheck)}`);
    cursorOk = Array.isArray(got);
    if (!cursorOk) console.warn('TAS: /replays request failed, keeping lastCheck');
    const recent = cursorOk ? got : [];
    for (const r of recent) dates[r.id] = r.date;
    const fresh = newUploads(recent, tas);
    const unknown = new Set(fresh.filter((r) => !(r.track_id in tstate.tracks)).map((r) => r.track_id));
    if (unknown.size && await refreshTracks(unknown)) {
      // anything still unknown is not a Kacky Reloaded map: remember that too
      for (const t of unknown) if (!(t in tstate.tracks)) tstate.tracks[t] = 0;
    }
    indexTracks();
    const ids = mapsToCheck(fresh, tstate.tracks);
    for (const id of ids) await fetchMapTas(byId[id]);
    console.log(`TAS: ${fresh.length} new uploads, ${ids.length} Kacky maps re-checked`);
  }
  // Upload dates for runs we don't have one for yet (1 request, at most once every 6 h)
  const undated = Object.values(tas).flat().filter((r) => !dates[r.id]);
  if (undated.length && now - (tstate.datesTried || 0) > 6 * 3600) {
    requests++;
    const minId = Math.min(...undated.map((r) => r.id));
    const list = await tget(`/replays?minDate=${now - 180 * 86400}`);
    for (const r of Array.isArray(list) ? list : []) if (r.id >= minId) dates[r.id] = r.date;
    if (Array.isArray(list)) tstate.datesTried = now;
    // Still undated (older than the window above): look them up per map by TMX id, at most 10 maps.
    // Same 6-hour pace, so a run TMTAS never dates doesn't cost requests every 30 minutes.
    const stillUndated = Object.entries(tas).filter(([, rs]) => rs.some((r) => !dates[r.id]));
    for (const [uid] of stillUndated.slice(0, 10)) {
      const m = byUid[uid];
      if (!m?.tmx) continue;
      requests++;
      const got = await tget(`/replays?tmx_id=${m.tmx}`);
      for (const r of Array.isArray(got) ? got : []) if (r.date) dates[r.id] = r.date;
    }
  }
  await writeFile('data/tas_dates.json', JSON.stringify(keepListedDates(dates, tas)));
  if (cursorOk) tstate.lastCheck = now;
  await writeFile('data/tas.json', JSON.stringify(tas));
  await writeFile('.state/tmtas_state.json', JSON.stringify(tstate));
  console.log(`TAS: ${Object.keys(tas).length} maps with runs, ${requests} TMTAS requests this run`);

  // Post new TAS runs to Discord right away, before the slow WR refresh (up to 10 min).
  // Gap vs WR uses the last saved WRs. Webhook URL only from the env; a failure never fails the job.
  // Runs already posted are remembered in .state (Actions cache, saved even when the job fails),
  // so a run whose tas.json commit was lost is not posted a second time.
  // A failed post is remembered too (tstate.unsent) and tried again next run: tas.json already lists the run by then.
  const retry = toRetry(tstate.unsent, tas);
  const found = unposted(newRuns(tasBefore, tas), [...(tstate.posted || []), ...retry.map((f) => f.run.id)]);
  const fresh = [...retry, ...found];
  const hook = process.env.DISCORD_TAS_WEBHOOK;
  console.log(`Discord: ${found.length} new TAS runs${retry.length ? `, ${retry.length} to try again` : ''}`);
  if (!hook) console.log('Discord: no webhook set');
  else if (fresh.length) {
    const body = buildPayload(fresh, { maps, tas, wr: await readJson('data/wr.json', {}) });
    if (body && await postWebhook(hook, body)) {
      tstate.posted = remember(tstate.posted, fresh.map((f) => f.run.id));
      delete tstate.unsent;
    } else tstate.unsent = Object.fromEntries(fresh.map((f) => [f.run.id, tstate.unsent?.[f.run.id] ?? Date.now()]));
    await writeFile('.state/tmtas_state.json', JSON.stringify(tstate));
  }
  // Same runs to the Google Sheet's Alerts tab (SHEET_WEBHOOK). Independent of Discord; never fails the job.
  if (found.length && process.env.SHEET_WEBHOOK) {
    await postSheet(process.env.SHEET_WEBHOOK, runsEvent(runRows(found, { maps, tas, wr: await readJson('data/wr.json', {}) })));
  }
}

if (mode.wr && !wrDue((await readJson('.state/wr_last.json', {})).at, Date.now(), Number(process.env.WR_MIN_GAP_MIN || 25))) {
  console.log(`WR: last sweep ${Math.round((Date.now() - ((await readJson('.state/wr_last.json', {})).at || 0)) / 60_000)} min ago, skipping`);
  process.exit(0);
}

if (mode.wr) {
  // 3. Human WRs from Trackmania.io — rate limited, so each run gets a time budget
  //    and refreshes the maps that were checked longest ago first.
  const BUDGET = Number(process.env.WR_BUDGET_MIN || 10) * 60_000;
  const wr = await readJson('data/wr.json', {});
  const checked = await readJson('.state/wr_checked.json', Object.fromEntries(Object.entries(wr).map(([u, w]) => [u, w.c || 0])));
  for (const w of Object.values(wr)) delete w.c;
  // Maps whose WR moved in the last 30 days are checked every run; the rest take turns, oldest check first,
  // WR_PER_RUN maps per run (default 130: every map at least every ~2 h at two runs an hour).
  const { hot: hotMaps, queue } = wrQueue(maps, wr, checked, { perRun: Number(process.env.WR_PER_RUN || 130) });
  const t0 = Date.now();
  let nChecked = 0;
  for (const m of queue) {
    if (Date.now() - t0 > BUDGET) break;
    try {
      const j = await tmioGet(`/leaderboard/${m.lb}/${m.uid}?offset=0&length=1`);
      if (!isWrResponse(j)) throw new Error('tm.io: no tops for ' + m.uid); // not a real check: stay queued
      const w = wrEntry(j.tops[0]);
      if (w) wr[m.uid] = w;
      checked[m.uid] = Date.now();
      nChecked++;
    } catch (e) { console.warn(e.message); }
    await sleep(700);
  }
  await writeFile('data/wr.json', JSON.stringify(wr));
  await writeFile('.state/wr_checked.json', JSON.stringify(checked));
  console.log(`WR: refreshed ${nChecked}/${maps.length} (${hotMaps.length} recently changed + ${queue.length - hotMaps.length} oldest) in ${Math.round((Date.now() - t0) / 1000)}s`);
  await writeFile('.state/wr_last.json', JSON.stringify({ at: Date.now() }));
}

