// "TAS timeline" panel (All editions only): one tile per map, lit from the moment the map got its first TAS.
// It plays once on load; after that the visitor can play, pause or drag the date.
import { esc, fmt, fmtGap } from '../format.js';
import { EDITIONS, firstTases } from '../model.js';
import { $, store, edColor, REDUCED_MOTION } from '../store.js';
import { icon, keepFocus } from '../html.js';
import { pageInUrl } from '../router.js';
import { thumbUrl } from './grid.js';

const DAY = 86400;
const BEAT_MS = 55; // every TAS gets the same time on screen, so quiet weeks pass quickly
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

let drawn = null; // what #timeline was built from: unchanged data keeps the chosen date and a running replay
let show = null; // show(n, d): the first n TASes lit, the scrubber on day d
let dayOf = null; // dayOf(n): the day the n-th TAS came in
let total = 0, at = 0; // TASes in the timeline, and how many are lit now
let frame = 0, started = false;

// The tiles are a mouse shortcut hidden from screen readers and the Tab key: the map cards below open the same pages.
const tile = (m) => `<a href="?map=${m.id}" tabindex="-1" data-action="map" data-id="${m.id}" title="#${m.id} · ${m.best ? esc(`${fmt(m.best.t)} by ${m.best.by}`) : 'No TAS yet'}"></a>`;

/** The map that got its TAS last; its picture only when standing still (a replay would load a hundred). */
function newestHtml({ m, r }, still) {
  const gap = m.wr ? r.t - m.wr.t : null;
  return `<button class="tl-new" data-action="map" data-id="${m.id}" style="--c:${edColor(m.ed)}${still && thumbUrl(m) ? `;background-image:url('${esc(thumbUrl(m))}')` : ''}">
    <span class="tl-id"><small>KR${m.ed}</small> #${m.id}</span>
    <span class="tl-by">${esc(r.by)}</span>
    <span class="tl-t">${fmt(r.t)}${gap == null ? '' : ` <span class="${gap < 0 ? 'neg' : 'pos'}">${fmtGap(gap)}</span>`}</span></button>`;
}

function setPlaying(on) {
  if (!on) { cancelAnimationFrame(frame); frame = 0; }
  const b = $('.tl-play');
  b.innerHTML = icon(on ? 'pause' : 'play');
  b.setAttribute('aria-label', on ? 'Pause' : 'Play timeline');
}

export function renderTimeline() {
  const { maps, dates } = store, list = firstTases(maps, dates), dated = list.filter((x) => x.at < Infinity);
  const box = $('#timeline');
  if (!dated.length) { box.innerHTML = ''; drawn = null; return; }
  const start = dated[0].at - DAY, days = Math.ceil((dated.at(-1).at - start) / DAY);
  dayOf = (n) => (n ? Math.min(days, Math.ceil((list[n - 1].at - start) / DAY)) : 0);
  const perDay = Array(days).fill(0);
  list.forEach((_, i) => { perDay[dayOf(i + 1) - 1]++; });
  const most = Math.max(...perDay);

  const months = [];
  for (let d = new Date(start * 1000), y = d.getFullYear(), i = d.getMonth() + 1; ; i++) {
    const first = new Date(y, i, 1), p = (first / 1000 - start) / DAY / days;
    if (p > 0.96) break; // no room for a label at the very end
    months.push(`<span style="left:${(p * 100).toFixed(2)}%">${first.toLocaleDateString('en-GB', { month: 'short' })}</span>`);
  }
  const html = `<div class="tl-head"><h2>TAS timeline</h2><span class="tl-count"><b></b> / ${maps.length} maps</span></div>
  <div class="tl-main"><div class="tl-now"></div>
    <div class="tl-wall" aria-hidden="true">${EDITIONS.map((e) =>
    `<div class="tl-row" style="--c:${edColor(e)}"><b>KR${e}</b><div class="tl-tiles">${maps.filter((m) => m.ed === e).map(tile).join('')}</div><span class="tl-n" data-ed="${e}"></span></div>`).join('')}</div></div>
  <div class="tl-bar"><button class="tl-play" data-action="replay"></button>
    <div class="tl-scrub"><div class="tl-days" aria-hidden="true">${perDay.map((n) => `<i style="height:${n ? Math.round(20 + 80 * (n / most)) : 6}%"></i>`).join('')}</div>
      <input type="range" min="0" max="${days}" aria-label="Date"><div class="tl-months" aria-hidden="true">${months.join('')}</div></div>
    <span class="tl-date"></span></div>`;
  const key = html + list.map((x) => x.r.id + ':' + x.at).join();
  if (key === drawn) return;
  drawn = key;
  cancelAnimationFrame(frame); frame = 0;
  keepFocus(box, () => { box.innerHTML = html; });

  const range = box.querySelector('input'), date = box.querySelector('.tl-date'), count = box.querySelector('.tl-count b');
  const tiles = list.map((x) => box.querySelector(`.tl-tiles [data-id="${x.m.id}"]`)), bars = [...box.querySelectorAll('.tl-days i')];
  total = list.length;
  show = (n, d) => {
    at = n;
    tiles.forEach((el, i) => el.classList.toggle('on', i < n));
    bars.forEach((el, i) => el.classList.toggle('on', i < d));
    box.querySelectorAll('.tl-n').forEach((el) => { el.textContent = list.slice(0, n).filter((x) => x.m.ed === +el.dataset.ed).length; });
    box.querySelector('.tl-now').innerHTML = n ? newestHtml(list[n - 1], !frame) : '';
    range.value = d;
    count.textContent = n;
    date.textContent = day(Math.min(start + d * DAY, dated.at(-1).at));
    range.setAttribute('aria-valuetext', `${date.textContent}, ${n} of ${maps.length} maps`);
  };
  range.addEventListener('input', () => {
    const d = +range.value;
    setPlaying(false);
    show(list.filter((_, i) => dayOf(i + 1) <= d).length, d);
  });
  setPlaying(false);
  show(total, days);
  // once, on load; not behind an open map page, nor for visitors who asked for less motion
  const { map, player } = pageInUrl();
  if (!started && !REDUCED_MOTION && map == null && player == null) toggleTimeline();
  started = true;
}

/** Play / pause button. Playing from the end starts over. */
export function toggleTimeline() {
  if (frame) { setPlaying(false); show(at, +$('#timeline input').value); return; }
  const from = at < total ? at : 0;
  let t0 = null;
  const step = (now) => {
    t0 ??= now;
    const x = Math.min(total, from + (now - t0) / BEAT_MS), n = Math.floor(x);
    if (n === total) { setPlaying(false); show(total, dayOf(total)); return; }
    frame = requestAnimationFrame(step);
    show(n, Math.floor(dayOf(n) + (dayOf(n + 1) - dayOf(n)) * (x - n))); // the scrubber glides to the next TAS
  };
  frame = requestAnimationFrame(step);
  setPlaying(true);
  show(from, dayOf(from));
  $('.tl-wall').classList.add('play'); // from here on, tiles that light up animate
}
