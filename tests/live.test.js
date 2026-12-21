// js/live.js pure helpers (the module reads matchMedia at import via store.js, so stub the globals it reads first)
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia ??= () => ({ matches: false });
globalThis.document ??= { querySelector: () => null };
globalThis.location ??= { origin: 'https://x.example', pathname: '/' };
const { versionChange, busy, check, startLive } = await import('../js/live.js');

test('versionChange remembers the first hash and reports changes', () => {
  assert.equal(versionChange(null, 'abc'), 'first');
  assert.equal(versionChange('abc', 'abc'), 'same');
  assert.equal(versionChange('abc', 'def'), 'changed');
  assert.equal(versionChange('abc', undefined), 'same'); // old version.json without "s", or a failed fetch
});

test('busy while the dialog is open or focus is in the grid', () => {
  assert.equal(busy(false, false), false);
  assert.equal(busy(true, false), true);
  assert.equal(busy(undefined, true), true);
});

test('an open tab compares with the data it loaded, and ignores a stale copy', async () => {
  const applied = [], answers = { ver: 'new', site: 'old' };
  const doc = globalThis.document, fetch0 = globalThis.fetch;
  const el = { classList: { toggle() {} }, setAttribute() {} };
  globalThis.document = { querySelector: () => null, addEventListener() {}, createElement: () => el, body: { append() {} }, visibilityState: 'visible' };
  globalThis.window ??= {};
  globalThis.fetch = async (u) => ({ ok: true, json: async () => (u.includes('version.json') ? { s: answers.ver } : { s: answers.site, maps: [] }) });
  const stop = startLive((site) => applied.push(site.s), 'old');
  try {
    await check();
    assert.deepEqual(applied, []); // site.json was still the copy the page has
    answers.site = 'new';
    await check();
    assert.deepEqual(applied, ['new']); // asked again, and applied
    await check();
    assert.deepEqual(applied, ['new']); // once
  } finally { stop(); clearTimeout(el._t); globalThis.document = doc; globalThis.fetch = fetch0; }
});
