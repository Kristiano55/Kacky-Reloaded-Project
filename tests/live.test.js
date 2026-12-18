// js/live.js pure helpers (the module reads matchMedia at import via store.js, so stub the globals it reads first)
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia ??= () => ({ matches: false });
globalThis.document ??= { querySelector: () => null };
globalThis.location ??= { origin: 'https://x.example', pathname: '/' };
const { versionChange, busy } = await import('../js/live.js');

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
