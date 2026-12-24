// URL ⇄ state.
//   ?ed=4&view=stats&f=tas&sort=gap&q=razzer   the view (replaceState: no history entries)
//   ?ed=3&map=13 / ?player=Name                 an open page (pushState: Back closes it). In the query, not the
//                                               hash, so a pasted link's preview card shows that map (functions/index.js).
// Older links (#map-13, #player-Name, #kr4, #stats, #videos) are still understood.
import { state, $ } from './store.js';
import { safeDecode } from './format.js';

const HOME_TITLE = document.title; // each open page sets its own, so tabs, history and bookmarks can be told apart
const pages = { map: null, player: null };
/** main.js registers the functions that draw a map page / profile. */
export function registerPages({ map, player }) { pages.map = map; pages.player = player; }

const VIEWS = ['maps', 'stats', 'videos'];

/** The page open in the URL: { map: '13' } / { player: 'Name' } / {}. */
export function pageInUrl() {
  const p = new URLSearchParams(location.search);
  if (p.has('map')) return { map: p.get('map') };
  if (p.has('player')) return { player: p.get('player') };
  const mm = location.hash.match(/^#map-(\d+)$/), pm = location.hash.match(/^#player-(.+)$/);
  return mm ? { map: mm[1] } : pm ? { player: safeDecode(pm[1]) } : {};
}

/** Path + query for the current view, plus an open page if given. */
export function viewQuery(page = {}) {
  const p = new URLSearchParams();
  if (state.ed) p.set('ed', state.ed);
  if (state.view !== 'maps') p.set('view', state.view);
  if (state.filter !== 'all') p.set('f', state.filter);
  if (state.sort !== 'id') p.set('sort', state.sort);
  if (state.q) p.set('q', state.q);
  if (page.map != null) p.set('map', page.map);
  else if (page.player != null) p.set('player', page.player);
  const q = p.toString();
  return location.pathname + (q ? '?' + q : '');
}

export function writeUrl() { history.replaceState(history.state, '', viewQuery(pageInUrl())); }

/** Read the view from the URL into `state` (call once on load, before rendering). */
export function readUrl({ filters, sorts }) {
  const p = new URLSearchParams(location.search);
  if (p.has('ed')) state.ed = Math.min(7, Math.max(0, Math.trunc(+p.get('ed')) || 0));
  if (VIEWS.includes(p.get('view'))) state.view = p.get('view');
  if (filters.includes(p.get('f'))) state.filter = p.get('f');
  if (sorts.includes(p.get('sort'))) state.sort = p.get('sort');
  if (p.has('q')) state.q = p.get('q').toLowerCase();
  const old = location.hash.match(/^#kr(\d|all)$/);
  if (old) state.ed = old[1] === 'all' ? 0 : +old[1];
  if (location.hash === '#stats' || location.hash === '#videos') state.view = location.hash.slice(1);
  // older hash links become the query form (keeps any open page)
  if (location.hash) history.replaceState(null, '', viewQuery(pageInUrl()));
}

// ---- map / player pages as history steps ----
// depth: how many pages deep (for the Back button); pushed: history entries this site added
// (closing undoes only those, so a visitor arriving from a shared link is never sent off the site).
// Both are kept in each history entry, so they stay right after Back, Forward and a reload.
let depth = 0, pushed = 0, ignorePop = false, closingByNav = false;
export const canGoBack = () => depth > 1 && pushed > 0;

/** Show the page named in the hash (or close the dialog if there is none). */
export function routePage(initial = false) {
  const { map, player } = pageInUrl();
  if (initial) ({ depth = 1, pushed = 0 } = history.state || {}); // before drawing: the page's Back button depends on it
  // a link to a map that doesn't exist (?map=999) closes the page instead of leaving the last one up
  const shown = map != null ? /^\d+$/.test(map) && pages.map(+map) !== false : player != null ? (pages.player(player), true) : false;
  if (!shown && $('#modal').open) { closingByNav = true; $('#modal').close(); }
  if (initial && shown) history.replaceState({ depth, pushed }, '', location.href);
  else if (initial) { depth = 0; pushed = 0; }
}

function push(url) {
  if (location.pathname + location.search + location.hash !== url) { pushed++; depth++; history.pushState({ depth, pushed }, '', url); }
}
export function openMap(id) { push(viewQuery({ map: id })); pages.map(id); }
/** Step to another map from an open map page: replaces the URL, so Back still closes the page. */
export function swapMap(id) { history.replaceState(history.state, '', viewQuery({ map: id })); pages.map(id); }
export function openPlayer(name) { push(viewQuery({ player: name })); pages.player(name); }

window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; history.replaceState(null, '', viewQuery()); return; }
  ({ depth = 0, pushed = 0 } = history.state || {});
  routePage();
});

/** Hook for the dialog's `close` event (✕, Esc, backdrop, or navigation). */
export function onPageClosed() {
  document.title = HOME_TITLE;
  if (closingByNav) { closingByNav = false; depth = 0; pushed = 0; return; }
  const n = pushed; depth = 0; pushed = 0;
  if (n > 0) { ignorePop = true; history.go(-n); } // URL is tidied in the popstate handler
  else history.replaceState(null, '', viewQuery());
}
