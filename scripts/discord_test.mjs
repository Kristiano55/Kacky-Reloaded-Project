// Manual test post: sends the most recent best-TAS run (#1 on its map) to the Discord webhook,
// in the same format as a real new-TAS post. Run by .github/workflows/discord_test.yml.
import { readFile } from 'node:fs/promises';
import { buildPayload, postWebhook } from './lib/discord.mjs';

const read = async (p) => JSON.parse(await readFile(p, 'utf8'));
const [maps, tas, wr, dates] = await Promise.all(['maps', 'tas', 'wr', 'tas_dates'].map((n) => read(`data/${n}.json`)));
let pick = null;
for (const [uid, runs] of Object.entries(tas)) {
  const best = [...runs].sort((a, b) => a.t - b.t)[0];
  const at = dates[best?.id] || 0;
  if (best && at > (pick?.at || 0)) pick = { uid, run: best, at };
}
if (!pick) { console.log('Discord test: no runs found'); process.exit(1); }
const body = buildPayload([pick], { maps, tas, wr });
body.content = 'Test post (most recent best TAS)';
console.log(`Discord test: replay ${pick.run.id} from ${new Date(pick.at * 1000).toISOString().slice(0, 10)}`);
process.exit(await postWebhook(process.env.DISCORD_TAS_WEBHOOK, body) ? 0 : 1);
