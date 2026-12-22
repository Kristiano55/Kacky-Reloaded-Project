// Discord webhook posts for new TAS runs. Message building is pure (unit-tested); postWebhook does the I/O.
import { fmt, fmtGap } from '../../js/format.js';

import { SITE_URL } from './site_url.mjs';

export const SITE = SITE_URL;
// Edition colours (KR1 = index 1), also used by scripts/build_pages.mjs and scripts/og_card.mjs
export const COL = ['', '#ffffff', '#5bff8a', '#3da5ff', '#ff4d6d', '#b06bff', '#ffc83d', '#35e0ff'];
export const MAX_POSTS = 10;

/** Escapes Discord markdown so a runner name renders literally. */
export const escMd = (s) => String(s ?? '').replace(/[\\*_~`|>#[\]()<:@-]/g, '\\$&');

/** Runs in `after` whose replay id was not in `before` -> [{ uid, run }].
 *  Empty when `before` had no runs at all (first run / backfill guard). */
export function newRuns(before, after) {
  const old = new Set(Object.values(before || {}).flat().map((r) => r.id));
  if (!old.size) return [];
  const out = [];
  for (const [uid, rs] of Object.entries(after || {})) for (const run of rs) if (!old.has(run.id)) out.push({ uid, run });
  return out;
}

/** One embed for a run. `runs` = all runs on that map, `wr` = { t } or undefined.
 *  Fields: runner(s), time, gap vs WR, and gap vs the previous best TAS (only when there was one). */
export function runEmbed(map, run, runs, wr) {
  const rank = [...runs].sort((a, b) => a.t - b.t).findIndex((r) => r.id === run.id) + 1;
  const prev = runs.filter((r) => r.id !== run.id).reduce((b, r) => (b && b.t <= r.t ? b : r), null);
  const fields = [
    { name: /,/.test(run.by || '') ? 'Runners' : 'Runner', value: escMd(run.by) || '?', inline: true },
    { name: 'Time', value: fmt(run.t), inline: true },
    { name: 'Gap to WR', value: wr?.t != null ? fmtGap(run.t - wr.t) : '—', inline: true },
  ];
  if (prev) fields.push({ name: 'Gap to TAS', value: fmtGap(run.t - prev.t), inline: true });
  const e = {
    author: { name: rank === 1 ? 'New best TAS' : 'New TAS', url: SITE },
    title: `KR${map.ed} #${map.id}`,
    url: `${SITE}/m/${map.id}.html`,
    color: parseInt((COL[map.ed] || '#ffffff').slice(1), 16),
    fields,
    footer: { text: 'Kacky Reloaded TAS' },
  };
  if (map.author) e.description = `Map by ${escMd(map.author)}`;
  // Full-width map picture: the full-size Nadeo thumbnail, else the site's own banner crop
  const img = /^https?:\/\//i.test(map.thumb || '') ? map.thumb : `${SITE}/thumbs/${map.id}.webp`;
  e.image = { url: img };
  return e;
}

/** Webhook body for the new runs: up to MAX_POSTS embeds, plus a "+N more" line. Null when nothing to post. */
export function buildPayload(fresh, { maps, tas, wr }) {
  const byUid = Object.fromEntries((maps || []).map((m) => [m.uid, m]));
  const known = (fresh || []).filter((f) => byUid[f.uid]);
  if (!known.length) return null;
  const body = {
    embeds: known.slice(0, MAX_POSTS).map((f) => runEmbed(byUid[f.uid], f.run, tas?.[f.uid] || [f.run], wr?.[f.uid])),
    allowed_mentions: { parse: [] },
  };
  if (known.length > MAX_POSTS) body.content = `+${known.length - MAX_POSTS} more`;
  return body;
}

/** POSTs to the webhook with one retry on 429. Never throws, never logs the URL (only the HTTP status). */
export async function postWebhook(url, body, { fetch: f = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!url) { console.log('Discord: no webhook set'); return false; }
  try {
    for (let i = 0; i < 2; i++) {
      const res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.status === 429 && i === 0) {
        const j = await res.json().catch(() => ({}));
        await sleep(Math.min(Number(j.retry_after) || 2, 60) * 1000);
        continue;
      }
      // Discord's error text (e.g. "Unknown Webhook", "Invalid Form Body") never contains the URL
      const why = res.ok ? '' : ' ' + String(await res.text?.().catch(() => '') || '').slice(0, 300);
      console.log(`Discord: webhook HTTP ${res.status}${why}`);
      return res.ok;
    }
  } catch { console.log('Discord: webhook request failed'); }
  return false;
}
