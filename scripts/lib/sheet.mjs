// Google Sheet webhook: whenever an alert fires (new TAS runs, stale data, recovery) the same event
// is sent to the sheet's Apps Script web app (sheet/webhook.gs), which logs it on an "Alerts" tab.
// After a deploy, a "refresh" event makes the Maps tab re-import the site's CSV feeds right away
// instead of waiting for Google's ~1 h IMPORTDATA cache.
// Body building is pure (unit-tested); postSheet does the I/O. The URL comes only from the
// SHEET_WEBHOOK secret and is never logged; SHEET_WEBHOOK_KEY (optional) proves the post is ours.
import { fmt, fmtGap } from '../../js/format.js';
import { SITE } from './discord.mjs';

const { AbortSignal } = globalThis;

/** One Alerts-tab row per new run: Map # | Edition | Runner | Time | Rank | Gap vs WR | Category | Video | Link */
export function runRows(fresh, { maps, tas, wr }) {
  const byUid = Object.fromEntries((maps || []).map((m) => [m.uid, m]));
  return (fresh || []).filter((f) => byUid[f.uid]).map(({ uid, run }) => {
    const m = byUid[uid];
    const rank = [...(tas?.[uid] || [run])].sort((a, b) => a.t - b.t).findIndex((r) => r.id === run.id) + 1;
    const w = wr?.[uid]?.t;
    return [m.id, `KR${m.ed}`, String(run.by ?? ''), fmt(run.t), rank === 1 ? '#1 (new best TAS)' : `#${rank || '?'}`,
      w != null ? fmtGap(run.t - w) : '', String(run.cat ?? ''), /^https?:\/\//i.test(run.video || '') ? run.video : '', `${SITE}/m/${m.id}.html`];
  });
}

/** Event bodies. `at` = ISO time the alert fired. */
export const runsEvent = (rows, at = new Date().toISOString()) => (rows.length ? { type: 'runs', at, rows } : null);
export const alertEvent = (kind, reasons, link, at = new Date().toISOString()) => ({ type: 'alert', at, kind, details: (reasons || []).join(' '), link });
export const refreshEvent = (version, at = new Date().toISOString()) => ({ type: 'refresh', at, version: String(version) });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** POSTs JSON to the Apps Script web app. Never throws, never logs the URL. Apps Script answers with a
 *  302 to the result page; fetch follows it, and the script has already run by then.
 *  Retries once after `retryMs` when the request fails, the status is 5xx or the script says it's busy. */
export async function postSheet(url, body, { fetch: f = globalThis.fetch, timeoutMs = 30_000, sleep = wait, retryMs = 3000, key = process.env.SHEET_WEBHOOK_KEY } = {}) {
  if (!url) { console.log('Sheet: no webhook set'); return false; }
  if (!body) return false;
  if (key) body = { ...body, key }; // checked by sheet/webhook.gs
  for (let attempt = 1; ; attempt++) {
    let retry;
    try {
      const res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      const text = String(await res.text?.().catch(() => '') || '');
      let ok = res.ok, j = null;
      try { j = JSON.parse(text); ok = ok && j?.ok === true; } catch { ok = false; }
      console.log(`Sheet: ${body.type} HTTP ${res.status}${ok ? '' : ' ' + text.slice(0, 200)}`);
      if (ok) return true;
      retry = res.status >= 500 || j?.error === 'busy';
    } catch { console.log('Sheet: webhook request failed'); retry = true; }
    if (!retry || attempt >= 2) return false;
    await sleep(retryMs);
  }
}

/** Wait until the live site serves feed version `v` (data/version.json), so the sheet doesn't re-import
 *  the old CSVs and then skip the new ones as "already seen". The main host (Cloudflare Pages) builds on
 *  its own and can finish after the GitHub Pages deploy. True once live, false after `tries`. */
export async function waitForLive(site, v, { fetch: f = globalThis.fetch, sleep = wait, tries = 12, everyMs = 15_000 } = {}) {
  for (let i = 0; i < tries; i++) {
    const live = await f(`${site}/data/version.json?t=${Date.now()}`, { cache: 'no-store', signal: globalThis.AbortSignal.timeout(15_000) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => j?.v, () => null).catch(() => null);
    if (live === v) return true;
    if (i < tries - 1) await sleep(everyMs);
  }
  return false;
}
