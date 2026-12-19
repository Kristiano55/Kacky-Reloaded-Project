// data/site.json drops fields the page never reads; the page must still build the same maps from it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteData } from '../scripts/lib/site.mjs';
import { buildMaps, replayUrl } from '../js/model.js';

const maps = [
  { id: 1, ed: 1, part: 1, uid: 'u1', name: 'Kacky Reloaded #1', author: 'a', at: 1000, lb: 'L', campaign: 9, thumb: 'https://img/1.jpg', file: 'https://f/1', tmx: 5 },
  { id: 2, ed: 1, part: 1, uid: 'u2', name: 'Kacky Reloaded #2 [v2]', author: 'b', at: 2000, lb: 'L', campaign: 9, thumb: 'https://img/2.jpg', file: 'https://f/2', tmx: 0 },
];
const tas = { u1: [{ by: 'X', t: 900, id: 7, replay: replayUrl(7), cat: 'Unrestricted' }, { by: 'Y', t: 950, id: 8, replay: 'https://other/8', cat: '' }] };
const classify = { u1: { cut: 'Uber', rating: 'Good', forTas: 0.9, outdated: false }, u2: { cut: 'Uber', rating: '', forTas: 1, outdated: true } };
const videos = [{ map: 1, url: 'https://youtu.be/a', title: '', runner: 'X', forTas: 0.9, outdated: false }];
const dates = { 7: 100, 8: 200, 99: 300 };

test('siteData puts each WR on its map as w: [t, by, date] and drops the top-level wr', () => {
  const wr = { u1: { t: 1100, by: 'W', date: '2026-01-02' }, u2: { t: 0, by: 'none' } };
  const s = siteData({ maps, wr, tas }, () => false);
  assert.deepEqual(s.maps[0].w, [1100, 'W', '2026-01-02']);
  assert.equal('w' in s.maps[1], false, 'no WR time: no w');
  assert.equal('wr' in s, false);
  const built = buildMaps(s);
  assert.deepEqual(built[0].wr, { t: 1100, by: 'W', date: '2026-01-02' });
  assert.equal(built[1].wr, undefined);
  assert.equal('w' in built[0], false, 'the compact field is not left on the map');
  assert.deepEqual(buildMaps({ maps: [{ ...maps[0], w: [5, 'Q'] }] })[0].wr, { t: 5, by: 'Q' }, 'date is optional');
});

test('siteData drops unused fields', () => {
  const s = siteData({ maps, wr: {}, tas, classify, videos, dates, updated: 'now' }, (id) => id === 1);
  assert.deepEqual(s.maps[0], { id: 1, ed: 1, uid: 'u1', author: 'a', at: 1000, campaign: 9, ts: 1, tmx: 5 });
  assert.deepEqual(s.maps[1], { id: 2, ed: 1, uid: 'u2', name: 'Kacky Reloaded #2 [v2]', author: 'b', at: 2000, campaign: 9, thumb: 'https://img/2.jpg', file: 'https://f/2' });
  assert.equal(s.tas.u1[0].replay, undefined);
  assert.equal(s.tas.u1[1].replay, 'https://other/8');
  assert.deepEqual(s.classify, { u1: { cut: 'Uber', rating: 'Good' } });
  assert.deepEqual(s.videos, [{ map: 1, url: 'https://youtu.be/a', runner: 'X', forTas: 0.9 }]);
  assert.deepEqual(s.dates, { 7: 100, 8: 200 });
  assert.equal(s.updated, 'now');
});

// What the page reads from each built map; everything else may be dropped.
const shown = (m) => ({
  id: m.id, ed: m.ed, uid: m.uid, name: m.name, author: m.author, at: m.at, campaign: m.campaign,
  img: m.ts ? `thumbs/${m.id}.webp` : m.thumb, download: m.tmx || m.file,
  wr: m.wr, runs: m.runs, best: m.best, gap: m.gap, cut: m.cut, rating: m.rating,
});

test('the page builds the same maps from site.json as from the raw files', () => {
  const rd = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
  const raw = { maps: rd('maps.json'), wr: rd('wr.json'), tas: rd('tas.json'), classify: rd('classify.json'), videos: rd('videos.json'), dates: rd('tas_dates.json') };
  const hasThumb = (id) => id % 2 === 0; // both cases: local WebP and remote thumbnail
  const before = buildMaps(raw).map((m) => shown({ ...m, ts: hasThumb(m.id) ? 1 : 0 }));
  const site = siteData(raw, hasThumb);
  assert.deepEqual(buildMaps(site).map(shown), before);
  for (const m of buildMaps(raw)) for (const r of m.runs) assert.equal(site.dates[r.id], raw.dates[r.id]);
});

test('the content security policy allows every video host the page embeds and every map image host', async () => {
  const { embed } = await import('../js/embed.js');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const dir = (name) => csp.match(new RegExp(`(?:^|; )${name} ([^;]+)`))[1].split(' ');
  const samples = ['https://youtu.be/abc', 'https://clips.twitch.tv/Clip', 'https://www.twitch.tv/videos/123',
    'https://medal.tv/games/trackmania/clips/abc', 'https://streamable.com/abc'];
  for (const u of samples) assert.ok(dir('frame-src').includes(new URL(embed(u, 'x').src).origin), `frame-src misses ${u}`);
  assert.ok(dir('img-src').includes(new URL(embed('https://youtu.be/abc').thumb).origin));
  const maps = JSON.parse(readFileSync(new URL('../data/maps.json', import.meta.url), 'utf8'));
  for (const o of new Set(maps.filter((m) => m.thumb).map((m) => new URL(m.thumb).origin))) assert.ok(dir('img-src').includes(o), `img-src misses ${o}`);
  assert.ok(dir('script-src').every((s) => !/unsafe/.test(s)), 'no inline or eval scripts');
});
