// The map grid on the main page.
import { esc, fmt, fmtGap } from '../format.js';
import { filterMaps } from '../model.js';
import { $, store, state, edColor } from '../store.js';
import { tags, icon, keepFocus } from '../html.js';
import { zipLabel, zipBusy } from '../download.js';

/** Small 640×180 WebP made by the data job when available; the 1024×1024 original otherwise. */
export const thumbUrl = (m) => (m.ts ? `thumbs/${m.id}.webp` : m.thumb);

function card(m) {
  const badge = m.gap < 0 ? '<span class="badge beat">TAS &lt; WR</span>' : m.best ? '<span class="badge tas">TAS</span>' : '<span class="badge">No TAS</span>';
  const delta = m.gap == null ? (m.best ? 'no WR data' : 'Waiting for a TAS') : fmtGap(m.gap) + ' vs WR';
  // no aria-label: the card's own text is its name, so what screen readers say matches what is shown.
  // <span>s only: a <button> may not hold <div>s (style.css gives them their block layout back).
  const tagHtml = tags(m).replace(/^<div/, '<span').replace(/<\/div>$/, '</span>');
  return `<button class="card" data-action="map" data-id="${m.id}" style="--c:${edColor(m.ed)}">
    <span class="thumb" ${thumbUrl(m) ? `data-bg="${esc(thumbUrl(m))}"` : ''}><span class="num"><small>KR${m.ed}</small> #${m.id}</span>${badge}</span>
    <span class="cb"><span class="au">by ${esc(m.author || 'unknown')}</span>
      <span class="rows">
        <span class="r"><span class="k">WR</span><span class="v">${fmt(m.wr?.t)}</span><span class="w">${esc(m.wr?.by || '')}</span></span>
        <span class="r"><span class="k">TAS</span><span class="v" style="color:var(--acc2)">${fmt(m.best?.t)}</span><span class="w">${esc(m.best?.by || '')}</span></span>
      </span>
      ${tagHtml}<span class="delta ${m.gap == null ? 'muted' : m.gap < 0 ? 'neg' : 'pos'}">${delta}</span>
    </span></button>`;
}

// Card HTML is cached per map. The map page updates m.runs / m.best / m.gap in place after a live
// TMTAS check, so the cache entry also keeps a signature of the fields the card shows.
const cache = new WeakMap();
const sig = (m) => [m.gap, m.best?.id, m.best?.t, m.best?.by, m.wr?.t, m.wr?.by, m.cut, m.rating, m.author, m.ts, m.thumb].join('\u0001');
function cardHtml(m) {
  const s = sig(m);
  let c = cache.get(m);
  if (!c || c.s !== s) cache.set(m, (c = { s, html: card(m) }));
  return c.html;
}

const FIRST = 60; // cards drawn right away
const CHUNK = 90; // cards per idle moment after that
const idle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 200 }) : (f) => setTimeout(f, 16);
const cancelIdle = window.cancelIdleCallback || clearTimeout;

let drawn = null; // the HTML currently in (or on its way into) #grid
let pending = null; // the scheduled chunk
// After a reload, or Back from another site, the browser returns to the old scroll position:
// draw every card at once that first time, so the page is tall enough to land there.
let drawAll = ['reload', 'back_forward'].includes(performance.getEntriesByType?.('navigation')[0]?.type);

let head = null; // the HTML last put in #gridHead
/** Count line above the grid: how many maps match, clear filters, random map. */
export function renderHead(list = filterMaps(store.maps, { ...state, dates: store.dates })) {
  const pool = state.ed ? store.maps.filter((m) => m.ed === state.ed) : store.maps;
  const narrowed = state.q || state.filter !== 'all';
  const html = `<span class="muted" role="status">${list.length === pool.length ? `${pool.length} maps` : `${list.length} of ${pool.length} maps`}</span>
    ${narrowed ? '<button class="btn" data-action="clear">Clear filters</button>' : ''}
    ${state.ed ? `<button class="btn gh-zip" data-action="zip" ${zipBusy() ? 'disabled aria-busy="true"' : ''} title="All KR${state.ed} map files in one .zip">${zipLabel(state.ed, pool.length)}</button>` : ''}
    ${list.length ? `<button class="btn gh-rand" data-action="random" title="Open a random map from this list. Tip: filter on “No TAS yet” to find one to TAS.">${icon('shuffle')} Random map</button>` : ''}`;
  if (html !== head) keepFocus($('#gridHead'), () => { $('#gridHead').innerHTML = head = html; });
}

export function renderGrid() {
  const list = filterMaps(store.maps, { ...state, dates: store.dates });
  $('#empty').hidden = list.length > 0;
  if (store.maps.length) renderHead(list);
  const cards = list.map(cardHtml), html = cards.join('');
  if (html === drawn) return; // same cards in the same order: keep the DOM (and loaded thumbnails)
  drawn = html;
  if (pending != null) { cancelIdle(pending); pending = null; }
  const grid = $('#grid');
  let i = drawAll ? cards.length : FIRST;
  drawAll = false;
  grid.innerHTML = cards.slice(0, i).join('');
  lazyThumbs(grid);
  const more = () => {
    const t = document.createElement('template');
    t.innerHTML = cards.slice(i, (i += CHUNK)).join('');
    lazyThumbs(t.content);
    grid.append(t.content);
    pending = i < cards.length ? idle(more) : null;
  };
  if (i < cards.length) pending = idle(more);
}

// Thumbnails load only when a card scrolls near the screen (525 images otherwise).
const observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { show(e.target); observer.unobserve(e.target); }
}, { rootMargin: '600px 0px' }) : null;
const show = (el) => { el.style.backgroundImage = `url('${el.dataset.bg}')`; };
function lazyThumbs(root) {
  root.querySelectorAll('.thumb[data-bg]').forEach((el) => (observer ? observer.observe(el) : show(el)));
}
