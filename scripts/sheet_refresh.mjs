// After a deploy: tells the Google Sheet to re-import the fresh CSV feeds now.
// Usage: node scripts/sheet_refresh.mjs [fallback version]   Env: SHEET_WEBHOOK. Always exits 0.
// Sends the feed version from data/version.json (written by build_pages) so the sheet's own
// 5-minute poll sees the same version and doesn't re-import a second time. Waits (up to ~3 min) until
// the main site serves that version; if it never does, sends nothing and the sheet's poll picks it up.
import { readFile } from 'node:fs/promises';
import { postSheet, refreshEvent, waitForLive } from './lib/sheet.mjs';
import { SITE_URL } from './lib/site_url.mjs';

const v = await readFile('data/version.json', 'utf8').then((t) => JSON.parse(t).v).catch(() => null);
if (!process.env.SHEET_WEBHOOK) console.log('Sheet: no webhook set');
else if (v && !(await waitForLive(SITE_URL, v))) console.log(`Sheet: ${SITE_URL} isn't serving feed ${v} yet; leaving it to the sheet's poll`);
else await postSheet(process.env.SHEET_WEBHOOK, refreshEvent(v || process.argv[2] || Date.now()));
