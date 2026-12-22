// The decisions scripts/update.mjs makes: new uploads, full sweep, WR queue, parsing API answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  replayId, parseLeaderboard, isFullSweep, replaysSince, newUploads, mapsToCheck, trackMapId, wrQueue, wrEntry, campaignMaps, wrDue, runMode, keepListedDates,
} from '../scripts/lib/update.mjs';

const DAY = 86400;

test('parseLeaderboard rebuilds the replay link from its id, never keeping the address it was given', () => {
  const [run] = parseLeaderboard({ records: [{ name: 'X', time_ms: 900, replay_url: 'javascript:alert(1)?id=5' }] });
  assert.equal(run.replay, 'https://tmtas.exchange/api/replay?id=5');
});

test('parseLeaderboard turns records into runs, null when the answer has no records list', () => {
  const j = {
    categories: [{ id: 1, name: 'Unrestricted' }],
    records: [{ name: 'X', time_ms: 900, replay_url: 'https://tmtas.exchange/api/replay?id=7', category_id: 1 },
      { name: 'Y', time_ms: 950, replay_url: 'https://tmtas.exchange/api/replay?id=8', category_id: 2 }],
  };
  assert.deepEqual(parseLeaderboard(j), [
    { by: 'X', t: 900, replay: 'https://tmtas.exchange/api/replay?id=7', id: 7, cat: 'Unrestricted' },
    { by: 'Y', t: 950, replay: 'https://tmtas.exchange/api/replay?id=8', id: 8, cat: '' },
  ]);
  assert.deepEqual(parseLeaderboard({ records: [] }), []);
  assert.equal(parseLeaderboard(null), null);
  assert.equal(parseLeaderboard({ error: 'x' }), null);
  assert.equal(replayId('https://tmtas.exchange/api/replay?id=42'), 42);
});

test('isFullSweep: on request, once a day, on the first run, before video links', () => {
  const now = 10 * DAY;
  const ok = { lastCheck: now - 1800, lastFull: now - 3600, videos: 1 };
  assert.equal(isFullSweep(ok, now), false);
  assert.equal(isFullSweep(ok, now, true), true);
  assert.equal(isFullSweep({ ...ok, lastFull: now - DAY - 1 }, now), true);
  assert.equal(isFullSweep({ ...ok, lastCheck: 0 }, now), true);
  assert.equal(isFullSweep({ ...ok, videos: undefined }, now), true);
  assert.equal(isFullSweep({ lastCheck: 0, tracks: {} }, now), true);
});

test('new uploads: look 2 days back, skip runs already saved, map only Kacky tracks', () => {
  assert.equal(replaysSince(10 * DAY), 8 * DAY);
  const tas = { u1: [{ id: 7 }], u2: [{ id: 8 }] };
  const recent = [{ id: 7, track_id: 'a' }, { id: 9, track_id: 'a' }, { id: 10, track_id: 'b' }, { id: 11, track_id: 'c' }, { id: 12, track_id: 'a' }];
  const fresh = newUploads(recent, tas);
  assert.deepEqual(fresh.map((r) => r.id), [9, 10, 11, 12]);
  assert.deepEqual(mapsToCheck(fresh, { a: 3, b: 0 }), [3]); // b: not a Kacky map, c: unknown
  assert.deepEqual(newUploads(null, tas), []);
});

test('trackMapId matches by uid first, then by "#N" in the name', () => {
  const byId = { 12: { id: 12 }, 120: { id: 120 } };
  const byUid = { U: { id: 120 } };
  assert.equal(trackMapId({ uid: 'U', track_name: 'Kacky Reloaded #12' }, byUid, byId), 120);
  assert.equal(trackMapId({ uid: 'x', track_name: 'Kacky Reloaded #12 [v2]' }, byUid, byId), 12);
  assert.equal(trackMapId({ uid: 'x', track_name: 'Kacky Reloaded #1234' }, byUid, byId), undefined);
  assert.equal(trackMapId({ uid: 'x', track_name: 'Something else' }, byUid, byId), undefined);
});

