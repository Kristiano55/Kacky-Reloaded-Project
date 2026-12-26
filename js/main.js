// Entry point: load data, wire up the controls, render.
//
//   format.js   pure helpers (also used by scripts/build_pages.mjs)
//   embed.js    video link → embeddable player
//   model.js    data model: build / filter / summarise maps (pure, tested)
//   store.js    shared browser state
//   router.js   URL ⇄ state, map/profile pages as history steps
//   html.js     shared HTML pieces (player links, tags, video cards)
//   views/*     one file per part of the page
//   live.js     open tabs pick up new data/site.json builds
//
// All clicks go through one handler below, keyed on data-action / data-player attributes.
import { buildMaps, allVideos, filterMaps } from './model.js';
import { $, state, store, REDUCED_MOTION } from './store.js';
import { readUrl, writeUrl, routePage, registerPages, openMap, openPlayer, onPageClosed, swapMap, pageInUrl } from './router.js';
import { renderHeader, renderHeroStats, markChips } from './views/overview.js';
import { renderGrid, renderHead } from './views/grid.js';
import { downloadEdition } from './download.js';
import { countdown, save } from './countdown.js';
import { renderLatest, selectLatest } from './views/latest.js';
import { renderTimeline } from './views/timeline.js';
import { renderStats } from './views/stats.js';
import { renderVideos } from './views/videos.js';
import { showMapPage, toggleInputs } from './views/mapPage.js';
import { showPlayerPage, pickEdition, pickSort } from './views/playerPage.js';
import { startLive } from './live.js';
import { playVideo, keepFocus } from './html.js';
import { wireSuggest } from './suggest.js';

const load = (f, d) => fetch(f).then((r) => (r.ok ? r.json() : d)).catch(() => d);

/** One request in production (data/site.json, built at deploy and preloaded by index.html);
 *  the separate files when running from source without a build. */
async function loadData() {
  const v = document.querySelector('link[rel=preload][as=fetch]')?.getAttribute('href') || 'data/site.json';
  const site = await load(v, null);
  if (site?.maps) return site;
  const [maps, wr, tas, updated, classify, videos, dates] = await Promise.all([
    load('data/maps.json', []), load('data/wr.json', {}), load('data/tas.json', {}), load('data/updated.json', {}),
    load('data/classify.json', {}), load('data/videos.json', []), load('data/tas_dates.json', {}),
  ]);
  return { maps, wr, tas, classify, videos, dates, updated: updated.at || null };
}

let newData = true; // the data changed since the timeline was last drawn
let heroEd = null, latestEd = null; // the edition the hero numbers / Latest TASes show; null = draw again

export function render() {
  markChips();
  if (heroEd !== state.ed) { renderHeroStats(); heroEd = state.ed; }
  const view = state.view;
  $('#statsView').hidden = view !== 'stats';
  $('#videosView').hidden = view !== 'videos';
  $('#grid').hidden = view !== 'maps';
  $('#gridHead').hidden = view !== 'maps';
  $('#latest').hidden = view !== 'maps';
  $('#timeline').hidden = view !== 'maps' || state.ed > 0; // the whole project at a glance: All editions only
  $('#progress').hidden = view !== 'maps'; // edition cards belong to the Maps view
  $('.tools').hidden = view !== 'maps';
  if (view === 'stats') { $('#empty').hidden = true; renderStats(); return; }
  if (view === 'videos') { $('#empty').hidden = true; renderVideos(); return; }
  // typing, filtering and sorting only change the grid
  if (!state.ed && newData) { renderTimeline(); newData = false; }
  if (latestEd !== state.ed) { renderLatest(); latestEd = state.ed; }
  renderGrid();
}

/** The data changed: draw everything again. */
function redraw() { newData = true; heroEd = latestEd = null; renderHeader(); render(); }

