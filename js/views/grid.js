// The map grid on the main page.
import { esc, fmt, fmtGap } from '../format.js';
import { filterMaps } from '../model.js';
import { $, store, state, edColor } from '../store.js';
import { tags } from '../html.js';

/** Small 640×180 WebP made by the data job when available; the 1024×1024 original otherwise. */
const thumbUrl = (m) => (m.ts ? `thumbs/${m.id}.webp` : m.thumb);

function card(m) {
  const badge = m.gap < 0 ? '<span class="badge beat">TAS &lt; WR</span>' : m.best ? '<span class="badge tas">TAS</span>' : '<span class="badge">No TAS</span>';
  const delta = m.gap == null ? (m.best ? 'no WR data' : 'Waiting for a TAS') : fmtGap(m.gap) + ' vs WR';
  // The accessible name starts with the visible text ("KR1 #13") so voice-control users can say what they see.
  const label = `KR${m.ed} #${m.id}, by ${m.author || 'unknown'}, WR ${fmt(m.wr?.t)}, ${m.best ? `TAS ${fmt(m.best.t)}` : 'No TAS'}${m.gap != null ? `, ${fmtGap(m.gap)} vs WR` : ''}`;
  // <button> may only hold phrasing content, so the card is built from <span>s (styled as blocks in style.css).
  const tagHtml = tags(m).replace(/^<div/, '<span').replace(/<\/div>$/, '</span>');
  return `<button class="card" aria-label="${esc(label)}" data-action="map" data-id="${m.id}" style="--c:${edColor(m.ed)}">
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

const FIRST = 60; // cards rendered synchronously
const CHUNK = 90; // cards per idle-time chunk after that
const idle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 200 }) : (f) => setTimeout(f, 16);
const cancelIdle = window.cancelIdleCallback || clearTimeout;

let drawn = null; // the HTML currently in (or being appended to) #grid
let pending = null; // id of the scheduled chunk
export function renderGrid() {
  const list = filterMaps(store.maps, state);
  $('#empty').hidden = list.length > 0;
  const cards = list.map(cardHtml);
  const html = cards.join('');
  if (html === drawn) return; // same cards in the same order: keep the DOM (and loaded thumbnails)
  drawn = html;
  if (pending != null) { cancelIdle(pending); pending = null; }
  const grid = $('#grid');
  grid.innerHTML = cards.slice(0, FIRST).join('');
  lazyThumbs(grid);
  let i = FIRST;
  const next = () => {
    pending = null;
    const tmp = document.createElement('template');
    tmp.innerHTML = cards.slice(i, (i += CHUNK)).join('');
    const added = [...tmp.content.children];
    grid.append(tmp.content);
    added.forEach((c) => lazyThumbs(c));
    if (i < cards.length) pending = idle(next);
  };
  if (i < cards.length) pending = idle(next);
}

// Thumbnails load only when a card scrolls near the screen (525 images otherwise).
const observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { show(e.target); observer.unobserve(e.target); }
}, { rootMargin: '600px 0px' }) : null;
const show = (el) => { el.style.backgroundImage = `url('${el.dataset.bg}')`; };
function lazyThumbs(root) {
  root.querySelectorAll('.thumb[data-bg]').forEach((el) => (observer ? observer.observe(el) : show(el)));
}
