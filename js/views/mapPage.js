// The map page (dialog): WR vs best TAS, every TAS run with its inputs, videos, downloads.
import { esc, fmt, fmtGap } from '../format.js';
import { $, store, state, mapById, edColor, TMTAS, SITE } from '../store.js';
import { canGoBack, pageInUrl } from '../router.js';
import { replayUrl, filterMaps, neighbours } from '../model.js';
import { playerLink, tags, videoGrid, copyButton, pageButtons, icon, keepFocus } from '../html.js';

/** Fetch the map's TAS runs live from TMTAS Exchange (fresher than the 10-minute data refresh).
 *  Cached for 5 minutes, so reopening a map doesn't ask again. */
const liveCache = new Map();
async function liveRuns(m) {
  const hit = liveCache.get(m.uid);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.runs;
  const runs = await fetchRuns(m);
  liveCache.set(m.uid, { at: Date.now(), runs });
  return runs;
}
async function fetchRuns(m) {
  // give up on a hung request after 10 s (the saved runs stay up)
  const r = await fetch(`${TMTAS}/api/tick/leaderboard?map_uid=${encodeURIComponent(m.uid)}`, AbortSignal.timeout ? { signal: AbortSignal.timeout(10_000) } : {});
  if (!r.ok) throw new Error(`TMTAS ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j?.records)) throw new Error('TMTAS: no records');
  const cats = Object.fromEntries((j.categories || []).map((c) => [c.id, c.name]));
  // the download link is rebuilt from the replay id (never a URL taken as-is from the API)
  const runs = j.records.flatMap((r) => {
    let id;
    try { id = Math.trunc(+new URL(r.replay_url).searchParams.get('id')); } catch { return []; } // unparsable replay_url: skip this record only
    if (!(id > 0) || !Number.isFinite(r.time_ms) || r.time_ms <= 0) return [];
    return [{ by: String(r.name ?? ''), t: r.time_ms, replay: replayUrl(id), id, cat: cats[r.category_id] || '' }];
  }).sort((a, b) => a.t - b.t);
  if (!runs.length && m.runs.length) throw new Error('TMTAS: empty list'); // don't wipe saved runs
  return runs;
}

/** Draws the map page; false when there is no such map (the router then closes the dialog). */
export function showMapPage(id) {
  const m = mapById(id);
  if (!m) return false;
  document.title = `KR${m.ed} #${m.id} · Kacky Reloaded TAS`;
  refreshLive(m, id);
  return true;
}

async function refreshLive(m, id) {
  const dlg = $('#modal');
  dlg.classList.remove('wide'); // profiles use the wide layout
  keepFocus($('#m-body'), () => draw(m), '[data-action="close"]');
  if (!dlg.open) dlg.showModal();
  $('#m-body').scrollTop = 0;
  try {
    const runs = await liveRuns(m);
    // the live list has no video links: keep the ones from the last data refresh
    const vids = Object.fromEntries(m.runs.filter((r) => r.video).map((r) => [r.id, r.video]));
    for (const r of runs) if (vids[r.id]) r.video = vids[r.id];
    const key = (l) => l.map((r) => `${r.id}:${r.t}`).join();
    const changed = key(runs) !== key(m.runs);
    m.runs = runs; m.best = runs[0]; m.gap = m.best && m.wr ? m.best.t - m.wr.t : null;
    if (dlg.open && Number(pageInUrl().map) === id) drawLive(m, changed);
    if (changed) document.dispatchEvent(new window.CustomEvent('runs-updated', { detail: { id } }));
  } catch { /* keep the cached runs */ }
}

function runsTable(m) {
  if (!m.runs.length) return `<p class="muted">No TAS on TMTAS Exchange yet. Be the first: <a href="${TMTAS}/upload" target="_blank" rel="noopener">upload a replay</a>.</p>`;
  const rows = m.runs.map((r, i) => `<tr><td class="mono">${i + 1}</td><td>${playerLink(r.by)}</td><td class="mono">${fmt(r.t)}</td><td class="muted hide-sm">${esc(r.cat)}</td>
      <td class="run-acts">${r.video ? `<a class="btn" href="${esc(r.video)}" target="_blank" rel="noopener" title="Video attached to this run on TMTAS Exchange">Watch</a> ` : ''}<button class="btn" data-action="inputs" data-id="${r.id}" aria-label="Inputs" aria-expanded="false">${icon('keyboard')} <span class="lbl">Inputs</span></button> <a class="btn" href="${esc(r.replay)}" title="Download replay" aria-label="Download replay">${icon('download')}</a></td></tr>
      <tr class="inrow" id="in-${r.id}" hidden><td colspan="5"></td></tr>`).join('');
  return `<div class="tw" tabindex="0"><table><tr><th>#</th><th>Runner</th><th>Time</th><th class="hide-sm">Category</th><td></td></tr>${rows}</table></div>`;
}

function downloadButtons(m) {
  // /dl/<n> (functions/dl/[id].js) serves the file from Nadeo's CDN through Cloudflare's cache, named "Kacky Reloaded #N.Map.Gbx"
  const dl = `<a class="btn pri" data-action="dlmap" href="dl/${m.id}" download="Kacky Reloaded #${m.id}.Map.Gbx" title="Download the .Map.Gbx">${icon('download')} Download map</a>`;
  return dl + (m.tmx ? `\n      <a class="btn" target="_blank" rel="noopener" href="https://trackmania.exchange/mapshow/${m.tmx}">TMX page</a>` : '');
}

/** Previous / next map buttons, in the grid's current order (all maps by number when this one is filtered out). */
function stepButtons(m) {
  let list = filterMaps(store.maps, { ...state, dates: store.dates });
  if (!list.some((x) => x.id === m.id)) list = filterMaps(store.maps);
  const { prev, next } = neighbours(list, m.id);
  const b = (x, dir) => x
    ? `<button class="x" data-action="step" data-dir="${dir}" data-id="${x.id}" aria-label="${dir === 'prev' ? 'Previous' : 'Next'} map: KR${x.ed} #${x.id}" title="${dir === 'prev' ? '←' : '→'} KR${x.ed} #${x.id}">${icon(dir === 'prev' ? 'back' : 'next')}</button>`
    : `<button class="x" disabled aria-label="${dir === 'prev' ? 'No previous map' : 'No next map'}">${icon(dir === 'prev' ? 'back' : 'next')}</button>`;
  return `<div class="mnav">${b(prev, 'prev')}${b(next, 'next')}</div>`;
}

const compare = (m) => `<div class="cmp">
      <div class="box"><div class="l">World record · human</div><div class="big">${fmt(m.wr?.t)}</div><div>${m.wr?.by ? playerLink(m.wr.by) : '—'} <span class="muted">${esc(m.wr?.date || '')}</span></div></div>
      <div class="box tasb"><div class="l">Best TAS</div><div class="big">${fmt(m.best?.t)}</div><div>${m.best ? playerLink(m.best.by) : 'No TAS yet'}</div></div>
    </div>
    ${tags(m)}${m.gap != null ? `<div class="gapline ${m.gap < 0 ? 'neg' : 'pos'}">${fmtGap(m.gap)} · TAS is ${(Math.abs(m.gap) / m.wr.t * 100).toFixed(2)}% ${m.gap < 0 ? 'faster' : 'slower'} than the WR</div>` : ''}`;

/** The live check answered: mark the runs as live and, only if they changed, redraw the times and the runs table.
 *  The rest of the page stays as it is (a playing video), and open inputs are opened again. */
function drawLive(m, changed) {
  $('#m-live').hidden = false;
  if (!changed) return;
  const open = [...document.querySelectorAll('#m-runs .inrow:not([hidden])')].map((el) => +el.id.slice(3));
  keepFocus($('#m-body'), () => { $('#m-cmp').innerHTML = compare(m); $('#m-runs').innerHTML = runsTable(m); }, '[data-action="close"]');
  open.forEach(toggleInputs);
}

function draw(m) {
  const img = m.ts ? `thumbs/${m.id}.webp` : m.thumb;
  const head = img ? `background-image:url('${esc(img)}')` : 'background-image:linear-gradient(135deg,#18202e,#0a0c12)';
  const videos = store.videos.filter((x) => x.map === m.id);
  $('#m-body').innerHTML = `
  <div class="m-head" style="${head};--c:${edColor(m.ed)}">
    ${pageButtons(canGoBack())}${stepButtons(m)}
    <div class="t"><h2 id="page-title"><small>KR${m.ed}</small>#${m.id}</h2><p>by ${esc(m.author)} · author time ${fmt(m.at)}</p></div>
  </div>
  <div class="m-sec" id="m-cmp">${compare(m)}</div>
  <div class="m-sec">
    <h3>TAS runs <span class="muted" id="m-live" style="font-size:11px" hidden>· live</span></h3>
    <div id="m-runs">${runsTable(m)}</div>
  </div>
  ${videos.length ? `<div class="m-sec"><h3>Videos</h3>${videoGrid(videos, 'vgrid one')}</div>` : ''}
  <div class="m-sec"><div class="links">
    ${downloadButtons(m)}
    <a class="btn" target="_blank" rel="noopener" href="https://trackmania.io/#/leaderboard/${esc(m.uid)}">Trackmania.io leaderboard</a>
    <a class="btn" target="_blank" rel="noopener" href="https://trackmania.io/#/campaigns/3074/${m.campaign}">Campaign</a>
    <a class="btn" target="_blank" rel="noopener" href="${TMTAS}/upload">Upload TAS</a>
    ${copyButton(`${SITE}/m/${m.id}.html`, `${icon('link')} Copy link`, { title: 'Link with a preview card for Discord' })}
    ${copyButton(m.uid, 'Copy map UID')}
  </div></div>`;
}

// ---- inputs (per run, toggled open under its row) ----
const inputsCache = {};
export async function toggleInputs(id) {
  const row = document.getElementById('in-' + id);
  if (!row) return;
  row.hidden = !row.hidden;
  document.querySelector(`#m-runs [data-action="inputs"][data-id="${id}"]`)?.setAttribute('aria-expanded', !row.hidden);
  if (row.hidden) return;
  const cell = row.firstElementChild;
  cell.innerHTML = '<div class="muted">Loading inputs…</div>';
  // only a successful answer is cached: a failed request (offline, not extracted yet) is asked again next time
  const txt = inputsCache[id] ?? await fetch(`data/inputs/${id}.txt`, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  if (txt) inputsCache[id] = txt;
  if (row.hidden) return; // closed while loading
  if (!txt) {
    cell.innerHTML = `<div class="note">Inputs for this run haven't been extracted yet (new uploads are processed every 10 min). Meanwhile you can use the <a href="${TMTAS}/tools?module=input-extractor" target="_blank" rel="noopener">TMTAS Input Extractor</a> on the replay.</div>`;
    return;
  }
  const lines = txt.split('\n').filter(Boolean).length;
  cell.innerHTML = `<div class="inputs"><div class="ibar"><span class="muted">${lines} lines · TM2020 format (same as TMTAS Input Extractor)</span>
    <span>${copyButton(txt, 'Copy inputs', { cls: 'btn pri' })} <a class="btn" download="kacky-${id}.txt" href="data/inputs/${id}.txt">Save .txt</a></span></div>
    <pre>${esc(txt)}</pre></div>`;
}
