// After a deploy: tells the Google Sheet to re-import the fresh CSV feeds now.
// Usage: node scripts/sheet_refresh.mjs [fallback version]   Env: SHEET_WEBHOOK. Always exits 0.
// Sends the feed version from data/version.json (written by build_pages) so the sheet's own
// 5-minute poll sees the same version and doesn't re-import a second time.
import { readFile } from 'node:fs/promises';
import { postSheet, refreshEvent } from './lib/sheet.mjs';

const v = await readFile('data/version.json', 'utf8').then((t) => JSON.parse(t).v).catch(() => null);
await postSheet(process.env.SHEET_WEBHOOK, refreshEvent(v || process.argv[2] || Date.now()));
