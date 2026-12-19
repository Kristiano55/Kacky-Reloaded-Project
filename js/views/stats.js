// Stats view: per-edition progress and time saved, ratings, biggest timesaves, runner board.
import { fmt, fmtGap, score } from '../format.js';
import { EDITIONS, CUTS, CATEGORIES, runnerBoard, credit, savedPct, savedSum, topBySaved } from '../model.js';
import { $, store, state, edColor, TMTAS } from '../store.js';
import { playerLink, meter, mapLabel } from '../html.js';

const RATINGS = ['Great', 'Good', 'Okay', 'Meh'];

function editionRow({ label, e, ms, total }) {
  const d = ms.filter((m) => m.best), p = ms.length ? d.length / ms.length : 0;
  const saved = savedSum(d);
  return `<tr class="${total ? 'tot' : ''}"><td><b style="color:${edColor(e)}">${label}</b></td><td class="mono">${d.length}/${ms.length}</td>
    <td style="--c:${edColor(e)}">${meter(p, `${label} TAS progress`, { text: `${d.length} of ${ms.length} maps` })}</td><td class="mono">${(p * 100).toFixed(1)}%</td>
    <td class="mono">${fmt(d.reduce((s, m) => s + m.best.t, 0))}</td><td class="mono">${fmt(d.reduce((s, m) => s + (m.wr?.t ?? 0), 0))}</td>
    <td class="mono ${saved < 0 ? 'neg' : ''}">${saved ? fmtGap(saved) : '—'}</td>
    ${CUTS.map((k) => `<td class="mono">${d.filter((m) => m.cut === k).length}</td>`).join('')}</tr>`;
}

function ratingRow({ label, e, ms, total }) {
  const d = ms.filter((m) => m.best);
  return `<tr class="${total ? 'tot' : ''}"><td><b style="color:${edColor(e)}">${label}</b></td>
    ${RATINGS.map((k) => `<td class="mono r-${k.toLowerCase()}-t">${d.filter((m) => m.rating === k).length}</td>`).join('')}
    <td class="mono muted">${d.filter((m) => !m.rating).length}</td><td class="mono"><b>${score(d)}</b></td></tr>`;
}

