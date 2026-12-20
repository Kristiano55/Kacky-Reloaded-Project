#!/usr/bin/env node
// Builds the Kacky Reloaded TAS Discord server from discord/blueprint.mjs. No packages needed (Node 20+).
//
//   DISCORD_TOKEN=<bot token> GUILD_ID=<server id> node discord/setup.mjs [--dry-run]
//
// Safe to re-run: roles, categories and channels are matched by name and only missing ones are made;
// welcome/rules/links posts are only written into empty channels. Nothing is ever deleted.
// See discord/README.md for the bot invite and the order of steps.
import { pathToFileURL } from 'node:url';

import { ROLES, CATEGORIES, POSTS, ONBOARDING, MEMBER } from './blueprint.mjs';

const API = 'https://discord.com/api/v10';
export const TYPE = { text: 0, voice: 2, category: 4, announce: 5, forum: 15 };
const COMMUNITY_ONLY = new Set(['announce', 'forum']);

export const hex = (c) => (c ? parseInt(c.slice(1), 16) : 0);
const norm = (s) => String(s).toLowerCase();

/** Discord overwrite objects from blueprint overwrites ('everyone' = the guild id). Child rows win over parent rows. */
export function overwrites(list, roleIds, guildId) {
  const out = new Map();
  for (const o of list || []) {
    const id = o.role === 'everyone' ? guildId : roleIds[o.role];
    if (!id) continue;
    out.set(id, { id, type: 0, allow: String(o.allow ?? 0n), deny: String(o.deny ?? 0n) });
  }
  return [...out.values()];
}

/** POST body for one channel. Announcement/forum fall back to text without Community. */
export function channelBody(ch, { parentId, roleIds, guildId, community, parentOverwrites = [] }) {
  let type = ch.type;
  if (COMMUNITY_ONLY.has(type) && !community) type = 'text';
  const body = { name: ch.name, type: TYPE[type], permission_overwrites: overwrites([...parentOverwrites, ...(ch.overwrites || [])], roleIds, guildId) };
  if (parentId) body.parent_id = parentId;
  if (ch.topic && type !== 'voice') body.topic = ch.topic;
  if (type === 'forum') {
    body.available_tags = ch.tags || [];
    if (ch.default_reaction) body.default_reaction_emoji = { emoji_name: ch.default_reaction };
  }
  return { body, fellBack: type !== ch.type };
}

