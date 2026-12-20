import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRuns, buildPayload, runEmbed, escMd, postWebhook, MAX_POSTS, SITE } from '../scripts/lib/discord.mjs';
import { replayDates, categoryDates } from '../scripts/lib/dates.mjs';

const maps = [{ id: 76, ed: 2, uid: 'u1', thumb: 'https://x/t.jpg' }];
const r = (id, t, extra = {}) => ({ by: 'Elliott', t, id, cat: 'Unrestricted', ...extra });

test('newRuns finds new replay ids and posts nothing on first run', () => {
  assert.deepEqual(newRuns({}, { u1: [r(1, 9000)] }), []);
  assert.deepEqual(newRuns({ u1: [r(1, 9000)] }, { u1: [r(2, 8000), r(1, 9000)] }), [{ uid: 'u1', run: r(2, 8000) }]);
});

test('runEmbed: title, link, colour, rank, gap, video, large image', () => {
  const e = runEmbed(maps[0], r(2, 8055, { video: 'https://youtu.be/x' }), [r(1, 9000), r(2, 8055)], { t: 8435 });
  assert.equal(e.title, 'KR2 #76');
  assert.equal(e.url, SITE + '/m/76.html');
  assert.equal(e.color, 0x5bff8a);
  assert.equal(e.image.url, 'https://x/t.jpg');
  assert.equal(e.thumbnail, undefined);
  assert.equal(e.author.name, 'New best TAS');
  assert.equal(runEmbed({ id: 5, ed: 1, author: 'a_b' }, r(1, 9000), [r(1, 9000)]).image.url,
    SITE + '/thumbs/5.webp');
  assert.equal(runEmbed({ id: 5, ed: 1, author: 'a_b' }, r(1, 9000), [r(1, 9000)]).description, 'Map by a\\_b');
  const f = Object.fromEntries(e.fields.map((x) => [x.name, x.value]));
  assert.deepEqual(Object.keys(f), ['Runner', 'Time', 'Gap to WR', 'Gap to TAS']);
  assert.equal(f.Time, '8.055');
  assert.equal(f['Gap to WR'], '−0.380');
  assert.equal(f['Gap to TAS'], '−0.945');
  const only = runEmbed(maps[0], r(1, 9000, { by: 'A, B' }), [r(1, 9000)]);
  assert.deepEqual(only.fields.map((x) => x.name), ['Runners', 'Time', 'Gap to WR']);
});

test('escMd neutralises markdown and mentions', () => {
  assert.equal(escMd('*a*_@everyone'), '\\*a\\*\\_\\@everyone');
});

test('buildPayload caps embeds, adds "+N more" and disables mentions', () => {
  const runs = Array.from({ length: 13 }, (_, i) => r(i + 1, 9000 + i));
  const p = buildPayload(runs.map((run) => ({ uid: 'u1', run })), { maps, tas: { u1: runs }, wr: {} });
  assert.equal(p.embeds.length, MAX_POSTS);
  assert.equal(p.content, '+3 more');
  assert.deepEqual(p.allowed_mentions, { parse: [] });
  assert.equal(buildPayload([{ uid: 'nope', run: r(1, 1) }], { maps, tas: {}, wr: {} }), null);
});

test('postWebhook retries once on 429 and never throws', async () => {
  const calls = [];
  const res = [{ status: 429, ok: false, json: async () => ({ retry_after: 0.01 }) }, { status: 204, ok: true }];
  assert.equal(await postWebhook('https://hook', {}, { fetch: async () => { calls.push(1); return res.shift(); }, sleep: async () => {} }), true);
  assert.equal(calls.length, 2);
  assert.equal(await postWebhook('https://hook', {}, { fetch: async () => { throw new Error('down'); } }), false);
  assert.equal(await postWebhook('', {}), false);
});

test('postWebhook logs Discord\'s error text but not the URL', async () => {
  const logs = []; const log = console.log; console.log = (m) => logs.push(m);
  try {
    const ok = await postWebhook('https://secret-hook', {}, { fetch: async () => ({ status: 404, ok: false, text: async () => '{"message": "Unknown Webhook"}' }) });
    assert.equal(ok, false);
  } finally { console.log = log; }
  assert.match(logs.join('\n'), /HTTP 404 .*Unknown Webhook/);
  assert.doesNotMatch(logs.join('\n'), /secret-hook/);
});

test('replayDates reads unix and ISO dates', () => {
  assert.deepEqual(replayDates([{ id: 1, date: 1792781330 }, { id: 2, upload_date: '2026-10-01T00:00:00Z' }, { id: 3 }]), { 1: 1792781330, 2: 1790812800 });
  assert.deepEqual(categoryDates({ A: { replays: [{ id: 5, created_at: 1792781330000 }] } }), { 5: 1792781330 });
});
