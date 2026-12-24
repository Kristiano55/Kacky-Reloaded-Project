import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { likelyCauses, latestFailedRun, refreshCandidates, dataJobDone, staleness, liveLag, decide, alertBody, issueBody, LABEL } from '../scripts/lib/stale.mjs';
import { run, sourceTimes } from '../scripts/stale_check.mjs';

const now = Date.parse('2026-12-11T12:00:00Z');
const hAgo = (h) => new Date(now - h * 3600e3).toISOString();
const repo = 'me/kacky';

test('staleness: only failures count, a quiet day without new records does not', () => {
  assert.deepEqual(staleness({ lastRefresh: hAgo(5.9), lastData: hAgo(23), now }), { stale: false, reasons: [] });
  assert.deepEqual(staleness({ lastRefresh: hAgo(1), lastData: hAgo(240), now }), { stale: false, reasons: [] });
  const r = staleness({ lastRefresh: hAgo(7), lastData: hAgo(1), now });
  assert.equal(r.stale, true);
  assert.match(r.reasons[0], /refresh finished 7 h ago/);
  const m = staleness({ lastRefresh: null, lastData: undefined, now });
  assert.equal(m.reasons.length, 2);
  assert.match(m.reasons.join(' '), /No successful data refresh.*updated\.json is missing/);
});

test('staleness: a source that stopped answering is a failure even when the update runs pass', () => {
  const ok = { lastRefresh: hAgo(0.1), lastData: hAgo(1), now };
  assert.equal(staleness({ ...ok, lastTas: hAgo(5), lastWr: hAgo(5) }).stale, false);
  assert.match(staleness({ ...ok, lastTas: hAgo(8) }).reasons.join(), /TMTAS Exchange last answered 8 h ago/);
  assert.match(staleness({ ...ok, lastWr: hAgo(9) }).reasons.join(), /Trackmania\.io last answered 9 h ago/);
  assert.equal(staleness({ ...ok, lastTas: null, lastWr: null }).stale, false, 'unknown (no saved state) is no alarm');
});

test('sourceTimes reads the run state of both jobs; missing files are unknown', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'stale-src-'));
  const tas = join(dir, 'tmtas_state.json'), wr = join(dir, 'wr_checked.json');
  assert.deepEqual(await sourceTimes({ tas, wr }), { lastTas: null, lastWr: null });
  await writeFile(tas, JSON.stringify({ lastCheck: 1700000000 }));
  await writeFile(wr, JSON.stringify({ a: 1700000001000, b: 1700000002000, c: 0 }));
  assert.deepEqual(await sourceTimes({ tas, wr }), { lastTas: '2023-11-14T22:13:20.000Z', lastWr: '2023-11-14T22:13:22.000Z' });
});

test('refreshCandidates keeps finished non-push runs (failed ones too: a late deploy failure can follow a good data job), newest first; dataJobDone reads the data job', () => {
  const runs = [
    { id: 1, status: 'completed', conclusion: 'success', event: 'schedule', updated_at: hAgo(3) },
    { id: 2, status: 'completed', conclusion: 'success', event: 'push', updated_at: hAgo(1) },
    { id: 3, status: 'completed', conclusion: 'failure', event: 'workflow_dispatch', updated_at: hAgo(1) },
    { id: 4, status: 'completed', conclusion: 'success', event: 'workflow_dispatch', updated_at: hAgo(2) },
    { id: 5, status: 'in_progress', conclusion: null, event: 'schedule', updated_at: hAgo(0) },
    { id: 6, status: 'completed', conclusion: 'cancelled', event: 'schedule', updated_at: hAgo(0.5) },
  ];
  assert.deepEqual(refreshCandidates(runs).map((r) => r.id), [3, 4, 1]);
  assert.equal(dataJobDone([{ name: 'gate', conclusion: 'success' }, { name: 'data', conclusion: 'skipped', completed_at: 'x' }]), null);
  assert.equal(dataJobDone([{ name: 'data', conclusion: 'success', completed_at: 'T' }]), 'T');
  assert.equal(dataJobDone([{ name: 'tas', conclusion: 'success', completed_at: 'U' }]), 'U');
});

test('decide: open once, stay quiet while open, close when fresh', () => {
  assert.equal(decide({ stale: true, openIssue: null }), 'open');
  assert.equal(decide({ stale: true, openIssue: { number: 1 } }), 'none');
  assert.equal(decide({ stale: false, openIssue: { number: 1 } }), 'close');
  assert.equal(decide({ stale: false, openIssue: undefined }), 'none');
});

test('alertBody and issueBody: reasons, Actions link, no pings', () => {
  const b = alertBody(['a @everyone'], { repo });
  assert.deepEqual(b.allowed_mentions, { parse: [] });
  assert.match(b.content, /stale[\s\S]*- a @everyone[\s\S]*github\.com\/me\/kacky\/actions\/workflows\/update\.yml/);
  assert.ok(b.content.length < 2000);
  assert.match(issueBody(['x'], { repo }), /- x[\s\S]*actions\/workflows\/update\.yml/);
});