/** Swaps `<#key>` / `<@&key>` for real channel / role mentions; unknown keys become plain text. */
export const fillMentions = (text, chanIds, roleIds = {}) => text
  .replace(/<#([a-z_]+)>/g, (_, k) => (chanIds[k] ? `<#${chanIds[k]}>` : `#${k}`))
  .replace(/<@&([a-z_]+)>/g, (_, k) => (roleIds[k] ? `<@&${roleIds[k]}>` : `@${k}`));

/** PUT body for Server Settings → Onboarding. */
export function onboardingBody(ob, roleIds, chanIds) {
  const ids = (keys, map) => (keys || []).map((k) => map[k]).filter(Boolean);
  return {
    enabled: true,
    mode: 0,
    default_channel_ids: ids(ob.defaults, chanIds),
    prompts: ob.prompts.map((p, i) => ({
      id: String(i + 1), type: 0, title: p.title, single_select: false, required: false, in_onboarding: true,
      options: p.options.map((o) => ({ title: o.title, description: '', emoji_name: o.emoji ?? null, role_ids: ids(o.roles, roleIds), channel_ids: ids(o.channels, chanIds) })),
    })),
  };
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const token = process.env.DISCORD_TOKEN;
  const gid = process.env.GUILD_ID;
  if (!token || !gid) { console.error('Set DISCORD_TOKEN and GUILD_ID (see discord/README.md).'); process.exit(1); }
  const warn = [];

  async function api(method, path, body) {
    if (dry && method !== 'GET') { console.log(`  [dry-run] ${method} ${path}`); return { id: `dry-${Math.random().toString(36).slice(2, 8)}` }; }
    for (let i = 0; i < 5; i++) {
      const res = await fetch(API + path, {
        method, headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json', 'X-Audit-Log-Reason': 'Kacky TAS server setup' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 429) { const j = await res.json().catch(() => ({})); await new Promise((r) => setTimeout(r, (Number(j.retry_after) || 1) * 1000 + 100)); continue; }
      if (res.status === 204) return null;
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${method} ${path} → HTTP ${res.status} ${JSON.stringify(j).slice(0, 300)}`);
      return j;
    }
    throw new Error(`${method} ${path} → still rate limited`);
  }
  const step = async (label, fn) => { try { return await fn(); } catch (e) { warn.push(`${label}: ${e.message}`); console.log(`  ! ${label} failed`); } };

  const guild = await api('GET', `/guilds/${gid}`);
  const community = (guild.features || []).includes('COMMUNITY');
  console.log(`Server: ${guild.name} (Community ${community ? 'on' : 'OFF: announcement/forum channels become text, no onboarding'})`);

  // Roles
  console.log('Roles');
  const existingRoles = await api('GET', `/guilds/${gid}/roles`);
  const roleIds = {};
  for (const r of ROLES) {
    const found = existingRoles.find((x) => norm(x.name) === norm(r.name));
    if (found) { roleIds[r.key] = found.id; console.log(`  = ${r.name}`); continue; }
    const made = await step(`role ${r.name}`, () => api('POST', `/guilds/${gid}/roles`, {
      name: r.name, color: hex(r.color), hoist: !!r.hoist, mentionable: !!r.mentionable, permissions: String(r.perms ?? 0n),
    }));
    if (made) { roleIds[r.key] = made.id; console.log(`  + ${r.name}`); }
  }
  // Order: blueprint order, right under the bot's own highest role
  await step('role order', async () => {
    const me = await api('GET', `/guilds/${gid}/members/${(await api('GET', '/users/@me')).id}`);
    const pos = Object.fromEntries((await api('GET', `/guilds/${gid}/roles`)).map((x) => [x.id, x.position]));
    let top = Math.max(1, ...me.roles.map((id) => pos[id] ?? 1)) - 1;
    const order = ROLES.map((r) => roleIds[r.key]).filter(Boolean).map((id) => ({ id, position: Math.max(1, top--) }));
    if (order.length) await api('PATCH', `/guilds/${gid}/roles`, order);
  });
  await step('@everyone permissions', () => api('PATCH', `/guilds/${gid}/roles/${gid}`, { permissions: String(MEMBER) }));

  // Categories + channels
  console.log('Channels');
  const existing = await api('GET', `/guilds/${gid}/channels`);
  const chanIds = {};
  const created = new Set();
  for (const [ci, cat] of CATEGORIES.entries()) {
    let catId = existing.find((c) => c.type === 4 && norm(c.name) === norm(cat.name))?.id;
    if (!catId) {
      const made = await step(`category ${cat.name}`, () => api('POST', `/guilds/${gid}/channels`, {
        name: cat.name, type: 4, position: ci, permission_overwrites: overwrites(cat.overwrites, roleIds, gid),
      }));
      catId = made?.id;
      console.log(`  + ${cat.name}`);
    } else console.log(`  = ${cat.name}`);
    for (const ch of cat.channels) {
      const found = existing.find((c) => c.parent_id === catId && norm(c.name) === norm(ch.name));
      if (found) { chanIds[ch.key] = found.id; console.log(`    = ${ch.name}`); continue; }
      const { body, fellBack } = channelBody(ch, { parentId: catId, roleIds, guildId: gid, community, parentOverwrites: cat.overwrites });
      if (fellBack) warn.push(`#${ch.name} made as a text channel (turn on Community, delete it, re-run to get a ${ch.type} channel)`);
      const made = await step(`channel ${ch.name}`, () => api('POST', `/guilds/${gid}/channels`, body));
      if (made) { chanIds[ch.key] = made.id; created.add(ch.key); console.log(`    + ${ch.name}${fellBack ? ' (text)' : ''}`); }
    }
  }

  // Welcome / rules / links posts (only into empty channels)
  console.log('Posts');
  for (const [key, msgs0] of Object.entries(POSTS)) {
    const id = chanIds[key];
    if (!id) continue;
    const msgs = created.has(key) || dry ? [] : await api('GET', `/channels/${id}/messages?limit=1`);
    if (msgs.length) { console.log(`  = #${key} already has messages`); continue; }
    for (const text of msgs0) await step(`post in ${key}`, () => api('POST', `/channels/${id}/messages`, { content: fillMentions(text, chanIds, roleIds), allowed_mentions: { parse: [] }, flags: 4 }));
    console.log(`  + #${key}`);
  }

  // Server settings
  await step('server settings', () => api('PATCH', `/guilds/${gid}`, {
    default_message_notifications: 1, // only @mentions
    explicit_content_filter: 2,
    ...(chanIds.general ? { system_channel_id: chanIds.general } : {}),
    ...(community && chanIds.rules ? { rules_channel_id: chanIds.rules } : {}),
    ...(community && chanIds.staff ? { public_updates_channel_id: chanIds.staff } : {}),
    ...(community && chanIds.modlog ? { safety_alerts_channel_id: chanIds.modlog } : {}),
  }));
  if (community) await step('onboarding', () => api('PUT', `/guilds/${gid}/onboarding`, onboardingBody(ONBOARDING, roleIds, chanIds)));

  // Webhooks for the site's GitHub Actions
  console.log('Webhooks');
  const secrets = [];
  for (const ch of CATEGORIES.flatMap((c) => c.channels).filter((c) => c.webhook)) {
    const id = chanIds[ch.key];
    if (!id || dry) continue;
    const hooks = await step(`webhooks in ${ch.name}`, () => api('GET', `/channels/${id}/webhooks`)) || [];
    if (hooks.some((h) => h.name === ch.webhook.name)) { console.log(`  = ${ch.webhook.name} in #${ch.name}`); continue; }
    const h = await step(`webhook ${ch.webhook.name}`, () => api('POST', `/channels/${id}/webhooks`, { name: ch.webhook.name }));
    if (h?.token) secrets.push(`  ${ch.webhook.secret} = https://discord.com/api/webhooks/${h.id}/${h.token}`);
  }
  if (secrets.length) {
    console.log('\nPaste these into GitHub → repo Settings → Secrets and variables → Actions (keep them private):');
    console.log(secrets.join('\n'));
  }

  console.log(warn.length ? `\nDone with ${warn.length} warning(s):\n- ${warn.join('\n- ')}` : '\nDone.');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exit(1); });
