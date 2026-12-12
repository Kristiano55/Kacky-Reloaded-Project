import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRows, runsEvent, alertEvent, refreshEvent, postSheet } from '../scripts/lib/sheet.mjs';

const maps = [{ id: 76, ed: 2, uid: 'u1' }];
const r = (id, t, extra = {}) => ({ by: 'Elliott', t, id, cat: 'Unrestricted', ...extra });

test('runRows: one row per known run with rank, gap, video and link', () => {
  const rows = runRows([{ uid: 'u1', run: r(2, 8055, { video: 'https://youtu.be/x' }) }, { uid: 'nope', run: r(9, 1) }],
    { maps, tas: { u1: [r(1, 9000), r(2, 8055)] }, wr: { u1: { t: 8435 } } });
  assert.deepEqual(rows, [[76, 'KR2', 'Elliott', '8.055', '#1 (new best TAS)', '−0.380', 'Unrestricted', 'https://youtu.be/x',
    'https://kristiano55.github.io/Kacky-Reloaded-Project/m/76.html']]);
  const [slow] = runRows([{ uid: 'u1', run: r(1, 9000, { video: 'javascript:x' }) }], { maps, tas: { u1: [r(1, 9000), r(2, 8055)] }, wr: {} });
  assert.equal(slow[4], '#2');
  assert.equal(slow[5], '');
  assert.equal(slow[7], '');
});

test('event bodies', () => {
  assert.equal(runsEvent([]), null);
  assert.deepEqual(runsEvent([[1]], 'T'), { type: 'runs', at: 'T', rows: [[1]] });
  assert.deepEqual(alertEvent('Stale data', ['a.', 'b.'], 'L', 'T'), { type: 'alert', at: 'T', kind: 'Stale data', details: 'a. b.', link: 'L' });
  assert.deepEqual(refreshEvent(42, 'T'), { type: 'refresh', at: 'T', version: '42' });
});

test('postSheet: ok only on {ok:true}, never throws, never logs the URL', async () => {
  const logs = [], log = console.log;
  console.log = (m) => logs.push(m);
  try {
    const calls = [];
    const f = (text, status = 200) => async (url, opt) => { calls.push({ url, opt }); return { ok: status < 300, status, text: async () => text }; };
    assert.equal(await postSheet('https://secret-sheet', { type: 'refresh' }, { fetch: f('{"ok":true}') }), true);
    assert.equal(calls[0].opt.method, 'POST');
    assert.equal(JSON.parse(calls[0].opt.body).type, 'refresh');
    assert.equal(await postSheet('https://secret-sheet', { type: 'runs' }, { fetch: f('{"ok":false,"error":"x"}') }), false);
    assert.equal(await postSheet('https://secret-sheet', { type: 'runs' }, { fetch: f('<html>login</html>') }), false);
    assert.equal(await postSheet('https://secret-sheet', { type: 'runs' }, { fetch: async () => { throw new Error('net'); } }), false);
    assert.equal(await postSheet('', { type: 'runs' }), false);
    assert.equal(await postSheet('https://secret-sheet', null, { fetch: f('{"ok":true}') }), false);
    assert.doesNotMatch(logs.join('\n'), /secret-sheet/);
  } finally { console.log = log; }
});
