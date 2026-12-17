import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteLabel, autoplaySrc, hostLabel } from '../js/embed.js';

test('siteLabel names the embed host', () => {
  assert.equal(siteLabel('https://clips.twitch.tv/embed?clip=x&parent=a'), 'Twitch clip');
  assert.equal(siteLabel('https://player.twitch.tv/?video=1'), 'Twitch clip');
  assert.equal(siteLabel('https://medal.tv/games/tm/clip/x?autoplay=0'), 'Medal clip');
  assert.equal(siteLabel('https://streamable.com/e/abc'), 'Streamable');
  assert.equal(siteLabel('https://www.youtube-nocookie.com/embed/x'), 'YouTube');
  assert.equal(siteLabel('nope'), 'Video');
});

test('autoplaySrc turns autoplay on per host', () => {
  assert.equal(autoplaySrc('https://player.twitch.tv/?video=1&parent=a&autoplay=false'), 'https://player.twitch.tv/?video=1&parent=a&autoplay=true');
  assert.equal(autoplaySrc('https://medal.tv/games/tm/clip/x?autoplay=0&muted=0'), 'https://medal.tv/games/tm/clip/x?autoplay=1&muted=0');
  assert.equal(autoplaySrc('https://www.youtube-nocookie.com/embed/x?start=5'), 'https://www.youtube-nocookie.com/embed/x?start=5&autoplay=1');
  assert.equal(autoplaySrc('https://streamable.com/e/abc'), 'https://streamable.com/e/abc?autoplay=1');
});

test('hostLabel strips www', () => {
  assert.equal(hostLabel('https://www.example.com/v'), 'example.com');
  assert.equal(hostLabel('bad'), '');
});
