import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMaps, filterMaps, firstTases, latestRuns, clipFor, allVideos, playerSummary, runnerBoard, credit, savedPct, savedSum, topBySaved, neighbours, suggestions } from '../js/model.js';
import { videoLinks } from '../scripts/lib/tmtas.mjs';

const raw = {
  maps: [
    { id: 1, ed: 1, uid: 'u1', name: 'Kacky Reloaded #1', author: 'a1' },
    { id: 2, ed: 1, uid: 'u2', name: 'Kacky Reloaded #2', author: 'a2' },
    { id: 76, ed: 2, uid: 'u76', name: 'Kacky Reloaded #76', author: 'a3' },
  ],
  wr: { u1: { t: 14168, by: 'Arne' }, u2: { t: 9000, by: 'Zed' }, u76: { t: 20000, by: 'Arne' } },
  tas: {
    u1: [{ by: 'Vito', t: 13788, id: 10 }, { by: 'Elliott', t: 8055, id: 12 }],
    u76: [{ by: 'Elliott', t: 15000, id: 11 }],
  },
  classify: { u1: { cut: 'Noseboost', rating: 'Good' }, u76: { cut: 'Uber', rating: 'Meh', outdated: true } },
};
const maps = buildMaps(raw);
const byId = (id) => maps.find((m) => m.id === id);

test('buildMaps sorts runs, computes the gap and applies tags', () => {
  assert.deepEqual(byId(1).runs.map((r) => r.by), ['Elliott', 'Vito']);
  assert.equal(byId(1).gap, 8055 - 14168);
  assert.equal(byId(1).cut, 'Noseboost');
  assert.equal(byId(2).best, undefined);
  assert.equal(byId(2).gap, null);
});

test('buildMaps reads WRs from the raw wr object and from compact per-map w alike', () => {
  const compact = buildMaps({ ...raw, wr: undefined, maps: raw.maps.map((m) => ({ ...m, w: [raw.wr[m.uid].t, raw.wr[m.uid].by] })) });
  assert.deepEqual(compact, maps);
  const dated = buildMaps({ maps: [{ id: 3, ed: 1, uid: 'u3', w: [100, 'A', '2026-01-01'] }], wr: { u3: { t: 1, by: 'old' } } });
  assert.deepEqual(dated[0].wr, { t: 100, by: 'A', date: '2026-01-01' }, 'per-map w wins');
  assert.equal('w' in dated[0], false);
});

test('outdated tags are ignored', () => {
  assert.equal(byId(76).cut, '');
  assert.equal(byId(76).rating, '');
});

test('filterMaps: edition, search, filters and sorts', () => {
  assert.deepEqual(filterMaps(maps, { ed: 2 }).map((m) => m.id), [76]);
  assert.deepEqual(filterMaps(maps, { q: 'elliott' }).map((m) => m.id), [1, 76]);
  assert.deepEqual(filterMaps(maps, { q: '1' }).map((m) => m.id), [1]);
  assert.deepEqual(filterMaps(maps, { q: '#76' }).map((m) => m.id), [76]);
  assert.deepEqual(filterMaps(maps, { q: ' #76 ' }).map((m) => m.id), [76]); // stray spaces and capitals don't matter
  assert.deepEqual(filterMaps(maps, { q: 'ELLIOTT' }).map((m) => m.id), [1, 76]);
  assert.deepEqual(filterMaps(maps, { q: '7' }).map((m) => m.id), []);
  assert.deepEqual(filterMaps(maps, { q: '#2' }).map((m) => m.id), [2]);
  assert.deepEqual(filterMaps(buildMaps({ ...raw, tas: { u76: [{ by: 'Player1', t: 1, id: 9 }] } }), { q: '1' }).map((m) => m.id), [1, 76]);
  assert.deepEqual(filterMaps(maps, { filter: 'none' }).map((m) => m.id), [2]);
  assert.deepEqual(filterMaps(maps, { filter: 'Noseboost' }).map((m) => m.id), [1]);
  assert.deepEqual(filterMaps(maps, { sort: 'gap' }).map((m) => m.id), [1, 76, 2]);
  assert.deepEqual(filterMaps(maps, { filter: 'nonsense', sort: 'nonsense' }).map((m) => m.id), [1, 2, 76]);
});

