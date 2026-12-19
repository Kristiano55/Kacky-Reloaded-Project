import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedPage } from '../scripts/gh_moved.mjs';
import { SITE_URL } from '../scripts/lib/site_url.mjs';

test('GitHub Pages moved notice forwards to the same page on the main site', () => {
  const html = movedPage();
  assert.match(html, /We <span>moved<\/span>/);
  assert.ok(html.includes(`${JSON.stringify(SITE_URL)} + '/' + rest + location.search + location.hash`));
  assert.ok(html.includes('"/Kacky-Reloaded-Project/"'));
});
