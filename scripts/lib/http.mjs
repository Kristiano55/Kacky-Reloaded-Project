// Request helpers for Trackmania.io and TMTAS Exchange. fetch/sleep are injectable for tests.
export const UA = 'KackyReloadedProject/1.0 (github.com/Kristiano55/Kacky-Reloaded-Project; TAS tracker)';
export const TMIO = 'https://trackmania.io/api';
export const TMTAS = 'https://tmtas.exchange/api';
export const TMIO_TIMEOUT_MS = 30_000;
export const TMTAS_TIMEOUT_MS = 20_000;
const { AbortSignal } = globalThis;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Trackmania.io: only a 2xx JSON object without `error` counts. 429 waits as long as the API asks, at most a minute
// (a longer wait would outlast the job, which then loses its progress);
// anything else (error page, bad JSON, network error, timeout) waits 5 s. Throws after `tries`.
export async function tmioGet(path, { fetch = globalThis.fetch, sleep = wait, tries = 8, timeoutMs = TMIO_TIMEOUT_MS, ua = UA } = {}) {
  for (let i = 0; i < tries; i++) {
    let ms = 5000;
    try {
      const res = await fetch(TMIO + path, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429) ms = Math.min(Number(res.headers.get('retry-after')) || 10, 60) * 1000 + 500;
      else if (res.ok) {
        const j = await res.json().catch(() => null);
        if (j && typeof j === 'object' && !Array.isArray(j) && !j.error) return j;
      }
    } catch { /* network error or timeout: retry */ }
    if (i < tries - 1) await sleep(ms);
  }
  throw new Error('tm.io failed ' + path);
}

// TMTAS: parsed JSON, or null on any failure (non-2xx, bad JSON, network error, timeout)
export function tmtasGet(path, { fetch = globalThis.fetch, timeoutMs = TMTAS_TIMEOUT_MS, ua = UA } = {}) {
  return Promise.resolve()
    .then(() => fetch(TMTAS + path, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(timeoutMs) }))
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

// A Trackmania.io leaderboard response we can trust (an empty `tops` means no record yet)
export const isWrResponse = (j) => Array.isArray(j?.tops);