test('wrQueue: recently changed WRs every run, then the longest-unchecked maps', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  const maps = ['a', 'b', 'c', 'd', 'e'].map((uid, i) => ({ id: i + 1, uid }));
  const wr = { a: { date: '2026-01-01' }, b: { date: '2026-12-01' }, c: { date: '2025-05-05' } };
  const checked = { a: 300, c: 100, d: 200 }; // e never checked
  const { hot, queue } = wrQueue(maps, wr, checked, { now, perRun: 2 });
  assert.deepEqual(hot.map((m) => m.uid), ['b']);
  assert.deepEqual(queue.map((m) => m.uid), ['b', 'e', 'c']);
  assert.deepEqual(wrQueue(maps, wr, checked, { now, perRun: 0 }).queue.map((m) => m.uid), ['b']);
});

test('wrEntry and campaignMaps shape what is saved', () => {
  assert.deepEqual(wrEntry({ time: 9000, player: { name: 'Zed' }, timestamp: '2026-01-01T10:00:00Z' }), { t: 9000, by: 'Zed', date: '2026-01-01' });
  assert.equal(wrEntry(undefined), undefined);
  const c = { leaderboarduid: 'L', playlist: [{ mapUid: 'u', name: '$f00Kacky $oReloaded #26', authorplayer: { name: 'A' }, authorScore: 1, thumbnailUrl: 't', fileUrl: 'f', exchangeid: 5 }, { mapUid: 'v', name: 'x', authorScore: 2 }] };
  const [m, n] = campaignMaps(c, 2, 2, 99);
  assert.deepEqual(m, { id: 101, ed: 2, part: 2, uid: 'u', name: 'Kacky Reloaded #26', author: 'A', at: 1, lb: 'L', campaign: 99, thumb: 't', file: 'f', tmx: 5 });
  assert.equal(n.id, 102);
  assert.equal(n.author, '');
  assert.equal(n.tmx, 0);
});

test('a record with a missing or broken replay link is skipped, not fatal', () => {
  assert.equal(replayId(undefined), 0);
  assert.equal(replayId('not a url'), 0);
  assert.equal(replayId('https://tmtas.exchange/api/replay'), 0);
  const j = { records: [
    { name: 'A', time_ms: 5000, replay_url: 'https://tmtas.exchange/api/replay?id=7' },
    { name: 'B', time_ms: 6000 },
    { name: 'C', time_ms: null, replay_url: 'https://tmtas.exchange/api/replay?id=8' },
  ] };
  assert.deepEqual(parseLeaderboard(j).map((r) => r.id), [7]);
});

test('trackMapId reads map numbers through Trackmania colour codes', () => {
  const byId = { 177: { id: 177 } };
  assert.equal(trackMapId({ uid: 'x', track_name: '$o$i$aa0Kack$05ay Re$09alo$6a0ad$aa0ed $4f0#177' }, {}, byId), 177);
});

test('wrDue: due when never swept or the gap has elapsed', () => {
  const MIN = 60_000;
  assert.equal(wrDue(undefined, 1000), true);
  assert.equal(wrDue(0, 1000), true);
  assert.equal(wrDue(1000, 1000 + 10 * MIN), false);
  assert.equal(wrDue(1000, 1000 + 25 * MIN), true);
  assert.equal(wrDue(1000, 1000 + 10 * MIN, 5), true);
});

test('runMode reads --tas-only / --wr-only, both by default', () => {
  assert.deepEqual(runMode(['node', 'u.mjs']), { tas: true, wr: true });
  assert.deepEqual(runMode(['node', 'u.mjs', '--tas-only']), { tas: true, wr: false });
  assert.deepEqual(runMode(['node', 'u.mjs', '--wr-only', '--maps']), { tas: false, wr: true });
});

test('keepListedDates drops upload dates of replays the site does not list', () => {
  const dates = { 1: 100, 2: 200, 999: 300 };
  const tas = { uidA: [{ id: 1, t: 5 }], uidB: [{ id: 2, t: 6 }] };
  assert.deepEqual(keepListedDates(dates, tas), { 1: 100, 2: 200 });
  assert.deepEqual(keepListedDates({}, tas), {});
});