/** Change the view state, mirror it in the URL, re-render. */
function update(changes, { scroll = false } = {}) {
  Object.assign(state, changes);
  writeUrl();
  render();
  if (scroll) window.scrollTo({ top: $('main').offsetTop - 70, behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
}

const flashes = new WeakMap(); // button → { label: its own HTML, timer }, so a second click can't save "Copied" as the label
function flash(btn, text = 'Copied') {
  const f = flashes.get(btn) || { label: btn.innerHTML };
  clearTimeout(f.timer);
  btn.textContent = text;
  f.timer = setTimeout(() => { btn.innerHTML = f.label; flashes.delete(btn); }, 1500);
  flashes.set(btn, f);
}

// ---- one click handler for the whole page ----
const actions = {
  map: (el) => openMap(+el.dataset.id),
  inputs: (el) => toggleInputs(+el.dataset.id),
  play: (el) => playVideo(el),
  latest: (el) => selectLatest(+el.dataset.id),
  edition: (el) => update({ ed: +el.dataset.ed, view: 'maps' }),
  copy: (el) => Promise.resolve().then(() => navigator.clipboard.writeText(el.dataset.text))
    .then(() => flash(el), () => flash(el, 'Copy failed')),
  top: (el) => { state.top = el.dataset.cut === '*' ? null : el.dataset.cut; keepFocus($('#statsView'), renderStats); },
  step: (el) => swapMap(+el.dataset.id),
  random: () => {
    const list = filterMaps(store.maps, { ...state, dates: store.dates });
    if (list.length) openMap(list[Math.floor(Math.random() * list.length)].id);
  },
  clear: () => { $('#q').value = ''; $('#filter').value = 'all'; update({ q: '', filter: 'all' }); },
  pfed: (el) => { pickEdition(+el.dataset.ed); $('#pf-runs')?.scrollIntoView({ block: 'start', behavior: REDUCED_MOTION ? 'auto' : 'smooth' }); },
  pfsort: (el) => pickSort(el.dataset.sort),
  dlmap: (el) => countdown($('#modal'), () => save(el.getAttribute('href'), el.getAttribute('download'))),
  zip: async () => {
    const ed = state.ed;
    if (!ed) return;
    const { ok, missing } = await downloadEdition(ed, store.maps.filter((m) => m.ed === ed), () => state.view === 'maps' && renderHead());
    if (!ok) $('#gridHead').insertAdjacentHTML('beforeend', '<span class="muted" role="status">Download failed. Please try again later.</span>');
    else if (missing.length) $('#gridHead').insertAdjacentHTML('beforeend', `<span class="muted" role="status">${missing.length} map${missing.length > 1 ? 's' : ''} could not be fetched (listed in missing.txt).</span>`);
  },
  close: () => $('#modal').close(),
  back: () => history.back(),
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-player], [data-action]');
  if (!el) return;
  if ((e.ctrlKey || e.metaKey || e.shiftKey) && e.target.closest('a[href]')) return; // new tab / window: leave it to the browser
  if (el.dataset.player != null) { e.preventDefault(); openPlayer(el.dataset.player); return; }
  const run = actions[el.dataset.action];
  if (run) { e.preventDefault(); run(el); }
});

function wireControls() {
  $('#eds').addEventListener('click', (e) => { const b = e.target.closest('[data-ed]'); if (b) update({ ed: +b.dataset.ed }); });
  $('#views').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) update({ view: b.dataset.view }, { scroll: true }); });
  let typing, drawing;
  // Redraw once typing pauses (525 cards per render), update the URL a bit later.
  $('#q').addEventListener('input', (e) => {
    state.q = e.target.value.toLowerCase();
    clearTimeout(drawing); drawing = setTimeout(render, 120);
    clearTimeout(typing); typing = setTimeout(writeUrl, 400);
  });
  $('#filter').addEventListener('change', (e) => update({ filter: e.target.value }));
  $('#sort').addEventListener('change', (e) => update({ sort: e.target.value }));
  // "/" jumps to search from anywhere (not while typing or with a page open); Esc in search clears it
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || $('#modal').open) return;
    if (e.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
    e.preventDefault();
    if (state.view !== 'maps') update({ view: 'maps' });
    $('#q').focus(); $('#q').select();
  });
  // ← / → step through maps (in the grid's order) while a map page is open
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!$('#modal').open || pageInUrl().map == null) return;
    if (e.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
    const btn = $(`#m-body [data-action="step"][data-dir="${e.key === 'ArrowLeft' ? 'prev' : 'next'}"]`);
    if (btn) { e.preventDefault(); swapMap(+btn.dataset.id); }
  });
  $('#q').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; update({ q: '' }); }
  });
  // the hero's images reach down behind the filter bar, which turns solid once it sticks to the top
  const bar = $('.bar');
  new ResizeObserver(() => $('.hero').style.setProperty('--bar', `${bar.offsetHeight}px`)).observe(bar);
  new IntersectionObserver(([e]) => bar.classList.toggle('stuck', !e.isIntersecting)).observe($('.hero'));
  $('#modal').addEventListener('close', onPageClosed);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') e.target.close(); });
}

/** Fill the store from loaded data (first load, and again when js/live.js fetches a newer site.json). */
function applyData({ maps, wr, tas, classify, videos, dates, updated, s }) {
  const built = buildMaps({ maps, wr, tas, classify });
  Object.assign(store, { maps: built, videos: allVideos(built, videos), dates, updated, version: s || null });
  $('#empty').textContent = built.length ? 'No maps match.' : 'Couldn’t load the map data. Please reload the page.';
  if (store.updated) $('#updated').textContent = 'Last new record ' + new Date(store.updated).toLocaleString();
}

async function init() {
  applyData(await loadData());

  const options = (sel) => [...$(sel).options].map((o) => o.value);
  readUrl({ filters: options('#filter'), sorts: options('#sort') });
  $('#filter').value = state.filter; $('#sort').value = state.sort; $('#q').value = state.q;

  registerPages({ map: showMapPage, player: showPlayerPage });
  renderHeader();
  wireSuggest(); // before wireControls: its Esc closes the list before Esc clears the search
  wireControls();
  render();
  routePage(true);
  document.addEventListener('runs-updated', redraw);
  // keep an open tab current: bundled build only (source runs have no data/version.json)
  if (document.querySelector('script[src*="app.min.js"]')) {
    startLive((site) => { applyData(site); redraw(); }, store.version);
  }
}

init();

// Offline support and instant repeat visits, for the deployed bundle only: never from source or localhost,
// where a cached copy would hide edits.
if ('serviceWorker' in navigator && location.protocol === 'https:' && document.querySelector('script[src*="app.min.js"]')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
