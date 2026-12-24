// Data-loss guards: sheet columns, TMTAS hiccups, Discord duplicates, checks before save/deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { toCsv } from '../scripts/lib/csv.mjs';
import { missingColumns, guardRuns, unposted, toRetry, remember, validateData, MAP_COUNT } from '../scripts/lib/guards.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const MOCK = join(ROOT, 'tests/helpers/mock-fetch.mjs');
const run = (id, t = 9000) => ({ by: 'Elliott', t, id, replay: `https://tmtas.exchange/api/replay?id=${id}`, cat: '' });
const allMaps = Array.from({ length: MAP_COUNT }, (_, i) => ({ id: i + 1, ed: 1 + Math.floor(i / 75), uid: 'u' + (i + 1), file: '' }));

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), 'kacky-guard-'));
  mkdirSync(join(dir, 'data'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  return dir;
}
const node = (dir, args, env = {}) => spawnSync(process.execPath, ['--import', MOCK, ...args], { cwd: dir, env: { ...process.env, ...env }, encoding: 'utf8' });
const json = (dir, f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

// --- (a) sheet columns ---
test('missingColumns ignores case and spaces', () => {
  assert.deepEqual(missingColumns([' # ', 'cut', 'Rating', 'Video Link'], ['#', 'Cut', 'Rating', 'Video link', 'Video title']), ['Video title']);
  assert.deepEqual(missingColumns(undefined, ['#']), ['#']);
});

test('gsheet_sync keeps previous tags and videos when a column is missing', () => {
  const prevVid = [{ map: 1, url: 'https://youtu.be/x', title: '', runner: 'Vito', forTas: null, outdated: false }];
  const prevCls = { u1: { cut: 'Uber', rating: 'Good', forTas: null, outdated: false } };
  const dir = workspace({
    'data/maps.json': allMaps.slice(0, 2), 'data/tas.json': {}, 'data/gsheet.json': { id: 'SHEET', mapsGid: 0 },
    'data/videos.json': prevVid, 'data/classify.json': prevCls,
    // "Video link" renamed: reading it anyway would drop every video
    'maps.csv': toCsv([['#', 'Cut', 'Rating', 'Video', 'Video title'], ['1', 'Uber', 'Good', 'https://youtu.be/x', '']]),
  });
  const r = node(dir, [join(ROOT, 'scripts/gsheet_sync.mjs')], { MOCK_FETCH: JSON.stringify({ 'gid=0': join(dir, 'maps.csv'), 'hook.example': join(dir, 'data/tas.json') }), DISCORD_ALERT_WEBHOOK: 'https://hook.example/alert' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /missing column\(s\) Maps: Video link/);
  assert.ok(json(dir, '.state/guard_alerts.json')['sheet-read'], 'someone is told: the sheet stays unread until it is fixed');
  assert.deepEqual(json(dir, 'data/videos.json'), prevVid);
  assert.deepEqual(json(dir, 'data/classify.json'), prevCls);
});

// --- (b) TMTAS hiccups ---
test('guardRuns keeps saved runs on an empty or much shorter answer', () => {
  const four = [run(1), run(2), run(3), run(4)];
  assert.deepEqual(guardRuns([run(1)], []), { runs: [run(1)], kept: true });
  assert.deepEqual(guardRuns(four, [run(1)]), { runs: four, kept: true });
  assert.deepEqual(guardRuns(four, [run(1), run(2)]).kept, false, 'losing half is allowed');
  assert.deepEqual(guardRuns([run(1), run(2)], [run(2)]), { runs: [run(2)], kept: false }, 'a single deletion goes through');
  assert.deepEqual(guardRuns(undefined, []), { runs: [], kept: false });
  assert.deepEqual(guardRuns([run(1)], [run(1), run(5)]).runs.length, 2);
  assert.deepEqual(guardRuns(four, [], { force: true }), { runs: [], kept: false }, 'a manual full check trusts TMTAS');
});

// update.mjs end to end, TMTAS + Discord mocked (no WR refresh: WR_PER_RUN=0, no recent WRs)
function updateWorkspace(tas, lb) {
  const dir = workspace({ 'data/maps.json': allMaps.slice(0, 2), 'data/tas.json': tas, 'data/wr.json': {}, 'lb.json': lb });
  writeFileSync(join(dir, 'hook.json'), '{}');
  return dir;
}
// no saved state = the daily full sweep (not the manual --full-tas, which skips the guard)
const update = (dir, env = {}) => node(dir, [join(ROOT, 'scripts/update.mjs')], {
  WR_PER_RUN: '0', DISCORD_TAS_WEBHOOK: 'https://hook.example/x',
  MOCK_FETCH: JSON.stringify({ 'map_uid=u1': join(dir, 'lb.json'), 'hook.example': join(dir, 'hook.json') }), ...env,
});
const record = (id, t) => ({ name: 'Elliott', time_ms: t, replay_url: `https://tmtas.exchange/api/replay?id=${id}`, category_id: 1, date: 1792781330 });

test('update.mjs full sweep keeps a map\'s runs when TMTAS sends an empty list', () => {
  const dir = updateWorkspace({ u1: [run(12, 8055)] }, { records: [], categories: [] });
  const r = update(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /map #1 came back with 0 of 1 runs/);
  assert.deepEqual(json(dir, 'data/tas.json').u1.map((x) => x.id), [12]);
});

test('update.mjs: a full sweep TMTAS does not answer is not counted as done', () => {
  const dir = updateWorkspace({ u1: [run(12, 8055)] }, {});
  const r = update(dir, { MOCK_FETCH: '{}' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /TMTAS is not answering/);
  const st = json(dir, '.state/tmtas_state.json');
  assert.equal(st.lastCheck, 0);
  assert.equal(st.lastFull, 0, 'the next run tries the sweep again');
  assert.deepEqual(json(dir, 'data/tas.json').u1.map((x) => x.id), [12]);
});

// --- (c) Discord duplicates ---
test('unposted / remember track posted replay ids', () => {
  const fresh = [{ uid: 'u1', run: run(1) }, { uid: 'u1', run: run(2) }];
  assert.deepEqual(unposted(fresh, [1]), [fresh[1]]);
  assert.deepEqual(unposted(fresh, undefined), fresh);
  assert.deepEqual(remember([1, 2], [2, 3]), [1, 2, 3]);
  assert.deepEqual(remember([1, 2, 3], [4], 2), [3, 4]);
});

test('update.mjs never posts a run twice, even when tas.json was not saved', () => {
  const dir = updateWorkspace({ u1: [run(12, 9000)] }, { records: [record(12, 9000), record(13, 8000)], categories: [{ id: 1, name: 'Unrestricted' }] });
  let r = update(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Discord: 1 new TAS runs/);
  assert.deepEqual(json(dir, '.state/tmtas_state.json').posted, [13]);
  // the data commit was lost: tas.json is back to before, but the run state (Actions cache) was kept
  writeFileSync(join(dir, 'data/tas.json'), JSON.stringify({ u1: [run(12, 9000)] }));
  const st = json(dir, '.state/tmtas_state.json');
  writeFileSync(join(dir, '.state/tmtas_state.json'), JSON.stringify({ ...st, lastFull: 0 })); // next daily sweep
  r = update(dir);
  assert.match(r.stdout, /Discord: 0 new TAS runs/);
});

test('toRetry: failed Discord posts are tried again for a day, while the run is still listed', () => {
  const now = Date.now(), tas = { u1: [run(1), run(2), run(3)] };
  assert.deepEqual(toRetry({ 1: now - 1000, 2: now - 90_000_000, 9: now }, tas, now), [{ uid: 'u1', run: run(1) }]);
  assert.deepEqual(toRetry(undefined, tas, now), []);
});

test('update.mjs posts a run on the next try when Discord was down', () => {
  const dir = updateWorkspace({ u1: [run(12, 9000)] }, { records: [record(12, 9000), record(13, 8000)], categories: [{ id: 1, name: 'Unrestricted' }] });
  const state = () => json(dir, '.state/tmtas_state.json');
  let r = update(dir, { DISCORD_TAS_WEBHOOK: 'https://down.invalid/hook' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(Object.keys(state().unsent), ['13']);
  assert.equal(state().posted, undefined);
  r = update(dir); // tas.json lists run 13 already
  assert.match(r.stdout, /Discord: 0 new TAS runs, 1 to try again/);
  assert.deepEqual(state().posted, [13]);
  assert.equal(state().unsent, undefined);
  r = update(dir);
  assert.match(r.stdout, /Discord: 0 new TAS runs\n/);
});

// --- (d) checks before save / deploy ---
const good = () => ({ maps: allMaps, tas: { u1: [run(1)] }, wr: { u1: { t: 14000 } } });

test('validateData accepts good data and names each problem', () => {
  assert.deepEqual(validateData(good()), []);
  assert.match(validateData({ ...good(), maps: allMaps.slice(1) }).join(), /expected 525 maps, got 524/);
  assert.match(validateData({ ...good(), tas: { u1: [run(1, 0)] } }).join(), /bad run on u1/);
  assert.match(validateData({ ...good(), tas: { u1: [run(1, NaN)] } }).join(), /bad run on u1/);
  assert.match(validateData({ ...good(), wr: { u1: { t: -5 } } }).join(), /wr.json: bad time on u1/);
  assert.match(validateData({ ...good(), tas: { u1: [] } }).join(), /empty run list/);
  assert.match(validateData({ ...good(), tas: { nope: [run(1)] } }).join(), /unknown map nope/);
  assert.match(validateData({ ...good(), tas: {}, prevTas: { u1: [run(1)] } }).join(), /u1 lost all its runs/);
  assert.match(validateData({ ...good(), maps: [...allMaps.slice(1), allMaps[1]] }).join(), /duplicate/);
  assert.match(validateData({ maps: null, tas: null, wr: null }).join(), /maps.json.*tas.json: not an object.*wr.json: not an object/);
});

test('validate_data.mjs fails the deploy check on bad data', () => {
  const dir = workspace({ 'data/maps.json': allMaps, 'data/tas.json': { u1: [run(1, 0)] }, 'data/wr.json': {} });
  const r = node(dir, [join(ROOT, 'scripts/validate_data.mjs')]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /::error::tas.json: bad run on u1/);
});

test('validate_data.mjs --revert puts back the last commit so nothing is saved', () => {
  const dir = workspace({ 'data/maps.json': allMaps, 'data/tas.json': { u1: [run(1)], u2: [run(2)] }, 'data/wr.json': {} });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'ignore' });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'init');
  writeFileSync(join(dir, 'data/tas.json'), JSON.stringify({ u1: [run(1), run(3)] })); // u2 lost all runs
  writeFileSync(join(dir, 'data/new.json'), '{}');
  mkdirSync(join(dir, '.state'));
  writeFileSync(join(dir, '.state/tmtas_state.json'), JSON.stringify({ lastFull: 123, posted: [7] }));
  const r = node(dir, [join(ROOT, 'scripts/validate_data.mjs'), '--against', 'HEAD', '--revert']);
  assert.equal(r.status, 0, 'the data job keeps going');
  assert.match(r.stdout, /u2 lost all its runs/);
  assert.deepEqual(Object.keys(json(dir, 'data/tas.json')), ['u1', 'u2']);
  assert.equal(execFileSync('git', ['status', '--porcelain', 'data'], { cwd: dir, encoding: 'utf8' }), '');
  assert.deepEqual(json(dir, '.state/tmtas_state.json'), { lastFull: 0, posted: [7] }, 'next run is a full sweep');
  // a manual full re-check may drop a map's runs on purpose
  writeFileSync(join(dir, 'data/tas.json'), JSON.stringify({ u1: [run(1)] }));
  assert.match(node(dir, [join(ROOT, 'scripts/validate_data.mjs'), '--against', 'HEAD', '--revert', '--allow-deletions']).stdout, /data ok/);
  // good data passes untouched
  writeFileSync(join(dir, 'data/tas.json'), JSON.stringify({ u1: [run(1)], u2: [run(2), run(4)] }));
  assert.match(node(dir, [join(ROOT, 'scripts/validate_data.mjs'), '--against', 'HEAD', '--revert']).stdout, /data ok/);
  assert.equal(json(dir, 'data/tas.json').u2.length, 2);
});

// --- sudden losses ---
test('gsheet_sync keeps tags and videos when the typed columns come back empty, unless allowed', () => {
  const four = allMaps.slice(0, 4);
  const cls = Object.fromEntries(four.map((m) => [m.uid, { cut: 'Uber', rating: 'Good', forTas: null, outdated: false }]));
  const vid = four.map((m) => ({ map: m.id, url: `https://youtu.be/${m.id}`, title: '', runner: '', forTas: null, outdated: false }));
  const dir = workspace({
    'data/maps.json': four, 'data/tas.json': {}, 'data/gsheet.json': { id: 'SHEET', mapsGid: 0 }, 'data/videos.json': vid, 'data/classify.json': cls,
    'maps.csv': toCsv([['#', 'Cut', 'Rating', 'Video link', 'Video title'], ...four.map((m) => [m.id, '', '', '', ''])]),
  });
  const env = { MOCK_FETCH: JSON.stringify({ 'gid=0': join(dir, 'maps.csv') }), DISCORD_ALERT_WEBHOOK: '', DISCORD_TAS_WEBHOOK: '' };
  const r = node(dir, [join(ROOT, 'scripts/gsheet_sync.mjs')], env);
  assert.match(r.stdout, /from 4 to 0 tags/);
  assert.deepEqual(json(dir, 'data/classify.json'), cls);
  assert.deepEqual(json(dir, 'data/videos.json'), vid);
  node(dir, [join(ROOT, 'scripts/gsheet_sync.mjs')], { ...env, GSHEET_ALLOW_DROP: '1' });
  assert.deepEqual(json(dir, 'data/videos.json'), []);
});

test('validateData: a WR that disappears is a problem', () => {
  const ok = { maps: allMaps, tas: {}, prevWr: { u1: { t: 5 } } };
  assert.deepEqual(validateData({ ...ok, wr: { u1: { t: 4 } } }), []);
  assert.match(validateData({ ...ok, wr: {} })[0], /1 maps lost their WR/);
});

test('guardAlert never uses the new-TAS webhook', async () => {
  const { guardAlert } = await import('../scripts/lib/guard_alert.mjs');
  const posts = [];
  assert.equal(await guardAlert('tas-hook-only', 'a', { env: { DISCORD_TAS_WEBHOOK: 'x' }, post: async (u) => posts.push(u) }), false);
  assert.deepEqual(posts, []);
});

test('guardAlert posts once a day per problem and never pings', async () => {
  const { guardAlert } = await import('../scripts/lib/guard_alert.mjs');
  const cwd = process.cwd(), posts = [];
  process.chdir(workspace({}));
  try {
    const o = { env: { DISCORD_ALERT_WEBHOOK: 'x' }, now: 1e12, post: async (_, b) => posts.push(b) };
    assert.equal(await guardAlert('tags', 'a', o), true);
    assert.equal(await guardAlert('tags', 'a', { ...o, now: 1e12 + 6e5 }), false);
    assert.equal(await guardAlert('tags', 'a', { ...o, now: 1e12 + 9e7 }), true);
    assert.deepEqual(posts[0].allowed_mentions, { parse: [] });
  } finally { process.chdir(cwd); }
});
