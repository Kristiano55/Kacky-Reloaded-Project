// Guards that stop a bad fetch or a broken sheet from wiping site data. Pure functions (unit-tested).

export const MAP_COUNT = 525;
export const SHEET_MAPS_COLS = ['#', 'Cut', 'Rating', 'Video link', 'Video title'];
export const SHEET_COMP_COLS = ['Map #', 'Runner', 'Video link', 'Title'];

/** Required column names that are not in the CSV header (case and spaces ignored). */
export function missingColumns(head, required) {
  const have = new Set((head || []).map((h) => String(h).trim().toLowerCase()));
  return required.filter((c) => !have.has(c.toLowerCase()));
}

/** Decides what to store for a map after TMTAS answered with `next` runs.
 *  Keeps `prev` when the answer is empty or lost more than half of 4+ runs:
 *  TMTAS hiccups look like that far more often than real deletions do.
 *  `force` (a manual --full-tas run) takes TMTAS's answer as it is, so real deletions can reach the site.
 *  -> { runs, kept } where kept = true means `next` was ignored. */
export function guardRuns(prev, next, { force = false } = {}) {
  const p = prev?.length || 0, n = next?.length || 0;
  if (!force && p && (!n || (p >= 4 && n < p / 2))) return { runs: prev, kept: true };
  return { runs: next || [], kept: false };
}

/** Runs posted to Discord already (by replay id) are left out, so a run is never posted twice. */
export const unposted = (fresh, posted) => {
  const seen = new Set(posted || []);
  return (fresh || []).filter((f) => !seen.has(f.run.id));
};

/** Runs whose Discord post failed (`waiting`: replay id -> ms of the first try) that are still listed in `tas` and
 *  under a day old, so the next run tries them again. After a day it's old news: dropped. */
export function toRetry(waiting, tas, now = Date.now()) {
  return Object.entries(tas || {}).flatMap(([uid, runs]) => runs.map((run) => ({ uid, run })))
    .filter((f) => now - (waiting?.[f.run.id] ?? 0) < 86_400_000);
}

/** Adds ids to the posted list, keeping only the newest `max` so the state file stays small. */
export const remember = (posted, ids, max = 5000) => [...new Set([...(posted || []), ...ids])].slice(-max);

/** Did a list shrink so much that a broken source is likelier than real deletions? (more than half of 4+ entries) */
export const lostTooMany = (before, after) => before >= 4 && after < before / 2;

const goodTime = (t) => Number.isFinite(t) && t > 0;

/** Sanity checks before data is saved or deployed. `prevTas` / `prevWr` = the files as last saved (optional).
 *  Returns a list of problems; empty means the data is fine. */
export function validateData({ maps, tas, wr, prevTas, prevWr }) {
  const errs = [];
  if (!Array.isArray(maps) || maps.length !== MAP_COUNT) errs.push(`maps.json: expected ${MAP_COUNT} maps, got ${Array.isArray(maps) ? maps.length : 'none'}`);
  const uids = new Set((maps || []).map((m) => m.uid));
  if (Array.isArray(maps) && (uids.size !== maps.length || new Set(maps.map((m) => m.id)).size !== maps.length)) errs.push('maps.json: duplicate map ids or uids');
  if (!tas || typeof tas !== 'object' || Array.isArray(tas)) errs.push('tas.json: not an object');
  else {
    for (const [uid, runs] of Object.entries(tas)) {
      if (!uids.has(uid)) errs.push(`tas.json: unknown map ${uid}`);
      if (!Array.isArray(runs) || !runs.length) { errs.push(`tas.json: map ${uid} has an empty run list`); continue; }
      for (const r of runs) if (!goodTime(r?.t) || !Number.isInteger(r?.id)) errs.push(`tas.json: bad run on ${uid}: ${JSON.stringify(r)}`);
    }
    for (const [uid, runs] of Object.entries(prevTas || {})) if (runs?.length && !tas[uid]?.length) errs.push(`tas.json: map ${uid} lost all its runs`);
  }
  if (!wr || typeof wr !== 'object' || Array.isArray(wr)) errs.push('wr.json: not an object');
  else for (const [uid, w] of Object.entries(wr)) if (!goodTime(w?.t)) errs.push(`wr.json: bad time on ${uid}: ${JSON.stringify(w)}`);
  // the WR sweep only adds and updates, so a WR that disappears means a broken file
  const lostWr = Object.keys(prevWr || {}).filter((uid) => !wr?.[uid]);
  if (lostWr.length) errs.push(`wr.json: ${lostWr.length} maps lost their WR`);
  return errs;
}
