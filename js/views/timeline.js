// "TAS timeline" panel: one tile per map, lit from the day the map got its first TAS. Drag the date or press Replay.
import { esc, fmt } from '../format.js';
import { EDITIONS, firstTases } from '../model.js';
import { $, store, state, edColor } from '../store.js';
import { icon, keepFocus } from '../html.js';

const DAY = 86400;
const REPLAY_MS = 6000;
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

let drawn = null; // the HTML in #timeline: unchanged data keeps the chosen date and a running replay
let show = null; // show(d): the wall as it stood d days after the start
let frame = 0;

// The tiles are a mouse shortcut hidden from screen readers and the Tab key: the map cards below open the same pages.
const tile = (m) => `<a href="?map=${m.id}" tabindex="-1" data-action="map" data-id="${m.id}" title="#${m.id} · ${m.best ? esc(`${fmt(m.best.t)} by ${m.best.by}`) : 'No TAS yet'}"></a>`;

export function renderTimeline() {
  const maps = state.ed ? store.maps.filter((m) => m.ed === state.ed) : store.maps;
  const list = firstTases(maps, store.dates);
  const dated = list.filter((x) => x.at < Infinity);
  const html = dated.length ? `<div class="lt-head"><h2>TAS timeline</h2><span class="muted">When each map got its first TAS</span></div>
  <div class="panel">
    <div class="tl-bar"><button class="btn" data-action="replay">${icon('play')} Replay</button><input type="range" min="0" aria-label="Date"><span class="tl-date"></span></div>
    <div class="tl-wall" aria-hidden="true">${EDITIONS.filter((e) => !state.ed || e === state.ed).map((e) =>
    `<div class="tl-row" style="--c:${edColor(e)}"><b>KR${e}</b><div class="tl-tiles">${maps.filter((m) => m.ed === e).map(tile).join('')}</div><span class="tl-n" data-ed="${e}"></span></div>`).join('')}</div>
    <p class="note"></p>
  </div>` : '';
  const key = html + list.map((x) => x.r.id + ':' + x.at).join();
  if (key === drawn) return;
  drawn = key;
  cancelAnimationFrame(frame);
  const box = $('#timeline');
  keepFocus(box, () => { box.innerHTML = html; });
  if (!html) return;

  const start = dated[0].at - DAY, last = dated.at(-1).at, days = Math.ceil((last - start) / DAY);
  const range = box.querySelector('input'), date = box.querySelector('.tl-date'), note = box.querySelector('.note');
  const tiles = list.map((x) => box.querySelector(`[data-id="${x.m.id}"]`));
  range.max = days;
  show = (d) => {
    const t = d >= days ? Infinity : start + d * DAY;
    const on = list.filter((x) => x.at <= t), newest = on.at(-1);
    tiles.forEach((el, i) => el.classList.toggle('on', i < on.length));
    box.querySelectorAll('.tl-n').forEach((el) => { el.textContent = on.filter((x) => x.m.ed === +el.dataset.ed).length; });
    range.value = d;
    date.textContent = day(Math.min(t, last));
    note.textContent = `${on.length} of ${maps.length} maps${newest ? ` · newest: KR${newest.m.ed} #${newest.m.id} by ${newest.r.by}` : ''}`;
    range.setAttribute('aria-valuetext', `${date.textContent}, ${on.length} of ${maps.length} maps`);
  };
  range.addEventListener('input', () => { cancelAnimationFrame(frame); show(+range.value); });
  show(days);
}

export function replayTimeline() {
  cancelAnimationFrame(frame);
  const days = +$('#timeline input').max, t0 = performance.now();
  show(0);
  $('.tl-wall').classList.add('play'); // after show(0), so only tiles that light up from here animate
  const step = (now) => {
    const p = Math.min(1, Math.max(0, now - t0) / REPLAY_MS);
    show(Math.round(p * days));
    if (p < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
