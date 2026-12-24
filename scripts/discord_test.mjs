// Manual test post: sends the most recently uploaded TAS run to the Discord webhook,
// in the same format as a real new-TAS post. With WEBHOOK=alert it sends a short test warning to the
// alert webhook instead. Run by .github/workflows/discord_test.yml.
import { readFile } from 'node:fs/promises';
import { buildPayload, postWebhook } from './lib/discord.mjs';

if (process.env.WEBHOOK === 'alert') {
  const body = { content: 'Test post (data warnings will appear here)', allowed_mentions: { parse: [] } };
  process.exit(await postWebhook(process.env.DISCORD_ALERT_WEBHOOK, body) ? 0 : 1);
}

const read = async (p) => JSON.parse(await readFile(p, 'utf8'));
const [maps, tas, wr] = await Promise.all(['maps', 'tas', 'wr'].map((n) => read(`data/${n}.json`)));
// Newest = highest replay id: upload times can be date-only, so they don't order same-day runs.
let pick = null;
for (const [uid, runs] of Object.entries(tas)) {
  for (const run of runs) if (run.id > (pick?.run.id || 0)) pick = { uid, run };
}
if (!pick) { console.log('Discord test: no runs found'); process.exit(1); }
const body = buildPayload([pick], { maps, tas, wr });
body.content = 'Test post (most recent new TAS)';
console.log(`Discord test: replay ${pick.run.id}`);
process.exit(await postWebhook(process.env.DISCORD_TAS_WEBHOOK, body) ? 0 : 1);