test('filterMaps: newest and oldest TAS go by the date of the best TAS, maps without one last', () => {
  const ids = (sort, dates) => filterMaps(maps, { sort, dates }).map((m) => m.id);
  assert.deepEqual(ids('newtas', { 12: 100, 11: 200 }), [76, 1, 2]);
  assert.deepEqual(ids('oldtas', { 12: 100, 11: 200 }), [1, 76, 2]);
  assert.deepEqual(ids('newtas', { 10: 999, 12: 100, 11: 200 }), [76, 1, 2], 'a slower run does not count');
  assert.deepEqual(ids('newtas', { 12: 100, 11: 100 }), [1, 76, 2], 'same date: higher replay id is newer');
  assert.deepEqual(ids('oldtas', { 12: 100, 11: 100 }), [76, 1, 2]);
  assert.deepEqual(ids('newtas', { 12: 100 }), [76, 1, 2], 'no date yet (just found by the live check): newest');
});

test('latestRuns orders by upload date, then replay id', () => {
  assert.deepEqual(latestRuns(maps).map((x) => x.r.id), [12, 11, 10]);
  assert.deepEqual(latestRuns(maps, { dates: { 10: 999 } }).map((x) => x.r.id), [10, 12, 11]);
  assert.equal(latestRuns(maps, { n: 1 }).length, 1);
});

test('clipFor matches a video to the run it was added for', () => {
  const videos = [{ map: 1, url: 'v-old', forTas: 13.788 }, { map: 1, url: 'v-new', forTas: 8.055 }];
  assert.equal(clipFor(byId(1), byId(1).runs[0], videos).url, 'v-new');
  assert.equal(clipFor(byId(1), byId(1).runs[1], videos).url, 'v-old');
  assert.equal(clipFor(byId(76), byId(76).runs[0], videos), null);
});

test('playerSummary and runnerBoard', () => {
  const s = playerSummary(maps, 'Elliott');
  assert.equal(s.tops.length, 2);
  assert.equal(s.saved, (8055 - 14168) + (15000 - 20000));
  assert.deepEqual(s.perEdition, [{ e: 1, n: 1 }, { e: 2, n: 1 }]);
  assert.deepEqual(playerSummary(maps, 'Arne').wrs.map((m) => m.id), [1, 76]);
  assert.deepEqual(runnerBoard(maps).map((r) => r.n), ['Elliott']);
  const slow = buildMaps({ ...raw, tas: { ...raw.tas, u2: [{ by: 'Elliott', t: 9500, id: 13 }] } });
  assert.equal(playerSummary(slow, 'Elliott').saved, (8055 - 14168) + (15000 - 20000));
  assert.equal(runnerBoard(slow)[0].saved, (8055 - 14168) + (15000 - 20000));
  assert.equal(savedSum(slow), (8055 - 14168) + (15000 - 20000));
});

test('topBySaved ranks by saved % and filters by category', () => {
  const ms = [
    { id: 1, cut: '', best: { t: 75 }, wr: { t: 100 }, gap: -25 },
    { id: 2, cut: 'Uber', best: { t: 50 }, wr: { t: 100 }, gap: -50 },
    { id: 3, cut: '', best: null, wr: { t: 100 }, gap: null },
  ];
  assert.equal(savedPct(ms[0]), 0.25);
  assert.equal(savedPct(ms[2]), null);
  assert.deepEqual(topBySaved(ms).map((m) => m.id), [2, 1]);
  assert.deepEqual(topBySaved(ms, '').map((m) => m.id), [1]);
  assert.deepEqual(topBySaved(ms, 'Uber').map((m) => m.id), [2]);
});

test('runs with a TMTAS Exchange video get a clip and show up in the video list', () => {
  const ms = buildMaps({ ...raw, tas: { u1: [{ by: 'Elliott', t: 8055, id: 12, video: 'https://youtu.be/tmtas' }, { by: 'Vito', t: 13788, id: 10 }] } });
  const m1 = ms.find((m) => m.id === 1);
  assert.equal(clipFor(m1, m1.runs[0], []).url, 'https://youtu.be/tmtas');
  assert.equal(clipFor(m1, m1.runs[1], []), null);
  // a sheet video for the same run wins
  assert.equal(clipFor(m1, m1.runs[0], [{ map: 1, url: 'sheet', forTas: 8.055 }]).url, 'sheet');
  const all = allVideos(ms, [{ map: 1, url: 'https://youtu.be/tmtas' }]);
  assert.equal(all.length, 1, 'link already in the sheet is not added twice');
  const v = allVideos(ms, []);
  assert.deepEqual(v.map((x) => [x.map, x.runner, x.outdated]), [[1, 'Elliott', false]]);
});

