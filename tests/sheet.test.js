import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRows, runsEvent, alertEvent, refreshEvent, postSheet, waitForLive } from '../scripts/lib/sheet.mjs';
import { SITE } from '../scripts/lib/discord.mjs';
import { feedVersion } from '../scripts/lib/csv.mjs';

const maps = [{ id: 76, ed: 2, uid: 'u1' }];
const r = (id, t, extra = {}) => ({ by: 'Elliott', t, id, cat: 'Unrestricted', ...extra });

test('runRows: one row per known run with rank, gap, video and link', () => {
  const rows = runRows([{ uid: 'u1', run: r(2, 8055, { video: 'https://youtu.be/x' }) }, { uid: 'nope', run: r(9, 1) }],
    { maps, tas: { u1: [r(1, 9000), r(2, 8055)] }, wr: { u1: { t: 8435 } } });
  assert.deepEqual(rows, [[76, 'KR2', 'Elliott', '8.055', '#1 (new best TAS)', '−0.380', 'Unrestricted', 'https://youtu.be/x',
    SITE + '/m/76.html']]);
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
    assert.equal(await postSheet('https://secret-sheet', { type: 'runs' }, { fetch: async () => { throw new Error('net'); }, sleep: async () => {} }), false);
    assert.equal(await postSheet('', { type: 'runs' }), false);
    assert.equal(await postSheet('https://secret-sheet', null, { fetch: f('{"ok":true}') }), false);
    assert.doesNotMatch(logs.join('\n'), /secret-sheet/);
  } finally { console.log = log; }
});

test('postSheet: retries once on network error, 5xx or busy; not on other errors', async () => {
  const log = console.log;
  const logs = [];
  console.log = (m) => logs.push(m);
  try {
    const seq = (...answers) => {
      const calls = [];
      const fetch = async (url) => {
        calls.push(url);
        const a = answers[calls.length - 1];
        if (a instanceof Error) throw a;
        return { ok: a.status < 300, status: a.status, text: async () => a.text };
      };
      return { fetch, calls };
    };
    const sleeps = [];
    const sleep = async (ms) => { sleeps.push(ms); };
    const OK = { status: 200, text: '{"ok":true}' };
    const url = 'https://example.invalid/hook';

    let s = seq(new Error('net'), OK);
    assert.equal(await postSheet(url, { type: 'refresh' }, { fetch: s.fetch, sleep }), true);
    assert.equal(s.calls.length, 2);
    assert.deepEqual(sleeps, [3000]);

    s = seq({ status: 502, text: 'bad gateway' }, OK);
    assert.equal(await postSheet(url, { type: 'refresh' }, { fetch: s.fetch, sleep }), true);
    assert.equal(s.calls.length, 2);

    s = seq({ status: 200, text: '{"ok":false,"error":"busy"}' }, OK);
    assert.equal(await postSheet(url, { type: 'runs' }, { fetch: s.fetch, sleep }), true);
    assert.equal(s.calls.length, 2);

    s = seq({ status: 503, text: '' }, { status: 503, text: '' }, OK);
    assert.equal(await postSheet(url, { type: 'runs' }, { fetch: s.fetch, sleep }), false, 'only one retry');
    assert.equal(s.calls.length, 2);

    s = seq({ status: 200, text: '{"ok":false,"error":"unknown type"}' }, OK);
    assert.equal(await postSheet(url, { type: 'x' }, { fetch: s.fetch, sleep }), false);
    assert.equal(s.calls.length, 1, 'no retry on a real error');

    s = seq({ status: 404, text: 'not found' }, OK);
    assert.equal(await postSheet(url, { type: 'x' }, { fetch: s.fetch, sleep }), false);
    assert.equal(s.calls.length, 1);
    assert.doesNotMatch(logs.join('\n'), /example\.invalid/);
  } finally { console.log = log; }
});

test('feedVersion: short stable content hash of both feeds', () => {
  const v = feedVersion('a,b\n1,2\n', 'x\n');
  assert.match(v, /^[0-9a-f]{10}$/);
  assert.equal(feedVersion('a,b\n1,2\n', 'x\n'), v);
  assert.notEqual(feedVersion('a,b\n1,3\n', 'x\n'), v);
  assert.notEqual(feedVersion('a,b\n1,2\n', 'y\n'), v);
  assert.notEqual(feedVersion('ab', 'c'), feedVersion('a', 'bc'), 'feeds are kept apart');
});

test('sheet/webhook.gs SITE matches scripts/lib/site_url.mjs', async () => {
  const { readFile } = await import('node:fs/promises');
  const gs = await readFile(new URL('../sheet/webhook.gs', import.meta.url), 'utf8');
  assert.equal(gs.match(/^var SITE = '([^']+)'/m)?.[1], SITE);
});

test('waitForLive waits until the live site serves the new feed version', async () => {
  const answers = [null, { v: 'old' }, { v: 'new' }];
  let n = 0, slept = 0;
  const fetch = async () => { const j = answers[Math.min(n++, answers.length - 1)]; return j ? { ok: true, json: async () => j } : { ok: false }; };
  assert.equal(await waitForLive('https://x', 'new', { fetch, sleep: async () => { slept++; } }), true);
  assert.equal(n, 3); assert.equal(slept, 2);
  n = 0;
  assert.equal(await waitForLive('https://x', 'never', { fetch, sleep: async () => {}, tries: 4 }), false);
  assert.equal(n, 4);
});

test('postSheet adds the webhook key only when one is set', async () => {
  const sent = [];
  const fetch = async (_, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, text: async () => '{"ok":true}' }; };
  await postSheet('https://x', { type: 'refresh' }, { fetch, key: 'k' });
  await postSheet('https://x', { type: 'refresh' }, { fetch, key: '' });
  assert.deepEqual(sent, [{ type: 'refresh', key: 'k' }, { type: 'refresh' }]);
});
