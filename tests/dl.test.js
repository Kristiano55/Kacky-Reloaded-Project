import { test } from 'node:test';
import assert from 'node:assert/strict';

const maps = [
  { id: 1, file: 'https://core.trackmania.nadeo.live/maps/abc/file', tmx: 17120 },
  { id: 2, file: 'https://evil.example/x', tmx: 99 },
];
const stored = new Map();
globalThis.caches = { default: { match: async (k) => stored.get(k.url)?.clone(), put: async (k, r) => { stored.set(k.url, r); } } };
const env = { ASSETS: { fetch: async () => new Response(JSON.stringify(maps)) } };
const { onRequestGet } = await import('../functions/dl/[id].js');
const call = async (id) => {
  const waits = [];
  const res = await onRequestGet({ params: { id }, request: new globalThis.Request(`https://kacky.test/dl/${id}`), env, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return res;
};

test('dl: serves the Nadeo file named after the map, then from the edge cache', async () => {
  let asked = 0;
  globalThis.fetch = async (u) => { asked++; assert.equal(String(u), maps[0].file); return new Response('GBX'); };
  const r = await call('1');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /filename="Kacky Reloaded #1\.Map\.Gbx"/);
  assert.equal(await r.text(), 'GBX');
  const again = await call('1');
  assert.equal(await again.text(), 'GBX');
  assert.equal(asked, 1);
});

test('dl: falls back to TMX when Nadeo fails or the link is not Nadeo; 404 for unknown maps', async () => {
  stored.clear();
  globalThis.fetch = async () => new Response('', { status: 503 });
  const r = await call('1');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://trackmania.exchange/mapgbx/17120');
  const odd = await call('2');
  assert.equal(odd.headers.get('location'), 'https://trackmania.exchange/mapgbx/99');
  assert.equal((await call('999')).status, 404);
  assert.equal((await call('abc')).status, 404);
});
