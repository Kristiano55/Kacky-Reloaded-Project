// Keeps an open tab current: polls data/version.json (written by scripts/build_pages.mjs after site.json)
// and, when its content hash "s" changes, loads the new data/site.json and hands it to apply().
// New data never lands under the user: while the map/player dialog is open or focus is in the grid,
// it waits and is applied when the dialog closes, focus leaves the grid, or at the next check.
import { $, REDUCED_MOTION } from './store.js';

export const POLL_MS = 5 * 60 * 1000;
export const MIN_GAP_MS = 60 * 1000;

/** 'first' (remember it), 'same' or 'changed', comparing a version.json "s" with the one known so far. */
export function versionChange(known, s) {
  if (!s) return 'same';
  if (known == null) return 'first'; // the loaded data didn't say which version it is
  return known === s ? 'same' : 'changed';
}

/** Is the user in the middle of something the new data would disturb? */
export const busy = (modalOpen, focusInGrid) => !!(modalOpen || focusInGrid);

let known = null, pending = null, lastCheck = 0, applyFn = null, timer = null;

const getJson = (url) => fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const isBusy = () => busy($('#modal')?.open, $('#grid')?.contains(document.activeElement));

function note(text) {
  let el = $('#liveNote');
  if (!el) {
    el = document.createElement('p');
    el.id = 'liveNote'; el.className = 'live-note';
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  el.classList.toggle('still', REDUCED_MOTION);
  el.textContent = text; el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.hidden = true; el.textContent = ''; }, 6000);
}

function flush() {
  if (!pending || isBusy()) return;
  const site = pending; pending = null;
  applyFn(site);
  note('Updated with new runs');
}

/** One check; exported for tests. Resolves when done. */
export async function check() {
  lastCheck = Date.now();
  const ver = await getJson(`data/version.json?t=${Date.now()}`);
  const s = ver?.s;
  const c = versionChange(known, s);
  if (c === 'first') known = s;
  if (c === 'changed') {
    const site = await getJson(`data/site.json?v=${encodeURIComponent(s)}`);
    // site.json names its own version: on a slow connection the service worker (or a cache on the way) can still
    // answer with the copy we already have. Then nothing is new yet, and the next check asks again.
    const got = site?.s ?? s;
    if (site?.maps && got !== known) { known = got; pending = site; }
  }
  flush();
}

/** `loaded`: the version of the data the page started with (site.json `s`), if known. */
export function startLive(apply, loaded = null) {
  applyFn = apply; known = loaded;
  check();
  timer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > MIN_GAP_MS) check();
  });
  $('#modal')?.addEventListener('close', () => setTimeout(flush, 0));
  $('#grid')?.addEventListener('focusout', () => setTimeout(flush, 0));
  window.__kackyLive = { check, flush }; // test hook (smoke tests drive checks without waiting 5 min)
  return () => clearInterval(timer);
}
