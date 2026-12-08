// Upload dates from TMTAS responses.

/** Replay id -> upload time (unix s) from any TMTAS list of replays/records that carries a date.
 *  Accepts unix seconds/ms or ISO strings in `date`, `upload_date` or `created_at`. */
export function replayDates(list) {
  const out = {};
  for (const r of Array.isArray(list) ? list : []) {
    const v = r?.date ?? r?.upload_date ?? r?.created_at;
    if (v == null || v === '') continue;
    let t = typeof v === 'number' || /^\d+$/.test(String(v)) ? Number(v) : Date.parse(v) / 1000;
    if (t > 1e12) t = t / 1000;
    if (r?.id && Number.isFinite(t) && t > 0) out[r.id] = Math.floor(t);
  }
  return out;
}

/** Same for a /leaderboardCategories response ({ Category: { replays: [...] } }). */
export const categoryDates = (j) => Object.assign({}, ...Object.values(j || {}).map((c) => replayDates(c?.replays)));
