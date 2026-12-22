// Decisions made by scripts/update.mjs, as pure functions (no network, no files) so they can be tested.
import { replayUrl } from '../../js/model.js';

const DAY = 86400;

/** Trackmania name without formatting codes ($f00, $o, $i, $$ …). */
export const strip = (s) => String(s || '').replace(/\$([0-9a-f]{3}|[a-z$<>])/gi, '').trim();

/** Replay id from a TMTAS replay URL (…/api/replay?id=123); 0 when the URL is missing or has no id. */
export const replayId = (url) => {
  try { const n = Number(new URL(url).searchParams.get('id')); return Number.isInteger(n) && n > 0 ? n : 0; } catch { return 0; }
};

/** Runs from a TMTAS /tick/leaderboard answer, or null when it has no records list (a failed request).
 *  A record without a usable replay link or time is skipped, so one odd record can't stop the whole update.
 *  The link itself is rebuilt from the replay id, never stored as the API gave it. */
export function parseLeaderboard(j) {
  if (!j || !Array.isArray(j.records)) return null;
  const cats = Object.fromEntries((j.categories || []).map((c) => [c.id, c.name]));
  return j.records.map((r) => ({ r, id: replayId(r.replay_url) }))
    .map(({ r, id }) => ({ by: r.name, t: r.time_ms, replay: replayUrl(id), id, cat: cats[r.category_id] || '' }))
    .filter((r) => r.id && Number.isFinite(r.t) && r.t > 0);
}

/** Whether this run re-checks every map: on request, once a day, on the first run, or before video links were tracked. */
export const isFullSweep = (tstate, now, force = false) =>
  force || now - (tstate.lastFull || 0) > DAY || !tstate.lastCheck || !tstate.videos;

/** First upload date to ask TMTAS for. Uploaders often backdate runs, so look 2 days before the last check. */
export const replaysSince = (lastCheck) => lastCheck - 2 * DAY;

/** Uploads from /replays that aren't in tas.json yet (matched by replay id). */
export function newUploads(recent, tas) {
  const known = new Set(Object.values(tas).flat().map((r) => r.id));
  return (recent || []).filter((r) => !known.has(r.id));
}

/** Map numbers to re-check for these uploads. `tracks`: TMTAS track id -> map # (0 = not a Kacky map). */
export const mapsToCheck = (uploads, tracks) => [...new Set(uploads.map((r) => tracks[r.track_id]).filter(Boolean))];

/** Map # for a TMTAS track: by map uid first, else "Kacky Reloaded #123" in the name (which may carry
 *  Trackmania colour codes like "$f00Kacky" or a suffix like " [v2]"). Undefined when it isn't one of our maps. */
export function trackMapId(t, byUid, byId) {
  const n = byUid[t.uid]?.id ?? Number(strip(t.track_name).match(/Kacky Reloaded #(\d+)(?!\d)/i)?.[1]);
  return byId[n] ? n : undefined;
}

/** Maps whose WR to refresh this run: every map whose WR changed in the last 30 days,
 *  then `perRun` of the rest, checked longest ago first. -> { hot, queue } */
export function wrQueue(maps, wr, checked, { now = Date.now(), perRun = 130 } = {}) {
  const since = new Date(now - 30 * DAY * 1000).toISOString().slice(0, 10);
  const isHot = (m) => (wr[m.uid]?.date || '') >= since;
  const hot = maps.filter(isHot);
  const rest = maps.filter((m) => !isHot(m)).sort((a, b) => (checked[a.uid] || 0) - (checked[b.uid] || 0)).slice(0, perRun);
  return { hot, queue: [...hot, ...rest] };
}

/** The WR entry stored for a Trackmania.io leaderboard top (undefined when the leaderboard is empty). */
export const wrEntry = (top) => (top ? { t: top.time, by: top.player?.name, date: (top.timestamp || '').slice(0, 10) } : undefined);

/** Maps of one campaign part (25 maps) from Trackmania.io, numbered across editions: KR1 #1 … KR7 #525. */
export const campaignMaps = (c, ed, part, campaign) => c.playlist.map((m, i) => ({
  id: (ed - 1) * 75 + (part - 1) * 25 + i + 1, ed, part, uid: m.mapUid,
  name: strip(m.name), author: m.authorplayer?.name || '', at: m.authorScore,
  lb: c.leaderboarduid, campaign, thumb: m.thumbnailUrl || '', file: m.fileUrl || '', tmx: m.exchangeid || 0,
}));

/** Whether a WR sweep is due: never ran (last missing/0) or at least `gapMin` minutes since `last` (ms). */
export const wrDue = (last, now, gapMin = 25) => !last || now - last >= gapMin * 60_000;

/** Which parts of update.mjs to run: --tas-only, --wr-only, or both. -> { tas, wr } */
export const runMode = (argv) => ({ tas: !argv.includes('--wr-only'), wr: !argv.includes('--tas-only') });

/** Upload dates only for runs the site lists. TMTAS /replays returns every game's uploads; keeping those
 *  made a data commit (and a deploy) for each non-Kacky upload. */
export function keepListedDates(dates, tas) {
  const ids = new Set(Object.values(tas).flat().map((r) => String(r.id)));
  return Object.fromEntries(Object.entries(dates).filter(([id]) => ids.has(id)));
}
