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

/** Oldest best TAS first (upload date, then replay id: some dates have no time); maps without a TAS go last.
 *  A run without a date was only just found by the map page's live check, so it counts as newest. */
const byTasDate = (dates, dir) => (a, b) => {
  if (!a.best || !b.best) return !a.best - !b.best || a.id - b.id;
  const at = (m) => dates[m.best.id] ?? Infinity;
  return dir * (at(a) === at(b) ? a.best.id - b.best.id : at(a) - at(b));
};

/** What the search looks in, lower-cased once per map. Runs can be replaced by the map page's live check, so the text belongs to one runs list. */
const searchText = new WeakMap(); // map → { runs, names (with number and map name), people }
function searchable(m) {
  let s = searchText.get(m);
  if (!s || s.runs !== m.runs) {
    const people = [m.author, m.wr?.by, ...m.runs.map((r) => r.by)].join(' ').toLowerCase();
    searchText.set(m, (s = { runs: m.runs, people, names: `${m.id} ${m.name} `.toLowerCase() + people }));
  }
  return s;
}

/** Apply the edition / search / filter / sort controls. `dates` (replay id -> upload time) is for the TAS date sorts. Returns a new array. */
export function filterMaps(maps, { ed = 0, q = '', filter = 'all', sort = 'id', dates = {} } = {}) {
  q = String(q || '').trim().toLowerCase();
  let list = maps.filter((m) => !ed || m.ed === ed);
  // A numeric query ("12", "#12") matches that exact map id (names embed it), plus authors/runners containing it.
  const num = /^#?\d+$/.test(q) ? +q.replace('#', '') : null;
  if (q) list = list.filter((m) => m.id === num || searchable(m)[num == null ? 'names' : 'people'].includes(q));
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
    newtas: byTasDate(dates, -1),
    oldtas: byTasDate(dates, 1),
  }[sort] || ((a, b) => a.id - b.id);
  return list.sort(order);
}

/** The maps before and after `id` in `list` (the grid's current order); null at either end. */
export function neighbours(list, id) {
  const i = list.findIndex((m) => m.id === id);
  if (i < 0) return { prev: null, next: null };
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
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

/** Each map's first TAS, oldest upload first (a run without a date was only just found, so it counts as newest). */
export function firstTases(maps, dates = {}) {
  const at = (r) => dates[r.id] ?? Infinity;
  const older = (a, b) => (at(a) === at(b) ? a.id - b.id : at(a) - at(b));
  return maps.filter((m) => m.best).map((m) => ({ m, r: [...m.runs].sort(older)[0] }))
    .sort((a, b) => older(a.r, b.r)).map((x) => ({ ...x, at: at(x.r) }));
}

/** Runner names of a run's `by` ("A, B" = a collab between A and B). */
export const runnersOf = (by) => String(by ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Search suggestions: players (TAS runners and human WR holders) whose name contains q, then maps that match
 *  by number, name or author (the same rules as the grid search). Runners with more best TASes come first. */
export function suggestions(maps, q, limit = 8) {
  q = String(q || '').trim().toLowerCase();
  if (!q) return [];
  const people = new Map(); // name → { tas: best TASes, wr: human WRs }
  const add = (n, k) => { const p = people.get(n) || { name: n, tas: 0, wr: 0, runs: 0 }; p[k]++; people.set(n, p); };
  for (const m of maps) {
    m.runs.forEach((r, i) => runnersOf(r.by).forEach((n) => add(n, i === 0 ? 'tas' : 'runs')));
    if (m.wr?.by) add(m.wr.by, 'wr');
  }
  const players = [...people.values()].filter((p) => p.name.toLowerCase().includes(q))
    .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || b.tas - a.tas || b.wr - a.wr || a.name.localeCompare(b.name))
    .slice(0, Math.min(limit, /^#?\d+$/.test(q) ? 2 : 4)).map((p) => ({ type: 'player', ...p }));
  const ms = filterMaps(maps, { q }).slice(0, limit - players.length).map((m) => ({ type: 'map', m }));
  return [...players, ...ms];
}

/** Share of a run credited to each runner: 1 solo, 0.5 each for a two-runner collab, and so on. */
export const shareOf = (by) => 1 / Math.max(1, runnersOf(by).length);

/** Credit as text: whole numbers plain, collab shares with one decimal (2.5). */
export const credit = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const sumShares = (xs) => xs.reduce((s, x) => s + x.share, 0);

/** The known spelling of a runner's, WR holder's or clip maker's name (any capitals); null if nobody has it. */
export function canonicalName(maps, name, videos = []) {
  const want = String(name ?? '').trim(), low = want.toLowerCase();
  if (!want) return null;
  const names = new Set([...maps.flatMap((m) => [...m.runs.flatMap((r) => runnersOf(r.by)), m.wr?.by]), ...videos.flatMap((v) => runnersOf(v.runner))].filter(Boolean));
  return names.has(want) ? want : [...names].find((n) => n.toLowerCase() === low) ?? null;
}

/** Everything a player has done: all their runs (with rank on the map), best TASes and human WRs.
 * Collab runs count for each runner by their share (`credit`, `saved` and per-edition `n`). */
export function playerSummary(maps, name) {
  const runs = [];
  maps.forEach((m) => m.runs.forEach((r, i) => { if (runnersOf(r.by).includes(name)) runs.push({ m, r, rank: i + 1, share: shareOf(r.by) }); }));
  runs.sort((a, b) => a.m.id - b.m.id);
  const tops = runs.filter((x) => x.rank === 1);
  return {
    runs, tops,
    credit: sumShares(tops),
    wrs: maps.filter((m) => m.wr?.by === name),
    saved: tops.reduce((s, x) => s + x.share * Math.min(x.m.gap ?? 0, 0), 0),
    perEdition: EDITIONS.map((e) => ({ e, n: sumShares(tops.filter((x) => x.m.ed === e)) })).filter((x) => x.n),
  };
}

/** Total time saved (ms, negative) over maps whose TAS beats the WR; slower TASes add nothing. */
export const savedSum = (ms) => ms.reduce((s, m) => s + Math.min(m.gap ?? 0, 0), 0);

/** Runner leaderboard: most best-TASes first, then most time saved.
 * A collab best TAS is split between its runners (0.5 each for two), for the count, time saved and cuts. */
export function runnerBoard(maps) {
  const by = {};
  maps.filter((m) => m.best).forEach((m) => runnersOf(m.best.by).forEach((n) => (by[n] ||= []).push({ m, share: shareOf(m.best.by) })));
  return Object.entries(by).map(([n, xs]) => ({
    n, ms: xs.map((x) => x.m), count: sumShares(xs),
    saved: xs.reduce((s, x) => s + x.share * Math.min(x.m.gap ?? 0, 0), 0),
    cut: (k) => sumShares(xs.filter((x) => x.m.cut === k)),
  })).sort((a, b) => b.count - a.count || a.saved - b.saved);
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
