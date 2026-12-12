// After a deploy: tells the Google Sheet to re-import the fresh CSV feeds now.
// Usage: node scripts/sheet_refresh.mjs <version>   Env: SHEET_WEBHOOK. Always exits 0.
import { postSheet, refreshEvent } from './lib/sheet.mjs';

await postSheet(process.env.SHEET_WEBHOOK, refreshEvent(process.argv[2] || Date.now()));