// fake GitHub API: records calls, answers by path
function fakeGh({ runs = [], jobs = {}, issues = [], commit = null }) {
  const calls = [];
  const f = async (url, opt) => {
    const path = url.replace(`https://api.github.com/repos/${repo}`, '');
    calls.push(`${opt.method} ${path}`);
    const ok = (body, status = 200) => ({ ok: true, status, json: async () => body });
    if (path.startsWith('/actions/workflows/')) return ok({ workflow_runs: runs });
    const j = path.match(/^\/actions\/runs\/(\d+)\/jobs/);
    if (j) return ok({ jobs: jobs[j[1]] || [] });
    if (path.startsWith('/issues?')) return ok(issues);
    if (path === '/labels') return { ok: false, status: 422 };
    if (path === '/issues') return ok({ number: 7 }, 201);
    if (path === '/commits/main' && commit) return ok(commit);
    return ok({});
  };
  return { f, calls };
}

async function check(gh, { at = hAgo(1), hook = 'https://secret-hook', tasHook = '', sheetHook = '' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'stale-'));
  const dataFile = join(dir, 'updated.json');
  await writeFile(dataFile, JSON.stringify({ at }));
  const posts = [], sheets = [], logs = [], log = console.log;
  console.log = (m) => logs.push(m);
  try {
    const action = await run({ env: { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: repo, DISCORD_ALERT_WEBHOOK: hook, DISCORD_TAS_WEBHOOK: tasHook, SHEET_WEBHOOK: sheetHook }, fetch: gh.f, now, dataFile, post: async (url, body) => posts.push({ url, body }), sheet: async (url, body) => sheets.push({ url, body }) });
    return { action, posts, sheets, logs: logs.join('\n') };
  } finally { console.log = log; }
}

const okRun = (id, h) => ({ id, status: 'completed', conclusion: 'success', event: 'schedule', updated_at: hAgo(h) });
const dataJob = (h) => [{ name: 'data', conclusion: 'success', completed_at: hAgo(h) }];

test('run: stale with no open issue opens one and posts once, without logging the webhook', async () => {
  const gh = fakeGh({ runs: [okRun(2, 1), okRun(1, 8)], jobs: { 2: [{ name: 'data', conclusion: 'skipped' }], 1: dataJob(8) } });
  const r = await check(gh);
  assert.equal(r.action, 'open');
  assert.ok(gh.calls.includes('GET /actions/runs/2/jobs') && gh.calls.includes('POST /labels') && gh.calls.includes('POST /issues'));
  assert.equal(r.posts.length, 1);
  assert.equal(r.posts[0].url, 'https://secret-hook');
  assert.doesNotMatch(r.logs, /secret-hook/);
});

test('run: stale with an open issue does nothing; fresh with an open issue comments and closes', async () => {
  const stale = fakeGh({ runs: [okRun(1, 8)], jobs: { 1: dataJob(8) }, issues: [{ number: 3 }] });
  const a = await check(stale);
  assert.equal(a.action, 'none');
  assert.equal(a.posts.length, 0);
  assert.ok(!stale.calls.some((c) => c.startsWith('POST') || c.startsWith('PATCH')));

  const fresh = fakeGh({ runs: [okRun(1, 1)], jobs: { 1: dataJob(1) }, issues: [{ number: 3 }] });
  const b = await check(fresh);
  assert.equal(b.action, 'close');
  assert.ok(fresh.calls.includes('POST /issues/3/comments') && fresh.calls.includes('PATCH /issues/3'));
  assert.equal(b.posts.length, 0);
});

test('run: API failure skips quietly; no webhook means no post', async () => {
  const r = await check({ f: async () => ({ ok: false, status: 500 }), calls: [] });
  assert.equal(r.action, 'error');
  const n = await check(fakeGh({}), { hook: '' });
  assert.equal(n.action, 'open');
  assert.equal(n.posts.length, 0);
  assert.match(n.logs, /no Discord webhook/);
  assert.equal(LABEL, 'stale-data');
});

test('run: the stale alert never goes to the new-TAS webhook', async () => {
  const r = await check(fakeGh({}), { hook: '', tasHook: 'https://tas-hook' });
  assert.equal(r.action, 'open');
  assert.deepEqual(r.posts, []);
});

test('run: with SHEET_WEBHOOK the alert and the recovery are also logged on the sheet', async () => {
  const a = await check(fakeGh({ runs: [okRun(1, 8)], jobs: { 1: dataJob(8) } }), { sheetHook: 'https://sheet-hook' });
  assert.equal(a.action, 'open');
  assert.equal(a.sheets.length, 1);
  assert.equal(a.sheets[0].url, 'https://sheet-hook');
  assert.deepEqual([a.sheets[0].body.type, a.sheets[0].body.kind], ['alert', 'Stale data']);
  assert.match(a.sheets[0].body.details, /refresh finished 8 h ago/);
  const b = await check(fakeGh({ runs: [okRun(1, 1)], jobs: { 1: dataJob(1) }, issues: [{ number: 3 }] }), { sheetHook: 'https://sheet-hook' });
  assert.equal(b.action, 'close');
  assert.equal(b.sheets[0].body.kind, 'Recovered');
  const c = await check(fakeGh({ runs: [okRun(1, 8)], jobs: { 1: dataJob(8) } }));
  assert.equal(c.sheets.length, 0);
});

