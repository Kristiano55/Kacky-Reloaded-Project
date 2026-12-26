// "TAS timeline" panel (All editions only): one tile per map, lit in the order the maps got their first TAS. Plays once, on load.
import { esc, fmt } from '../format.js';
import { EDITIONS, firstTases } from '../model.js';
import { $, store, edColor, REDUCED_MOTION } from '../store.js';
import { pageInUrl } from '../router.js';

const PLAY_MS = 4800; // under 5 s: anything longer that starts by itself needs a pause button (WCAG 2.2.2)
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

let drawn = null; // what #timeline was built from: unchanged data keeps a running replay
let frame = 0, started = false;

// The tiles are a mouse shortcut hidden from screen readers and the Tab key: the map cards below open the same pages.
const tile = (m) => `<a href="?map=${m.id}" tabindex="-1" data-action="map" data-id="${m.id}" title="#${m.id} · ${m.best ? esc(`${fmt(m.best.t)} by ${m.best.by}`) : 'No TAS yet'}"></a>`;

export function renderTimeline() {
  const { maps, dates } = store, list = firstTases(maps, dates), dated = list.filter((x) => x.at < Infinity);
  const box = $('#timeline');
  const html = dated.length ? `<div class="tl-head"><h2>TAS timeline</h2><span class="tl-count"><span class="tl-date"></span> <b></b> / ${maps.length} maps</span></div>
  <div class="tl-wall" aria-hidden="true">${EDITIONS.map((e) =>
    `<div class="tl-row" style="--c:${edColor(e)}"><b>KR${e}</b><div class="tl-tiles">${maps.filter((m) => m.ed === e).map(tile).join('')}</div><span class="tl-n" data-ed="${e}"></span></div>`).join('')}</div>` : '';
  const key = html + list.map((x) => x.r.id + ':' + x.at).join();
  if (key === drawn) return;
  drawn = key;
  cancelAnimationFrame(frame);
  box.innerHTML = html;
  if (!html) return;

  const tiles = list.map((x) => box.querySelector(`[data-id="${x.m.id}"]`));
  const show = (n) => { // the first n TASes lit
    tiles.forEach((el, i) => el.classList.toggle('on', i < n));
    box.querySelectorAll('.tl-n').forEach((el) => { el.textContent = list.slice(0, n).filter((x) => x.m.ed === +el.dataset.ed).length; });
    box.querySelector('.tl-count b').textContent = n;
    box.querySelector('.tl-date').textContent = day(dated[Math.min(Math.max(n, 1), dated.length) - 1].at);
  };
  // not behind an open map page, nor for visitors who asked for less motion
  const { map, player } = pageInUrl();
  const play = !started && !REDUCED_MOTION && map == null && player == null;
  started = true;
  show(play ? 0 : list.length);
  if (!play) return;
  box.querySelector('.tl-wall').classList.add('play');
  let t0 = null;
  const step = (now) => {
    t0 ??= now;
    const p = Math.min(1, (now - t0) / PLAY_MS);
    show(Math.floor(p * list.length));
    if (p < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
