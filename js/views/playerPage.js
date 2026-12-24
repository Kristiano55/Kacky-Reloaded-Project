// Player profile (dialog, wide): banner of their best maps, best TASes, time saved, cuts, per-edition bars,
// every run (filter by edition, sort), videos, human WRs.
import { esc, fmt, fmtGap, score, slug } from '../format.js';
import { playerSummary, runnersOf, credit, canonicalName, EDITIONS } from '../model.js';
import { $, store, edColor, SITE } from '../store.js';
import { canGoBack } from '../router.js';
import { tags, mapLabel, videoGrid, copyButton, pageButtons, meter, icon, keepFocus } from '../html.js';

const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;
const gapOf = (x) => (x.m.wr ? x.r.t - x.m.wr.t : null);

// the runs table's edition filter and sort; reset when another player's page opens.
// Click a column header to sort by it; click it again to flip the order.
const view = { name: null, ed: 0, sort: 'id', desc: false };
const SORTS = {
  id: ['Map', (a, b) => a.m.id - b.m.id],
  time: ['Time', (a, b) => a.r.t - b.r.t],
  gap: ['vs WR', (a, b) => (gapOf(a) ?? 1e12) - (gapOf(b) ?? 1e12)], // biggest gain first
};
const sorted = (list) => {
  const by = SORTS[view.sort][1];
  return list.sort((a, b) => (view.desc ? -by(a, b) : by(a, b)) || a.m.id - b.m.id);
};

const runRow = (x) => {
  const g = gapOf(x);
  return `<tr class="click" data-action="map" data-id="${x.m.id}" style="--c:${edColor(x.m.ed)}"><td class="pr-map">${mapLabel(x.m)}</td>
    <td class="mono">${fmt(x.r.t)}</td>
    <td class="mono ${g < 0 ? 'neg' : 'pos'}">${g == null ? '—' : fmtGap(g)}</td><td>${tags(x.m, 'margin:0')}</td></tr>`;
};

function table(list) {
  const th = (k) => {
    const on = view.sort === k, dir = on ? (view.desc ? 'descending' : 'ascending') : 'none';
    return `<th aria-sort="${dir}"><button class="th-sort ${on ? 'on' : ''}" data-action="pfsort" data-sort="${k}">${SORTS[k][0]}<span aria-hidden="true">${on ? (view.desc ? ' ▼' : ' ▲') : ''}</span></button></th>`;
  };
  return `<div class="tw" tabindex="0"><table><tr>${th('id')}${th('time')}${th('gap')}<td></td></tr>${list.map(runRow).join('')}</table></div>`;
}

function runsSection(runs) {
  const best = runs.filter((x) => x.rank === 1);
  const count = (e) => best.filter((x) => x.m.ed === e).length;
  const eds = EDITIONS.filter((e) => runs.some((x) => x.m.ed === e));
  if (view.ed && !eds.includes(view.ed)) view.ed = 0;
  const inEd = (x) => !view.ed || x.m.ed === view.ed;
  const top = sorted(best.filter(inEd)), old = sorted(runs.filter((x) => x.rank > 1 && inEd(x)));
  const chip = (e, label, n) => `<button class="chip ${view.ed === e ? 'on' : ''}" aria-pressed="${view.ed === e}" data-action="pfed" data-ed="${e}" style="--c:${edColor(e)}">${label} <small>${n}</small></button>`;
  return `<div class="pr-bar"><h3>Best TASes</h3>
      <div class="parts pr-eds" role="group" aria-label="Edition">${chip(0, 'All', best.length)}${eds.map((e) => chip(e, 'KR' + e, count(e))).join('')}</div></div>
    ${top.length ? table(top) : `<p class="muted">No best TASes${view.ed ? ' in KR' + view.ed : ''}.</p>`}
    ${old.length ? `<details class="older" ${view.oldOpen ? 'open' : ''}><summary>Old · ${old.length} outdated run${old.length > 1 ? 's' : ''} (a faster TAS exists)</summary>${table(old)}</details>` : ''}`;
}

function drawRuns(runs) {
  const box = $('#pf-runs');
  if (!box) return;
  keepFocus(box, () => { box.innerHTML = runsSection(runs); });
  box.querySelector('.older')?.addEventListener('toggle', (e) => { view.oldOpen = e.target.open; });
}

/** Column header click (data-action="pfsort", wired in main.js): sort by it, or flip the order. */
export function pickSort(k) {
  if (!SORTS[k]) return;
  if (view.sort === k) view.desc = !view.desc; else Object.assign(view, { sort: k, desc: false });
  drawRuns(playerSummary(store.maps, view.name).runs);
}

/** Edition filter for the runs table (data-action="pfed", wired in main.js). */
export function pickEdition(ed) {
  view.ed = view.ed === ed ? 0 : ed;
  drawRuns(playerSummary(store.maps, view.name).runs);
}

