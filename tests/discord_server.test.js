import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ROLES, CATEGORIES, POSTS, ONBOARDING, P, MEMBER } from '../discord/blueprint.mjs';
import { channelBody, fillMentions, onboardingBody, overwrites, TYPE } from '../discord/setup.mjs';

const channels = CATEGORIES.flatMap((c) => c.channels);
const chanKeys = new Set(channels.map((c) => c.key));
const roleKeys = new Set(ROLES.map((r) => r.key));

test('blueprint: unique keys and names, valid Discord limits', () => {
  assert.equal(chanKeys.size, channels.length);
  assert.equal(roleKeys.size, ROLES.length);
  assert.equal(new Set(ROLES.map((r) => r.name.toLowerCase())).size, ROLES.length);
  assert.equal(new Set(CATEGORIES.map((c) => c.name.toLowerCase())).size, CATEGORIES.length);
  for (const c of CATEGORIES) assert.ok(c.channels.length <= 50);
  for (const ch of channels) {
    assert.ok(ch.type in TYPE, ch.name);
    if (ch.type !== 'voice') assert.match(ch.name, /^[a-z0-9-]{1,100}$/, ch.name);
    assert.ok((ch.topic || '').length <= 1024, ch.name);
    if (ch.type === 'forum') {
      assert.ok(ch.tags.length <= 20, `${ch.name}: max 20 tags`);
      for (const t of ch.tags) assert.ok(t.name.length <= 20, t.name);
    }
  }
  for (const r of ROLES) if (r.color) assert.match(r.color, /^#[0-9a-f]{6}$/i);
  assert.ok(!(MEMBER & P.ADMIN) && !(MEMBER & P.MENTION_EVERYONE), '@everyone stays harmless');
});

test('blueprint: posts fit one message and mention real channels', () => {
  for (const [k, msgs] of Object.entries(POSTS)) {
    assert.ok(chanKeys.has(k), k);
    for (const text of msgs) {
      assert.ok(text.length <= 1900, `${k} is ${text.length} chars`); // room for real ids
      for (const [, ref] of text.matchAll(/<#([a-z_]+)>/g)) assert.ok(chanKeys.has(ref), `${k} → #${ref}`);
      for (const [, ref] of text.matchAll(/<@&([a-z_]+)>/g)) assert.ok(roleKeys.has(ref), `${k} → @${ref}`);
    }
  }
});

test('blueprint: webhooks map to the site secrets', () => {
  const secrets = channels.filter((c) => c.webhook).map((c) => c.webhook.secret).sort();
  assert.deepEqual(secrets, ['DISCORD_ALERT_WEBHOOK', 'DISCORD_TAS_WEBHOOK']);
});

test('onboarding: every option resolves to a role or channel', () => {
  const roleIds = Object.fromEntries([...roleKeys].map((k) => [k, `r_${k}`]));
  const chanIds = Object.fromEntries([...chanKeys].map((k) => [k, `c_${k}`]));
  const body = onboardingBody(ONBOARDING, roleIds, chanIds);
  assert.equal(body.default_channel_ids.length, ONBOARDING.defaults.length);
  for (const p of body.prompts) for (const o of p.options) assert.ok(o.role_ids.length + o.channel_ids.length > 0, o.title);
  // self-assign is ping roles only
  for (const p of ONBOARDING.prompts) for (const o of p.options) for (const r of o.roles || []) assert.match(r, /^ping_/);
});

test('channelBody: forum without Community falls back to text, overwrites merge', () => {
  const submit = channels.find((c) => c.key === 'wip');
  const off = channelBody(submit, { parentId: 'p', roleIds: {}, guildId: 'g', community: false });
  assert.equal(off.body.type, TYPE.text);
  assert.equal(off.fellBack, true);
  assert.equal(off.body.available_tags, undefined);
  const on = channelBody(submit, { parentId: 'p', roleIds: {}, guildId: 'g', community: true });
  assert.equal(on.body.type, TYPE.forum);
  assert.equal(on.body.default_reaction_emoji.emoji_name, '🧠');

  const ow = overwrites([{ role: 'everyone', deny: P.VIEW }, { role: 'mod', allow: P.VIEW }, { role: 'everyone', allow: P.VIEW, deny: 0n }, { role: 'nope', allow: 1n }], { mod: 'm1' }, 'g');
  assert.deepEqual(ow, [{ id: 'g', type: 0, allow: String(P.VIEW), deny: '0' }, { id: 'm1', type: 0, allow: String(P.VIEW), deny: '0' }]);
});

test('fillMentions', () => {
  assert.equal(fillMentions('see <#rules> and <#nope>, <@&kat>', { rules: '42' }, { kat: '7' }), 'see <#42> and #nope, <@&7>');
});