test('allVideos shows a video once per map even when its share links differ (?si=, sheet + TMTAS)', () => {
  const ms = [{ id: 90, best: { id: 5 }, runs: [{ id: 5, by: 'Blev', t: 8306, video: 'https://youtu.be/k-Zc9GsZCH4?si=lDfk' }] }];
  const sheet = [
    { map: 90, url: 'https://youtu.be/k-Zc9GsZCH4?si=Zt5w' },
    { map: 90, url: 'https://www.youtube.com/watch?v=k-Zc9GsZCH4' },
    { map: 91, url: 'https://youtu.be/k-Zc9GsZCH4' },
  ];
  assert.deepEqual(allVideos(ms, sheet).map((v) => v.map), [90, 91]);
});

test('videoLinks reads video_link from every category of a leaderboardCategories response', () => {
  const j = {
    Vanilla: { replay_count: 0, replays: [] },
    Unrestricted: { replay_count: 3, replays: [
      { id: 5765, video_link: 'https://www.youtube.com/watch?v=gnncDCvhCXU' },
      { id: 5248, video_link: null },
      { id: 9, video_link: 'javascript:alert(1)' },
    ] },
  };
  assert.deepEqual(videoLinks(j), { 5765: 'https://www.youtube.com/watch?v=gnncDCvhCXU' });
  assert.deepEqual(videoLinks(null), {});
});

test('collab TAS credit is split between its runners', () => {
  const collab = buildMaps({ ...raw, tas: { ...raw.tas, u1: [{ by: 'Mumu_Didi, lasyopp', t: 5000, id: 99 }] } });
  const m = playerSummary(collab, 'Mumu_Didi');
  assert.equal(m.credit, 0.5);
  assert.equal(playerSummary(collab, 'lasyopp').credit, 0.5);
  assert.equal(m.runs.length, 1);
  const board = runnerBoard(collab);
  const mumu = board.find((r) => r.n === 'Mumu_Didi');
  assert.equal(mumu.count, 0.5);
  assert.equal(mumu.saved, 0.5 * Math.min(collab.find((x) => x.uid === 'u1').gap, 0));
  assert.ok(!board.some((r) => r.n.includes(',')));
  assert.equal(credit(0.5), '0.5');
  assert.equal(credit(3), '3');
});

test('neighbours: maps before and after an id, null at the ends or when missing', () => {
  const list = [{ id: 3 }, { id: 7 }, { id: 9 }];
  assert.deepEqual(neighbours(list, 7), { prev: { id: 3 }, next: { id: 9 } });
  assert.deepEqual(neighbours(list, 3), { prev: null, next: { id: 7 } });
  assert.deepEqual(neighbours(list, 9), { prev: { id: 7 }, next: null });
  assert.deepEqual(neighbours(list, 5), { prev: null, next: null });
});

test('suggestions: players by name (best TASes first), then maps by number or author', () => {
  const maps = buildMaps(raw);
  assert.deepEqual(suggestions(maps, ''), []);
  const arne = suggestions(maps, 'arn');
  assert.equal(arne[0].type, 'player');
  assert.equal(arne[0].name, 'Arne');
  assert.equal(arne[0].wr, 2);
  const byNum = suggestions(maps, '76');
  assert.ok(byNum.some((x) => x.type === 'map' && x.m.id === 76));
  assert.ok(suggestions(maps, 'a1').some((x) => x.type === 'map' && x.m.id === 1)); // author
  assert.equal(suggestions(maps, 'a', 1).length, 1);
});

test('canonicalName finds a player whatever the capitals', async () => {
  const { canonicalName } = await import('../js/model.js');
  const list = [{ runs: [{ by: 'Vito, Zed' }], wr: { by: 'Elliott' } }, { runs: [{ by: 'VITO' }] }];
  assert.equal(canonicalName(list, 'zed'), 'Zed');
  assert.equal(canonicalName(list, 'ELLIOTT'), 'Elliott');
  assert.equal(canonicalName(list, 'VITO'), 'VITO'); // an exact match wins over another spelling
  assert.equal(canonicalName(list, 'clipper', [{ runner: 'Clipper' }]), 'Clipper');
  assert.equal(canonicalName(list, 'nobody'), null);
  assert.equal(canonicalName(list, ''), null);
});

test('firstTases lists each map once, by its first upload, with undated runs last', () => {
  const ids = (dates) => firstTases(maps, dates).map((x) => [x.m.id, x.r.id, x.at]);
  assert.deepEqual(ids({ 10: 100, 11: 200, 12: 300 }), [[1, 10, 100], [76, 11, 200]]);
  assert.deepEqual(ids({ 11: 200 }), [[76, 11, 200], [1, 10, Infinity]]);
});
