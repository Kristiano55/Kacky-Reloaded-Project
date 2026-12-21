// Search suggestions under the search box: players and maps as you type (model.suggestions).
// ↑/↓ move, Enter opens the highlighted one (the first when none is), Esc closes the list.
import { esc, fmt } from './format.js';
import { suggestions } from './model.js';
import { $, store, edColor } from './store.js';
import { openMap, openPlayer } from './router.js';

let items = [], active = -1;

function itemHtml(x, i) {
  const on = i === active ? ' on' : '';
  if (x.type === 'player') {
    const bits = [x.tas && `${x.tas} best TAS${x.tas > 1 ? 'es' : ''}`, x.wr && `${x.wr} human WR${x.wr > 1 ? 's' : ''}`, !x.tas && x.runs && `${x.runs} run${x.runs > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
    return `<li role="option" id="sg-${i}" class="sg${on}" aria-selected="${i === active}" data-i="${i}"><span class="sg-av">${esc(x.name.slice(0, 1).toUpperCase())}</span><span class="sg-main"><b>${esc(x.name)}</b><small>${bits || 'Player'}</small></span><span class="sg-kind">Player</span></li>`;
  }
  const m = x.m;
  return `<li role="option" id="sg-${i}" class="sg${on}" aria-selected="${i === active}" data-i="${i}" style="--c:${edColor(m.ed)}"><span class="sg-ed">KR${m.ed}</span><span class="sg-main"><b>#${m.id}</b><small>by ${esc(m.author || 'unknown')}${m.best ? ` · TAS ${fmt(m.best.t)}` : ' · no TAS yet'}</small></span><span class="sg-kind">Map</span></li>`;
}

function draw() {
  const box = $('#sg'), input = $('#q');
  const open = items.length > 0 && document.activeElement === input;
  input.setAttribute('aria-expanded', open);
  if (active >= 0 && open) input.setAttribute('aria-activedescendant', 'sg-' + active); else input.removeAttribute('aria-activedescendant');
  box.hidden = !open;
  if (!open) return;
  box.style.left = input.offsetLeft + 'px';
  box.style.width = Math.max(input.offsetWidth, 300) + 'px';
  box.innerHTML = items.map(itemHtml).join('');
}

function pick(i) {
  const x = items[i];
  if (!x) return;
  close();
  $('#q').blur();
  if (x.type === 'player') openPlayer(x.name); else openMap(x.m.id);
}
const close = () => { items = []; active = -1; draw(); };

export function wireSuggest() {
  const input = $('#q');
  input.insertAdjacentHTML('afterend', '<ul id="sg" class="sg-list" role="listbox" aria-label="Suggestions" hidden></ul>');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'sg');
  input.setAttribute('aria-expanded', 'false');
  const refresh = () => { items = suggestions(store.maps, input.value); active = -1; draw(); };
  input.addEventListener('input', refresh);
  input.addEventListener('focus', refresh);
  input.addEventListener('blur', () => setTimeout(close, 150)); // after a click on an item
  input.addEventListener('keydown', (e) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // wraps through "nothing highlighted" (-1), so ↑ from the first item goes back to the typed text
      if (e.key === 'ArrowDown') active = active + 1 >= items.length ? -1 : active + 1;
      else active = active - 1 < -1 ? items.length - 1 : active - 1;
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault(); pick(active < 0 ? 0 : active);
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation(); close();
    }
  });
  // mousedown, not click: fires before the input's blur closes the list
  $('#sg').addEventListener('mousedown', (e) => { const li = e.target.closest('[data-i]'); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
}
