// Data model: turns the JSON files in data/ into map objects, and answers questions about them.
// Pure functions (no DOM), so they can be tested with `node --test`.
import { videoKey } from './embed.js';

export const EDITIONS = [1, 2, 3, 4, 5, 6, 7];
export const CUTS = ['Normal cut', 'Uber', 'Noseboost'];

/** Download link of a TMTAS Exchange replay. */
export const replayUrl = (id) => `https://tmtas.exchange/api/replay?id=${id}`;

/** A WR from data/site.json's compact `w: [t, by, date]` (date optional). */
const wrFromTuple = ([t, by, date]) => (date ? { t, by, date } : { t, by });

/**
 * Combine data/*.json into one list of maps:
 * { ...map, wr, runs (fastest first), best, gap (ms, negative = TAS faster), cut, rating }
 * Tags flagged `outdated` (a faster TAS replaced the tagged run) are ignored.
 * WRs come either from `wr` keyed by uid (raw data/wr.json) or from each map's `w` (data/site.json).
 */
export function buildMaps({ maps = [], wr = {}, tas = {}, classify = {} }) {
  return maps.map(({ w: tuple, ...m }) => {
    // data/site.json leaves out replay links that follow the usual pattern
    const runs = (tas[m.uid] || []).map((r) => (r.replay ? r : { ...r, replay: replayUrl(r.id) })).sort((a, b) => a.t - b.t);
    const best = runs[0];
    const w = tuple?.[0] ? wrFromTuple(tuple) : wr[m.uid]?.t ? wr[m.uid] : undefined;
    const c = classify[m.uid]?.outdated ? {} : classify[m.uid] || {};
    return { name: `Kacky Reloaded #${m.id}`, ...m, wr: w, runs, best, gap: best && w ? best.t - w.t : null, cut: c.cut || '', rating: c.rating || '' };
  });
}

/** Apply the edition / search / filter / sort controls. Returns a new array. */
export function filterMaps(maps, { ed = 0, q = '', filter = 'all', sort = 'id' } = {}) {
  q = String(q || '').trim().toLowerCase();
  let list = maps.filter((m) => !ed || m.ed === ed);
  // A numeric query ("12", "#12") matches that exact map id (names embed it), plus authors/runners containing it.
  const num = /^#?\d+$/.test(q) ? +q.replace('#', '') : null;
  if (q) list = list.filter((m) => m.id === num || [...(num == null ? [m.id, m.name] : []), m.author, m.wr?.by, ...m.runs.map((r) => r.by)].join(' ').toLowerCase().includes(q));
  const keep = {
    tas: (m) => m.best,
    none: (m) => !m.best,
  }[filter] || (CUTS.includes(filter) ? (m) => m.cut === filter : null);
  if (keep) list = list.filter(keep);
  const order = {
    id: (a, b) => a.id - b.id,
    gap: (a, b) => (a.gap ?? 1e12) - (b.gap ?? 1e12),
    wr: (a, b) => (a.wr?.t ?? 1e12) - (b.wr?.t ?? 1e12),
    recent: (a, b) => (b.wr?.date || '').localeCompare(a.wr?.date || ''),
  }[sort] || ((a, b) => a.id - b.id);
  return list.sort(order);
}

/** The clip for a run: a video added while that exact time was the map's best,
 *  else the video the runner attached to the run on TMTAS Exchange. */
export function clipFor(m, r, videos) {
  const v = videos.filter((x) => x.map === m.id);
  return v.find((x) => x.forTas != null && Math.abs(x.forTas - r.t / 1000) < 0.0005)
    || (m.best && m.best.id === r.id ? v.find((x) => !x.outdated && x.forTas == null) : null)
    || (r.video ? runVideo(m, r) : null);
}

/** A run's TMTAS Exchange video in the same shape as a sheet video. */
export const runVideo = (m, r) => ({ map: m.id, url: r.video, title: '', runner: r.by, forTas: r.t / 1000, outdated: m.best?.id !== r.id, source: 'tmtas' });

/** Sheet videos plus videos attached to runs on TMTAS Exchange (skipping links the sheet already has). */
//  The same video linked twice (sheet + TMTAS, or share links that differ only by ?si=) shows once per map.
export function allVideos(maps, videos = []) {
  const seen = new Set();
  const once = (v) => { const k = v.map + ' ' + videoKey(v.url); if (seen.has(k)) return false; seen.add(k); return true; };
  const sheet = videos.filter(once);
  const extra = maps.flatMap((m) => m.runs.filter((r) => r.video).map((r) => runVideo(m, r))).filter(once);
  return [...sheet, ...extra];
}

/** The newest TAS uploads (by upload date, then replay id). */
export function latestRuns(maps, { ed = 0, dates = {}, videos = [], n = 5 } = {}) {
  return maps.filter((m) => !ed || m.ed === ed)
    .flatMap((m) => m.runs.map((r, i) => ({ m, r, rank: i + 1 })))
    .sort((a, b) => (dates[b.r.id] || 0) - (dates[a.r.id] || 0) || b.r.id - a.r.id)
    .slice(0, n)
    .map((x) => ({ ...x, clip: clipFor(x.m, x.r, videos), date: dates[x.r.id] }));
}

/** Everything a player has done: all their runs (with rank on the map), best TASes and human WRs. */
export function playerSummary(maps, name) {
  const runs = [];
  maps.forEach((m) => m.runs.forEach((r, i) => { if (r.by === name) runs.push({ m, r, rank: i + 1 }); }));
  runs.sort((a, b) => a.m.id - b.m.id);
  const tops = runs.filter((x) => x.rank === 1);
  return {
    runs, tops,
    wrs: maps.filter((m) => m.wr?.by === name),
    saved: savedSum(tops.map((x) => x.m)),
    perEdition: EDITIONS.map((e) => ({ e, n: tops.filter((x) => x.m.ed === e).length })).filter((x) => x.n),
  };
}

/** Total time saved (ms, negative) over maps whose TAS beats the WR; slower TASes add nothing. */
export const savedSum = (ms) => ms.reduce((s, m) => s + Math.min(m.gap ?? 0, 0), 0);

/** Runner leaderboard: most best-TASes first, then most time saved. */
export function runnerBoard(maps) {
  const by = {};
  maps.filter((m) => m.best).forEach((m) => (by[m.best.by] ||= []).push(m));
  return Object.entries(by).map(([n, ms]) => ({ n, ms, saved: savedSum(ms) }))
    .sort((a, b) => b.ms.length - a.ms.length || a.saved - b.saved);
}

/** Share of the WR the TAS saves (0.25 = 25% faster); null without both times. */
export const savedPct = (m) => (m.best && m.wr?.t ? -m.gap / m.wr.t : null);

/** Main-menu categories: '' (no cut) plus CUTS. */
export const CATEGORIES = [['', 'No cut'], ...CUTS.map((k) => [k, k])];

/** Fastest-improvement TASes by saved %, optionally one category (`cut`: undefined = all, '' = no cut). */
export function topBySaved(maps, cut, n = 10) {
  return maps.filter((m) => savedPct(m) != null && (cut === undefined || m.cut === cut))
    .sort((a, b) => savedPct(b) - savedPct(a)).slice(0, n);
}
