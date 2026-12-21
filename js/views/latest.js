// "Latest TASes" panel: the 5 newest uploads with a clip player.
import { esc, fmt, fmtGap, ago } from '../format.js';
import { latestRuns } from '../model.js';
import { $, store, state, edColor } from '../store.js';
import { playerLink, mapLabel, videoPlayer, icon, keepFocus } from '../html.js';

let selected = null;
let drawn = {}; // the HTML in each part of the panel; an unchanged part keeps its DOM, so typing in the search doesn't stop a playing clip
function put(sel, html) {
  if (drawn[sel] === html) return;
  drawn[sel] = html;
  keepFocus($(sel), () => { $(sel).innerHTML = html; });
}
export function selectLatest(id) { selected = id; renderLatest(); }

export function renderLatest() {
  const L = latestRuns(store.maps, { ed: state.ed, dates: store.dates, videos: store.videos });
  if (!L.length) { $('#latest').innerHTML = ''; drawn = {}; return; }
  if (!L.some((x) => x.r.id === selected)) selected = (L.find((x) => x.clip) || L[0]).r.id;
  const sel = L.find((x) => x.r.id === selected);
  const gap = (x) => (x.m.wr ? x.r.t - x.m.wr.t : null);

  const player = sel.clip
    ? videoPlayer(sel.clip.url, `Clip: KR${sel.m.ed} #${sel.m.id} by ${sel.r.by}`)
    : `<div class="vmedia"><div class="noclip"><div class="big">${fmt(sel.r.t)}</div><div class="muted">No clip for this run yet. Attach one to the run on TMTAS Exchange or add it in the sheet's Videos tab.</div>
        <div class="links" style="justify-content:center;margin-top:10px"><button class="btn pri" data-action="map" data-id="${sel.m.id}">Open map · Inputs</button><a class="btn" href="${esc(sel.r.replay)}">${icon('download')} Replay</a></div></div></div>`;

  const item = (x) => {
    const d = gap(x), on = x.r.id === selected;
    return `<button class="lt-item ${on ? 'on' : ''}" aria-pressed="${on}" data-action="latest" data-id="${x.r.id}" style="--c:${edColor(x.m.ed)}">
      <span class="lt-map"><b>KR${x.m.ed}</b> #${x.m.id}</span>
      <span class="lt-who">${esc(x.r.by)}${x.rank === 1 ? ' <span class="tag r-great">#1</span>' : ''}</span>
      <span class="lt-time mono">${fmt(x.r.t)}</span>
      <span class="lt-gap mono ${d < 0 ? 'neg' : 'pos'}">${d == null ? '' : fmtGap(d)}</span>
      <span class="lt-meta">${x.clip ? `<span class="lt-clip">${icon('play')} Clip</span>` : ''}<span class="muted">${ago(x.date)}</span></span>
    </button>`;
  };

  if (!$('#lt-list')) {
    drawn = {};
    $('#latest').innerHTML = `<div class="lt-head"><h2>Latest TASes</h2><span class="muted" id="lt-scope"></span></div>
    <div class="lt"><div class="lt-list" id="lt-list"></div><div class="lt-player" id="lt-player"></div></div>`;
  }
  put('#lt-scope', state.ed ? 'KR' + state.ed : 'All editions');
  put('#lt-list', L.map(item).join(''));
  put('#lt-player', `${player}
        <div class="vmeta"><div>${mapLabel(sel.m)} · ${playerLink(sel.r.by)} · <span class="mono">${fmt(sel.r.t)}</span>${sel.clip?.title ? ' · ' + esc(sel.clip.title) : ''}</div>
          <div class="muted"><a href="?map=${sel.m.id}" data-action="map" data-id="${sel.m.id}">Open map</a>${sel.clip ? ` · <a href="${esc(sel.clip.url)}" target="_blank" rel="noopener">source ${icon('ext')}</a>` : ''}</div></div>`);
}
