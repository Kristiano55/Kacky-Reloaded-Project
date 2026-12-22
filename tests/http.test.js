import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmioGet, tmtasGet, isWrResponse, TMIO, TMTAS } from '../scripts/lib/http.mjs';

const { Response, AbortSignal } = globalThis;

// Fake fetch answering from a list of steps: a Response, or an Error to throw
const fakeFetch = (steps) => {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, opts });
    const s = steps[calls.length - 1];
    if (s instanceof Error) throw s;
    return s;
  };
  return { fetch, calls };
};
const json = (body, status = 200, headers) => new Response(JSON.stringify(body), { status, headers });
const timeout = () => Object.assign(new Error('timed out'), { name: 'TimeoutError' });
const sleeps = [];
const sleep = async (ms) => { sleeps.push(ms); };
const opts = (fetch, extra) => ({ fetch, sleep, ...extra });

test('tmioGet waits retry-after on 429, then succeeds', async () => {
  sleeps.length = 0;
  const { fetch, calls } = fakeFetch([json({}, 429, { 'retry-after': '3' }), json({ tops: [] })]);
  assert.deepEqual(await tmioGet('/x', opts(fetch)), { tops: [] });
  assert.equal(calls[0].url, TMIO + '/x');
  assert.deepEqual(sleeps, [3500]);
});

test('tmioGet never waits more than a minute, however long retry-after is', async () => {
  sleeps.length = 0;
  const { fetch } = fakeFetch([json({}, 429, { 'retry-after': '3600' }), json({ tops: [] })]);
  await tmioGet('/x', opts(fetch));
  assert.deepEqual(sleeps, [60500]);
});

test('tmioGet retries an HTML error page', async () => {
  sleeps.length = 0;
  const { fetch } = fakeFetch([new Response('<html>Bad gateway</html>', { status: 502 }), json({ ok: 1 })]);
  assert.deepEqual(await tmioGet('/x', opts(fetch)), { ok: 1 });
  assert.deepEqual(sleeps, [5000]);
});

test('tmioGet retries a 200 with an unparseable body, an error field or a non-object', async () => {
  const { fetch, calls } = fakeFetch([new Response('<html/>'), json({ error: 'nope' }), json([1]), json({ ok: 1 })]);
  assert.deepEqual(await tmioGet('/x', opts(fetch)), { ok: 1 });
  assert.equal(calls.length, 4);
});

test('tmioGet retries thrown fetch errors (timeouts) and passes a timeout signal', async () => {
  const { fetch, calls } = fakeFetch([timeout(), new TypeError('fetch failed'), json({ ok: 1 })]);
  assert.deepEqual(await tmioGet('/x', opts(fetch)), { ok: 1 });
  assert.ok(calls[0].opts.signal instanceof AbortSignal);
  assert.match(calls[0].opts.headers['User-Agent'], /KackyReloadedProject/);
});

test('tmioGet throws after all tries fail, without a final sleep', async () => {
  sleeps.length = 0;
  const { fetch, calls } = fakeFetch([timeout(), json({ error: 'x' }), new Response('', { status: 500 })]);
  await assert.rejects(tmioGet('/x', opts(fetch, { tries: 3 })), /tm\.io failed \/x/);
  assert.equal(calls.length, 3);
  assert.equal(sleeps.length, 2);
});

test('tmtasGet returns JSON on success and null on non-ok, bad JSON, throw or timeout', async () => {
  const { fetch, calls } = fakeFetch([json([{ id: 1 }])]);
  assert.deepEqual(await tmtasGet('/replays', { fetch }), [{ id: 1 }]);
  assert.equal(calls[0].url, TMTAS + '/replays');
  assert.ok(calls[0].opts.signal instanceof AbortSignal);
  assert.equal(await tmtasGet('/x', fakeFetch([json({}, 503)])), null);
  assert.equal(await tmtasGet('/x', fakeFetch([new Response('<html/>')])), null);
  assert.equal(await tmtasGet('/x', fakeFetch([new TypeError('fetch failed')])), null);
  assert.equal(await tmtasGet('/x', fakeFetch([timeout()])), null);
});

test('tmtasGet times out a hanging request', async () => {
  const fetch = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(signal.reason)));
  const keep = setTimeout(() => {}, 5000); // AbortSignal.timeout timers don't keep the process alive
  assert.equal(await tmtasGet('/x', { fetch, timeoutMs: 10 }), null);
  clearTimeout(keep);
});

test('isWrResponse needs a tops array', () => {
  assert.equal(isWrResponse({ tops: [] }), true);
  assert.equal(isWrResponse({}), false);
  assert.equal(isWrResponse(null), false);
});
