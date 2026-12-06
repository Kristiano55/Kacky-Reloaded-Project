// Helpers for TMTAS Exchange responses.

/** Replay id -> video link, from a /leaderboardCategories response ({ Category: { replays: [{ id, video_link }] } }).
 *  Only http(s) links are kept. */
export function videoLinks(j) {
  const out = {};
  for (const c of Object.values(j || {})) {
    for (const r of c?.replays || []) {
      const v = String(r?.video_link || '').trim();
      if (r?.id && /^https?:\/\//i.test(v)) out[r.id] = v;
    }
  }
  return out;
}
