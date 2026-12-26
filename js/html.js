// Small HTML building blocks shared by the views.
// Interactivity uses data attributes handled in main.js (data-action / data-player) — never inline JS,
// because names and links come from outside sources.
import { esc } from './format.js';
import { embed, siteLabel, autoplaySrc, hostLabel } from './embed.js';
import { edColor, mapById } from './store.js';

// Line icons (Lucide paths, ISC licence). One size and stroke everywhere; colour follows the text.
const ICONS = {
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  play: '<path d="M6 3v18l14-9z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  shuffle: '<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.97a4 4 0 0 0 3.3-1.7l5.45-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.97a4 4 0 0 1 3.3 1.7l.4.6"/><path d="M22 18h-6.04a4 4 0 0 1-3.3-1.8l-.36-.5"/>',
  ext: '<path d="M7 17 17 7M7 7h10v10"/>',
};
/** Inline line icon, hidden from screen readers. */
export const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/** Progress bar screen readers can read; `fraction` is 0..1. `pct` shows the % next to the bar. */
export const meter = (fraction, label, { pct = false, text } = {}) => {
  const p = Math.round(fraction * 1000) / 10;
  return `<div class="meter-row"><div class="meter" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"${text ? ` aria-valuetext="${esc(text)}"` : ''}><i style="width:${p}%"></i></div>${pct ? `<span class="meter-pct">${p}%</span>` : ''}</div>`;
};

const onePlayerLink = (n) => `<a class="plink" href="?player=${encodeURIComponent(n)}" data-player="${esc(n)}">${esc(n)}</a>`;

/** Link to a player profile; a collab ("A, B") links each runner. */
export const playerLink = (n) => (n ? String(n).split(',').map((x) => x.trim()).filter(Boolean).map(onePlayerLink).join(', ') : '');

/** Coloured "KR4 #231" label that opens the map. */
export const mapLabel = (m) => `<a href="?map=${m.id}" data-action="map" data-id="${m.id}" style="color:${edColor(m.ed)}"><b>KR${m.ed}</b> #${m.id}</a>`;

/** Button that copies text to the clipboard. */
export const copyButton = (text, label, { cls = 'btn', title = '', style = '' } = {}) =>
  `<button class="${cls}" data-action="copy" data-text="${esc(text)}"${title ? ` title="${esc(title)}"` : ''}${style ? ` style="${style}"` : ''}>${label}</button>`;

/** Cut + rating badges for a map. */
export function tags(m, style = '') {
  const t = [];
  if (m.cut && m.cut !== 'No cut') t.push(`<span class="tag cut-${m.cut.split(' ')[0].toLowerCase()}">${esc(m.cut)}</span>`);
  if (m.rating) t.push(`<span class="tag r-${m.rating.toLowerCase()}">${esc(m.rating)}</span>`);
  return t.length ? `<div class="tags" ${style ? `style="${style}"` : ''}>${t.join('')}</div>` : '';
}

/** 16:9 box with a click-to-play cover for a video link (main.js `play` swaps in the real player, so no video
 *  site loads until then), or a slim "Watch on …" link when the site can't be embedded. */
export function videoPlayer(url, title) {
  const e = embed(url, location.hostname || 'localhost');
  if (!e) return `<div class="vmedia novid"><a class="vlink" href="${esc(url)}" target="_blank" rel="noopener">${icon('play')}<span>Watch on ${esc(hostLabel(url) || 'source')}</span>${icon('ext')}</a></div>`;
  if (e.kind === 'video') return `<div class="vmedia"><video src="${esc(e.src)}" controls preload="metadata" title="${esc(title)}"></video></div>`;
  const site = siteLabel(e.src);
  const face = e.thumb ? `<img class="vf-thumb" src="${esc(e.thumb)}" alt="" loading="lazy" decoding="async">` : `<span class="vf-site">${esc(site)}</span>`;
  return `<div class="vmedia"><button type="button" class="vfacade" data-action="play" data-src="${esc(autoplaySrc(e.src))}" data-title="${esc(title)}" aria-label="${esc(`Play ${e.thumb ? 'video' : site}: ${title}`)}">${face}<span class="vf-btn">${icon('play')}</span></button></div>`;
}

/** The `play` action: replace a cover with the real player. */
export function playVideo(cover) {
  const f = Object.assign(document.createElement('iframe'), {
    src: cover.dataset.src, title: cover.dataset.title || 'Video',
    allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowFullscreen: true,
  });
  cover.replaceWith(f);
  f.focus();
}

/** A grid of video cards: current runs first, videos of older (beaten) runs folded away behind a toggle. */
export function videoGrid(list, cls = 'vgrid') {
  const now = list.filter((v) => !v.outdated), old = list.filter((v) => v.outdated);
  const grid = (l) => `<div class="${cls}">${l.map(videoCard).join('')}</div>`;
  return (now.length ? grid(now) : '')
    + (old.length ? `<details class="older"><summary>${old.length} older run${old.length > 1 ? 's' : ''}</summary>${grid(old)}</details>` : '');
}

/** Video card used on map pages, profiles and the Videos view. */
export function videoCard(v) {
  const m = v.map ? mapById(v.map) : null;
  const name = v.title || (m ? `KR${m.ed} #${m.id}` : 'Video');
  const older = v.outdated ? ` <span class="tag r-meh" title="A faster TAS has been uploaded since this video">Older run${v.forTas ? ' · ' + v.forTas.toFixed(3) : ''}</span>` : '';
  return `<div class="vcard">${videoPlayer(v.url, name)}<div class="vmeta">
    <div><b>${esc(name)}</b>${older}</div>
    <div class="muted">${m ? mapLabel(m) : 'Compilation'}${v.runner ? ' · ' + playerLink(v.runner) : ''} · <a href="${esc(v.url)}" target="_blank" rel="noopener">source ${icon('ext')}</a></div></div></div>`;
}

/** Close and (when there's history to go back to) Back buttons for the map/profile pages. */
export const pageButtons = (showBack) =>
  `<button class="x" data-action="close" aria-label="Close">${icon('x')}</button>${showBack ? `<button class="back" data-action="back">${icon('back')} Back</button>` : ''}`;

// what identifies a control across a redraw; a prev/next step button stays "the next button" whatever map it points to
const KEYS = ['action', 'player', 'dir', 'sort', 'ed', 'cut', 'id'];
function controlSelector(el) {
  if (el.dataset?.action === 'map') return ''; // it opened another page: start at that page's fallback instead
  const parts = KEYS.filter((k) => el.dataset?.[k] != null && !(k === 'id' && el.dataset.dir)).map((k) => `[data-${k}="${window.CSS.escape(el.dataset[k])}"]`);
  return parts.join('');
}

/** Run `draw` (which rewrites `box`) without dropping keyboard focus: the same control is focused again
 *  afterwards, else the first match of `fallback`. Does nothing when focus wasn't inside `box`. */
export function keepFocus(box, draw, fallback = '') {
  const el = document.activeElement;
  if (!el || el === box || !box.contains(el)) { draw(); return; }
  const sel = controlSelector(el), nth = sel ? [...box.querySelectorAll(sel)].indexOf(el) : -1;
  draw();
  if (el.isConnected) return;
  const same = sel ? box.querySelectorAll(sel) : [];
  const to = same[nth] || same[0] || (fallback && box.querySelector(fallback));
  to?.focus({ preventScroll: true });
}