test('likelyCauses: Worker, sheet watchdog, upstream (with failed run link); in issue and Discord bodies', () => {
  const c = likelyCauses({ failedRun: 'https://x/run/9' });
  assert.equal(c.length, 3);
  assert.match(c[0], /kacky-cron[\s\S]*worker\/README\.md/);
  assert.match(c[1], /Kacky > Status/);
  assert.match(c[2], /TMTAS[\s\S]*https:\/\/x\/run\/9/);
  assert.doesNotMatch(likelyCauses()[2], /undefined/);
  const runs = [
    { id: 1, status: 'completed', conclusion: 'failure', event: 'schedule', updated_at: hAgo(3), html_url: 'old' },
    { id: 2, status: 'completed', conclusion: 'failure', event: 'schedule', updated_at: hAgo(1), html_url: 'new' },
    { id: 3, status: 'completed', conclusion: 'success', event: 'schedule', updated_at: hAgo(0.5), html_url: 'ok' },
  ];
  assert.equal(latestFailedRun(runs), 'new');
  assert.equal(latestFailedRun([]), null);
  assert.match(issueBody(['x'], { repo, failedRun: 'https://x/run/9' }), /Likely causes:\n1\. [\s\S]*3\. TMTAS[\s\S]*run\/9/);
  assert.match(alertBody(['x'], { repo }).content, /<https:\/\/github\.com\/Kristiano55\/Kacky-Reloaded-Project\/blob\/main\/worker\/README\.md>/);
});

test('liveLag: alerts only when the live site is behind main for long enough', () => {
  const t0 = Date.parse('2026-12-19T12:00:00Z');
  const head = { sha: 'abcdef1234567890', at: '2026-12-19T11:00:00Z' };
  assert.match(liveLag({ live: { sha: '11112222' }, head, now: t0 }), /still serves commit 11112222, 60 min after main moved to abcdef12/);
  assert.equal(liveLag({ live: { sha: 'abcdef12' }, head, now: t0 }), null, 'up to date');
  assert.equal(liveLag({ live: { sha: '11112222' }, head, now: Date.parse('2026-12-19T11:20:00Z') }), null, 'build may still be running');
  assert.equal(liveLag({ live: null, head, now: t0 }), null, 'unreadable: unknown, no alert');
  assert.equal(liveLag({ live: { v: 'x' }, head, now: t0 }), null, 'older build without sha');
});

test('run: a live site stuck on an old commit opens an alert even when data is fresh', async () => {
  const gh = fakeGh({ runs: [okRun(1, 1)], jobs: { 1: dataJob(1) } });
  const dir = await mkdtemp(join(tmpdir(), 'stale-'));
  const dataFile = join(dir, 'updated.json');
  await writeFile(dataFile, JSON.stringify({ at: hAgo(1) }));
  const posts = [], log = console.log;
  console.log = () => {};
  try {
    const action = await run({ env: { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: repo, DISCORD_ALERT_WEBHOOK: 'h' }, fetch: gh.f, now, dataFile,
      post: async (url, body) => posts.push(body), sheet: async () => {},
      live: async () => ({ sha: '11112222' }), head: () => ({ sha: 'abcdef1234', at: hAgo(2) }) });
    assert.equal(action, 'open');
    assert.match(JSON.stringify(posts[0]), /still serves commit 11112222/);
  } finally { console.log = log; }
});

test('run: compares the live site with main as it is now, not the (maybe long-queued) checkout', async () => {
  // 2026-12-20: a dispatched check sat queued 23 min; its GITHUB_SHA was older than what pages.dev served -> false alarm
  const commit = { sha: 'ee41d5de5441', commit: { committer: { date: hAgo(0.2) } } };
  const gh = fakeGh({ runs: [okRun(1, 1)], jobs: { 1: dataJob(1) }, commit });
  const dir = await mkdtemp(join(tmpdir(), 'stale-'));
  const dataFile = join(dir, 'updated.json');
  await writeFile(dataFile, JSON.stringify({ at: hAgo(1) }));
  const log = console.log;
  console.log = () => {};
  try {
    const action = await run({ env: { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: repo, GITHUB_SHA: 'a0dea951aaaa' }, fetch: gh.f, now, dataFile,
      post: async () => {}, sheet: async () => {}, live: async () => ({ sha: 'ee41d5de' }) });
    assert.equal(action, 'none');
    assert.ok(gh.calls.includes('GET /commits/main'));
  } finally { console.log = log; }
});