export function showPlayerPage(asked) {
  const dlg = $('#modal'), body = $('#m-body');
  const name = canonicalName(store.maps, asked, store.videos);
  document.title = `${name ?? 'Player not found'} · Kacky Reloaded TAS`;
  const show = (html) => {
    keepFocus(body, () => { body.innerHTML = html; }, '[data-action="close"]');
    dlg.classList.toggle('wide', name != null);
    if (!dlg.open) dlg.showModal();
    body.scrollTop = 0;
  };
  if (name == null) {
    show(`<div class="m-head phead">${pageButtons(canGoBack())}<div class="t"><div><h2 id="page-title">No player named ${esc(asked)}</h2>
      <p>Nobody with that name has a TAS run or a human WR here.</p></div></div></div>`);
    return;
  }
  const { runs, tops, credit: best, wrs, saved, perEdition } = playerSummary(store.maps, name);
  if (view.name !== name) Object.assign(view, { name, ed: 0, sort: 'id', desc: false, oldOpen: false });
  const cuts = (k) => credit(tops.filter((x) => x.m.cut === k).reduce((s, x) => s + x.share, 0));
  const maxEd = Math.max(1, ...perEdition.map((x) => x.n));
  const main = [...perEdition].sort((a, b) => b.n - a.n)[0]?.e || 0; // their busiest edition colours the page
  const videos = store.videos.filter((x) => x.runner && runnersOf(x.runner).some((n) => n.toLowerCase() === name.toLowerCase()));
  // banner: thumbnails of their biggest timesaves
  const strip = [...tops].sort((a, b) => (gapOf(a) ?? 0) - (gapOf(b) ?? 0)).map((x) => x.m).filter((m) => m.ts || m.thumb).slice(0, 5);
  const bg = strip.map((m) => `<i style="background-image:url('${esc(m.ts ? `thumbs/${m.id}.webp` : m.thumb)}')"></i>`).join('');

  show(`
  <div class="m-head phead" style="--c:${edColor(main)}">
    <div class="pbanner" aria-hidden="true">${bg}</div>
    ${pageButtons(canGoBack())}
    <div class="t"><div class="avatar">${esc(name.slice(0, 1).toUpperCase())}</div>
      <div><h2><span id="page-title">${esc(name)}</span> ${copyButton(`${SITE}/p/${slug(name)}.html`, `${icon('link')} Copy link`, { style: 'vertical-align:middle;font-style:normal' })}</h2>
      <p>${best === 1 ? '1 best TAS' : `${credit(best)} best TASes`} · ${plural(runs.length, 'run')} uploaded${wrs.length ? ` · holds ${plural(wrs.length, 'human WR')}` : ''}</p></div></div>
  </div>
  <div class="m-sec"><div class="pstats">
    <div class="box"><div class="l">Best TASes</div><div class="big">${credit(best)}</div></div>
    <div class="box"><div class="l">Time saved vs WR</div><div class="big neg">${saved ? fmtGap(saved) : '—'}</div></div>
    <div class="box"><div class="l">Beats WR</div><div class="big">${credit(tops.filter((x) => x.m.gap < 0).reduce((s, x) => s + x.share, 0))}</div></div>
    <div class="box"><div class="l">Avg score</div><div class="big">${score(tops.map((x) => x.m))}</div></div>
  </div>
  <div class="tags" style="margin-top:12px"><span class="tag cut-normal">${cuts('Normal cut')} Normal cuts</span><span class="tag cut-uber">${cuts('Uber')} Ubers</span><span class="tag cut-noseboost">${cuts('Noseboost')} Noseboosts</span></div>
  </div>
  ${perEdition.length ? `<div class="m-sec"><h3>By edition</h3>${perEdition.map((x) => `<button class="edbar" data-action="pfed" data-ed="${x.e}" title="Show KR${x.e} runs"><b style="color:${edColor(x.e)}">KR${x.e}</b><div style="--c:${edColor(x.e)}">${meter(x.n / maxEd, `TAS runs in KR${x.e}`, { text: `${credit(x.n)} best TASes` })}</div><span class="mono">${credit(x.n)}</span></button>`).join('')}</div>` : ''}
  <div class="m-sec" id="pf-runs">${runs.length ? '' : '<h3>Best TASes</h3><p class="muted">No TAS runs.</p>'}</div>
  ${videos.length ? `<div class="m-sec"><h3>Videos</h3>${videoGrid(videos, 'vgrid')}</div>` : ''}
  ${wrs.length ? `<div class="m-sec"><h3>Human world records</h3><div class="links">${wrs.map((m) => `<button class="btn" data-action="map" data-id="${m.id}">KR${m.ed} #${m.id} · ${fmt(m.wr.t)}</button>`).join('')}</div></div>` : ''}`);
  if (runs.length) drawRuns(runs);
}
