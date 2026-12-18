import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workflowsFor, run } from '../worker/index.mjs';

const at = (iso) => Date.parse(iso);

test('worker: update.yml every firing, stale.yml only at :10', () => {
  assert.deepEqual(workflowsFor(at('2026-12-18T21:20:00Z')), ['update.yml']);
  assert.deepEqual(workflowsFor(at('2026-12-18T21:10:00Z')), ['update.yml', 'stale.yml']);
});

test('worker: dispatches with token, ref and repo; fails loudly on errors', async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 204 }); };
  const env = { GH_TOKEN: 't0k', REPO: 'me/repo', REF: 'main' };
  assert.equal(await run(env, at('2026-12-18T21:10:00Z'), ok), 2);
  assert.equal(calls[0].url, 'https://api.github.com/repos/me/repo/actions/workflows/update.yml/dispatches');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer t0k');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main' });
  assert.ok(calls[0].init.headers['User-Agent']);

  const bad = async () => new Response('Bad credentials', { status: 401 });
  await assert.rejects(run(env, at('2026-12-18T21:20:00Z'), bad), /update\.yml: GitHub answered 401 Bad credentials/);
  await assert.rejects(run({}, 0, ok), /GH_TOKEN/);
});
