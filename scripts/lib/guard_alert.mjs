// Discord alert when a data guard refused an update. At most one post per problem a day (.state/guard_alerts.json,
// kept between runs), because the job repeats every 10 minutes. Never throws.
// Uses DISCORD_ALERT_WEBHOOK only, so warnings never land in the new-TAS channel.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { postWebhook, escMd } from './discord.mjs';

const FILE = '.state/guard_alerts.json';
const DAY = 86_400_000;

export async function guardAlert(key, text, { env = process.env, now = Date.now(), post = postWebhook } = {}) {
  const hook = env.DISCORD_ALERT_WEBHOOK;
  if (!hook) return false;
  try {
    const sent = await readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({}));
    if (now - (sent[key] || 0) < DAY) return false;
    const body = { content: `**Data update blocked**\n${escMd(text).slice(0, 1500)}`, allowed_mentions: { parse: [] } };
    if (!await post(hook, body)) return false;
    await mkdir('.state', { recursive: true });
    await writeFile(FILE, JSON.stringify({ ...sent, [key]: now }));
    return true;
  } catch { console.log('guard alert: failed'); return false; }
}