export function renderStats() {
  const pool = state.ed ? store.maps.filter((m) => m.ed === state.ed) : store.maps;
  const groups = (state.ed ? [state.ed] : EDITIONS).map((e) => ({ label: 'KR' + e, e, ms: store.maps.filter((m) => m.ed === e) }));
  if (!state.ed) groups.push({ label: 'Total', ms: store.maps, total: true });
  const runners = runnerBoard(pool);
  const biggest = pool.filter((m) => m.gap < 0).sort((a, b) => a.gap - b.gap).slice(0, 10);
  const main = !state.ed;

  $('#statsView').innerHTML = `
  <div class="scope" style="--c:${edColor(state.ed)}">${main ? 'Main menu' : 'KR' + state.ed}</div>
  ${main ? mainTop(groups) : ''}
  <div class="panel"><h2>${state.ed ? 'Edition' : 'Editions'}</h2><div class="tw" tabindex="0"><table><tr><th>Edition</th><th>TAS'd</th><th style="width:22%">Progress</th><th>%</th><th>TAS total</th><th>WR total</th><th>Saved</th><th>Normal cuts</th><th>Ubers</th><th>Noseboosts</th></tr>
  ${groups.map(editionRow).join('')}</table></div></div>
  <div class="two">
    <div class="panel"><h2>Ratings</h2><div class="tw" tabindex="0"><table><tr><th>Edition</th>${RATINGS.map((r) => `<th>${r}</th>`).join('')}<th>Unrated</th><th>Score</th></tr>
    ${groups.map(ratingRow).join('')}</table></div><p class="note">Score: Great 100 · Good 75 · Okay 50 · Meh 25, averaged over rated TASes.</p></div>
    ${main ? topPanel() : `<div class="panel"><h2>Biggest timesaves</h2><div class="tw" tabindex="0"><table><tr><th>Map</th><th>WR</th><th>TAS</th><th>Saved</th></tr>
    ${biggest.length ? biggest.map((m) => `<tr class="click" data-action="map" data-id="${m.id}"><td><b style="color:${edColor(m.ed)}">KR${m.ed}</b> #${m.id}</td><td class="mono">${fmt(m.wr.t)}</td><td class="mono" style="color:var(--acc2)">${fmt(m.best.t)}</td><td class="mono neg">${fmtGap(m.gap)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="muted">No TAS faster than the WR yet.</td></tr>'}</table></div></div>`}
  </div>
  ${main ? categoryPanel() : ''}
  <div class="panel"><h2>Runners · ${runners.length}</h2>${runners.length ? '' : '<p class="muted">No TAS runs in this edition yet.</p>'}<div class="tw" tabindex="0"><table><tr><th>#</th><th>Runner</th><th>TASes</th><th>Saved</th><th>Normal cuts</th><th>Ubers</th><th>Noseboosts</th><th>Avg score</th></tr>
  ${runners.map((r, i) => `<tr><td class="mono muted">${i + 1}</td><td><b>${playerLink(r.n)}</b></td><td class="mono">${credit(r.count)}</td><td class="mono neg">${fmtGap(r.saved)}</td>
    ${CUTS.map((k) => `<td class="mono">${credit(r.cut(k))}</td>`).join('')}<td class="mono">${score(r.ms)}</td></tr>`).join('')}</table></div></div>`;
}

// ---- Main menu (Stats on All editions), laid out like the Kackiest Kacky TAS sheet's Main tab ----

const LINKS = [
  ['Kacky Reloaded TAS Discord', 'https://discord.gg/VQ8gWQsDye'],
  ['Upload a TAS (TMTAS Exchange)', `${TMTAS}/upload`],
  ['TMTAS Input Extractor', `${TMTAS}/tools?module=input-extractor`],
  ['Human WRs (Trackmania.io club)', 'https://trackmania.io/#/clubs/3074'],
  ['Tracker sheet (Google Sheets)', 'https://docs.google.com/spreadsheets/d/1sZ8D3ALu3Ex7AUxqpjJlUAXCA4NVRdZ8VCrsmqW4lvw/edit'],
];

function mainTop(groups) {
  const total = groups.find((g) => g.total), d = total.ms.filter((m) => m.best).length;
  const eds = groups.filter((g) => !g.total).map(({ label, e, ms }) => {
    const n = ms.filter((m) => m.best).length;
    return `<button class="mm-ed pg" data-action="edition" data-ed="${e}" style="--c:${edColor(e)}"><b>${label}</b>${meter(ms.length ? n / ms.length : 0, `${label} TAS progress`, { pct: true, text: `${n} of ${ms.length} maps` })}<span class="mono muted">${n}/${ms.length}</span></button>`;
  }).join('');
  return `<div class="two">
    <div class="panel"><h2>Progress</h2>
      <div class="mm-total"><b>${total.ms.length ? ((d / total.ms.length) * 100).toFixed(1) : 0}%</b><span class="mono muted">${d} / ${total.ms.length} maps</span></div>
      ${meter(total.ms.length ? d / total.ms.length : 0, 'Overall TAS progress', { text: `${d} of ${total.ms.length} maps` })}
      <div class="mm-eds">${eds}</div></div>
    <div class="panel"><h2>Useful links</h2><ul class="mm-links">${LINKS.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${t}</a></li>`).join('')}</ul>
      <p class="note">Click an edition to see its maps.</p></div>
  </div>`;
}

function categoryPanel() {
  const rows = [...CATEGORIES.map(([k, label]) => [label, store.maps.filter((m) => m.best && m.cut === k)]),
    ['All cuts', store.maps.filter((m) => m.best && m.cut)]];
  return `<div class="panel"><h2>By category</h2><div class="tw" tabindex="0"><table><tr><th>Category</th><th>TASes</th><th>Saved</th><th>Avg saved per faster TAS</th></tr>
  ${rows.map(([label, ms], i) => {
    const saved = savedSum(ms), n = ms.filter((m) => m.gap < 0).length;
    return `<tr class="${i === rows.length - 1 ? 'tot' : ''}"><td><b>${label}</b></td><td class="mono">${ms.length}</td><td class="mono neg">${saved ? fmtGap(saved) : '—'}</td><td class="mono neg">${n ? fmtGap(Math.round(saved / n)) : '—'}</td></tr>`;
  }).join('')}</table></div><p class="note">“No cut” counts TASes not tagged with a cut in the tracker sheet.</p></div>`;
}

function topPanel() {
  const k = state.top ?? null, list = topBySaved(store.maps, k ?? undefined);
  const chips = [[null, 'All'], ...CATEGORIES].map(([c, label]) =>
    `<button class="chip ${c === k ? 'on' : ''}" aria-pressed="${c === k}" data-action="top" data-cut="${c ?? '*'}">${label}</button>`).join('');
  return `<div class="panel"><h2>Top 10 by saved %</h2><div class="parts mm-cats" role="group" aria-label="Category">${chips}</div>
  <div class="tw" tabindex="0"><table><tr><th>Map</th><th>Runner</th><th>TAS</th><th>WR</th><th>Saved</th></tr>
  ${list.length ? list.map((m) => `<tr class="click" data-action="map" data-id="${m.id}"><td>${mapLabel(m)}</td><td>${playerLink(m.best.by)}</td><td class="mono" style="color:var(--acc2)">${fmt(m.best.t)}</td><td class="mono">${fmt(m.wr.t)}</td><td class="mono neg">${(savedPct(m) * 100).toFixed(1)}%</td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">No TASes in this category yet.</td></tr>'}</table></div></div>`;
}
