// Kacky Reloaded TAS Discord server: the whole layout as data. Modelled on the Kackiest Kacky TAS
// server (INFO / CHATS / VOICE, how-to-submit, milestones, TAS-count roles, KAT), plus the site's feeds.
// discord/setup.mjs reads this and builds it in an empty server. Edit here, re-run setup: existing
// roles/channels (matched by name) are kept, only missing ones are created.
import { SITE_URL } from '../scripts/lib/site_url.mjs';

// Discord permission bits (https://discord.com/developers/docs/topics/permissions)
export const P = {
  CREATE_INVITE: 1n << 0n, KICK: 1n << 1n, BAN: 1n << 2n, ADMIN: 1n << 3n, MANAGE_CHANNELS: 1n << 4n,
  ADD_REACTIONS: 1n << 6n, AUDIT_LOG: 1n << 7n, STREAM: 1n << 9n, VIEW: 1n << 10n, SEND: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n, EMBED: 1n << 14n, ATTACH: 1n << 15n, HISTORY: 1n << 16n, MENTION_EVERYONE: 1n << 17n,
  EXT_EMOJI: 1n << 18n, CONNECT: 1n << 20n, SPEAK: 1n << 21n, MUTE: 1n << 22n, MOVE: 1n << 24n, VAD: 1n << 25n,
  CHANGE_NICK: 1n << 26n, MANAGE_NICKS: 1n << 27n, MANAGE_ROLES: 1n << 28n, MANAGE_WEBHOOKS: 1n << 29n,
  APP_COMMANDS: 1n << 31n, MANAGE_THREADS: 1n << 34n, PUBLIC_THREADS: 1n << 35n, THREAD_SEND: 1n << 38n,
  TIMEOUT: 1n << 40n,
};
const all = (...ks) => ks.reduce((a, k) => a | P[k], 0n);

// What a normal member may do anywhere (the @everyone role).
export const MEMBER = all('CREATE_INVITE', 'CHANGE_NICK', 'VIEW', 'SEND', 'THREAD_SEND', 'PUBLIC_THREADS', 'EMBED', 'ATTACH',
  'HISTORY', 'ADD_REACTIONS', 'EXT_EMOJI', 'APP_COMMANDS', 'CONNECT', 'SPEAK', 'STREAM', 'VAD');
const MOD = all('KICK', 'BAN', 'TIMEOUT', 'MANAGE_MESSAGES', 'MANAGE_THREADS', 'MANAGE_NICKS', 'AUDIT_LOG', 'MUTE', 'MOVE', 'MENTION_EVERYONE');

// Edition colours: the same palette the site and the TAS embeds use (scripts/lib/discord.mjs COL)
export const EDITIONS = [
  { name: 'KR1', color: '#ffffff' }, { name: 'KR2', color: '#5bff8a' }, { name: 'KR3', color: '#3da5ff' },
  { name: 'KR4', color: '#ff4d6d' }, { name: 'KR5', color: '#b06bff' }, { name: 'KR6', color: '#ffc83d' },
  { name: 'KR7', color: '#35e0ff' },
];

/** TAS-count roles (like the Kackiest Kacky TAS server). Staff give them from the site's runner table. */
export const TIERS = [
  { key: 'legend', name: 'Kacky Reloaded TAS Legend', min: 50, color: '#ff4d6d' },
  { key: 'master', name: 'Kacky Reloaded TAS Master', min: 25, color: '#ffc83d' },
  { key: 'expert', name: 'Kacky Reloaded TAS Expert', min: 10, color: '#b06bff' },
  { key: 'apprentice', name: 'Kacky Reloaded TAS Apprentice', min: 5, color: '#3da5ff' },
  { key: 'novice', name: 'Kacky Reloaded TAS Novice', min: 1, color: '#5bff8a' },
];

/** Roles, top of the list first. `perms` replaces the role's permissions; ping roles have none. */
export const ROLES = [
  { key: 'admin', name: 'Admin', color: '#ffffff', hoist: true, perms: P.ADMIN },
  { key: 'maintainer', name: 'Maintainer', color: '#35e0ff', hoist: true, perms: MOD, about: 'Checks submissions and adds them to the sheet' },
  ...TIERS.map((t) => ({ key: t.key, name: t.name, color: t.color, hoist: true, perms: 0n })),
  { key: 'mapper', name: 'Kacky Mapper', color: '#a3a3a3', hoist: false, perms: 0n, about: 'Built a Kacky Reloaded map' },
  { key: 'ping_tas', name: 'New TAS ping', color: null, mentionable: false, perms: 0n },
  { key: 'ping_kat', name: 'KAT', color: null, mentionable: false, perms: 0n },
  { key: 'ping_movie', name: 'Episodes ping', color: null, mentionable: false, perms: 0n },
];

// Channel overwrites, by role key ('everyone' = @everyone). allow/deny are permission bigints.
const readOnly = [{ role: 'everyone', allow: P.VIEW | P.HISTORY | P.ADD_REACTIONS, deny: P.SEND | P.PUBLIC_THREADS | P.THREAD_SEND }];
const staffOnly = [{ role: 'everyone', deny: P.VIEW }, { role: 'maintainer', allow: P.VIEW | P.SEND | P.HISTORY }];
const tag = (name, emoji) => ({ name, emoji_name: emoji ?? null, moderated: false });
const modTag = (name, emoji) => ({ ...tag(name, emoji), moderated: true });
const editionTags = EDITIONS.map((e) => tag(e.name));

/**
 * Categories and their channels, in order. type: text | announce | forum | voice.
 * Announcement and forum channels need Community turned on (setup falls back to text if not).
 */
export const CATEGORIES = [
  {
    name: 'INFO',
    channels: [
      { key: 'welcome', name: 'welcome', type: 'text', topic: 'Start here', overwrites: readOnly },
      { key: 'overview', name: 'server-overview', type: 'text', topic: 'The project, the rules, the channels and the sheet', overwrites: readOnly },
      { key: 'how', name: 'how-to-submit', type: 'text', topic: 'Read before posting in #submit-your-tas', overwrites: readOnly },
      { key: 'links', name: 'things-youre-looking-for', type: 'text', topic: 'Site, sheet, maps and TAS links', overwrites: readOnly },
      { key: 'milestones', name: 'milestones', type: 'text', topic: 'Project history', overwrites: readOnly },
      { key: 'roles', name: 'roles', type: 'text', topic: 'What the roles mean and how to get them', overwrites: readOnly },
      { key: 'new_tas', name: 'new-tas', type: 'announce', overwrites: readOnly, webhook: { name: 'Kacky TAS', secret: 'DISCORD_TAS_WEBHOOK' },
        topic: 'Every new Kacky Reloaded TAS on TMTAS Exchange, posted automatically by the site' },
      { key: 'movies', name: 'kacky-reloaded-tas-movies', type: 'announce', overwrites: readOnly, topic: 'Edition compilations and episodes' },
      { key: 'videos', name: 'other-videos', type: 'text', topic: 'Other Kacky Reloaded TAS videos and showcases' },
      { key: 'inputs', name: 'start-inputs', type: 'text', overwrites: readOnly, topic: 'Shared start inputs for common Reloaded starts' },
    ],
  },
  {
    name: 'CHATS',
    channels: [
      { key: 'general', name: 'general', type: 'text', topic: 'Chat about the project, TASing, Kacky and Trackmania' },
      { key: 'wip', name: 'work-in-progress', type: 'forum', default_reaction: '🧠',
        topic: 'One post per map, title = map number (e.g. "#504"). Search first: if a post exists, use it. Say you are working on it, show progress, ask for help or share an idea.',
        tags: [...editionTags, tag('Help wanted', '🆘'), tag('Skip found', '⚡'), tag('Impossible?', '💀'), modTag('Finished', '✅')] },
      { key: 'submit', name: 'submit-your-tas', type: 'text', topic: 'Finished TASes only, format in #how-to-submit. Discuss in the run\'s thread.' },
      { key: 'suggest', name: 'server-suggestions', type: 'forum', default_reaction: '👍',
        topic: 'Ideas and bugs for the server, the sheet or the site',
        tags: [tag('Server', '💬'), tag('Sheet', '📊'), tag('Site', '🌐'), tag('Bug', '🐛'), modTag('Done', '✅'), modTag('Planned', '🗓️')] },
    ],
  },
  {
    name: 'VOICE CHATS',
    channels: [
      { key: 'vc_lounge', name: 'Lounge', type: 'voice' },
      { key: 'vc_kat', name: 'KAT', type: 'voice' },
    ],
  },
  {
    name: 'STAFF',
    overwrites: staffOnly,
    channels: [
      { key: 'staff', name: 'staff-chat', type: 'text' },
      { key: 'alerts', name: 'site-alerts', type: 'text', webhook: { name: 'Kacky alerts', secret: 'DISCORD_ALERT_WEBHOOK' },
        topic: 'Stale-data and pipeline alerts from GitHub Actions' },
      { key: 'modlog', name: 'mod-log', type: 'text', topic: 'AutoMod and safety alerts' },
    ],
  },
];

const SHEET = 'https://docs.google.com/spreadsheets/d/1sZ8D3ALu3Ex7AUxqpjJlUAXCA4NVRdZ8VCrsmqW4lvw';

/** Messages the setup bot writes once into read-only channels (skipped when the channel already has messages).
 *  Each entry is one message (max 2000 chars); `<#key>` becomes a channel mention. */
export const POSTS = {
  welcome: [[
    '# Welcome to the Kacky Reloaded TAS Project!',
    'Tool-assisted runs for every **Kacky Reloaded** map in Trackmania 2020: KR1 to KR7, 525 maps.',
    '',
    'Start with <#overview>, then read <#how> before your first submission.',
    'Every new TAS shows up in <#new_tas>, and the live tracker is on the site: ' + SITE_URL,
  ].join('\n')],
  overview: [[
    '# Welcome to the Kacky Reloaded TAS Project!',
    'The goal: an optimized TAS on all **525 Kacky Reloaded maps** (KR1 to KR7), each one compared against the human WR, and then an aftermovie per edition.',
    'The project started on **14/08/2026** with the first TAS. Track it live on the site: ' + SITE_URL,
    '',
    '## Server rules',
    '- Use common sense and be respectful',
    '- English only',
    '- If you ask for help, include a clip of what you\'re doing',
    '- A TAS is never passed off as a real-time run',
    '',
    '## Server overview',
    '<#general> The main chat: the project, TASing, Kacky, Trackmania, anything that isn\'t completely off topic.',
    '<#wip> Unfinished TASes, **one post per map**. Say you\'re working on a map, show progress, ask for help or share an idea. Search first; if the map has no post yet, make one with the map number as the title.',
    '<#submit> Finished TASes, to get them on the sheet and the site. Read <#how> first.',
    '<#new_tas> Every TAS uploaded to TMTAS Exchange, posted by the site within ~10 minutes.',
    '<#suggest> What could be better in the server, the sheet or the site.',
  ].join('\n'), [
    '## Sheet and site',
    'The sheet (' + SHEET + ') and the site are where progress lives. The site checks TMTAS Exchange every 10 minutes and Trackmania.io for human WRs, so a run you upload there shows up on its own. Clips and ratings are added by a maintainer; give it a few days and remind us after a week.',
    '',
    'You\'ll find:',
    '- progress per edition (KR1 to KR7) and in total',
    '- best TAS vs human WR on every map, with the time saved',
    '- a page per runner with their TASes',
    '- a tab per edition with clip, rating, cut type and notes per map',
    '',
    '## Aftermovie goals',
    'Every map gets a rating: **Great** (no real improvement needed), **Good** (maybe improvable, good enough for the movie), **Okay** (can be improved, decent), **Meh** (clearly improvable, should be beaten).',
    'The aim is one movie per edition with every TAS rated Great or Good.',
    '',
    'Have fun, and let\'s make history one TAS at a time.',
  ].join('\n')],
  how: [[
    '# How to submit a TAS',
    '1. **Upload the replay to TMTAS Exchange** (https://tmtas.exchange) on the Kacky Reloaded map. That\'s what puts it on the site.',
    '2. **Post a message in <#submit>** with:',
    '- Inputs, named `kr<number>_<time>.txt` (e.g. `kr1_5.21.txt`, `kr504_32.17.txt`)',
    '- A clip of the run',
    '- The replay file (optional if it is on TMTAS Exchange)',
    '',
    'Then **make a thread** on your message for discussion. If someone posts a TAS without a thread and you want to comment, make the thread yourself.',
    '**No discussions outside the threads** in <#submit>.',
  ].join('\n')],
  links: [[
    '# Useful links',
    '- Kacky Reloaded TAS site: ' + SITE_URL,
    '- Kacky Reloaded TAS sheet: ' + SHEET,
    '- TMTAS Exchange (upload your TAS here): https://tmtas.exchange',
    '- Human records: https://trackmania.io',
    '- Map downloads: https://trackmania.exchange',
    '- Site source code: https://github.com/Kristiano55/Kacky-Reloaded-Project',
  ].join('\n')],
  milestones: [[
    '# Milestones',
    '14/08/2026 Project beginning and first TAS',
    '24/10/2026 10 maps TASed',
    '30/10/2026 5 contributors',
    '12/11/2026 10 contributors',
    '16/11/2026 25 maps TASed',
    '17/11/2026 15 contributors',
    '22/11/2026 50 maps TASed',
    '23/11/2026 20 contributors',
    '11/12/2026 75 maps TASed',
    '20/12/2026 Discord server created',
    '',
    '## Future milestones',
    '100 maps TASed · KR1 finished · 30 contributors · 250 maps TASed · All maps finished · Episode 1',
  ].join('\n')],
  roles: [[
    '# Roles',
    'Your role depends on how many maps you have a TAS on (the site\'s runner table):',
    '',
    ...TIERS.map((t, i) => `<@&${t.key}> ${t.min}${i ? ` - ${TIERS[i - 1].min - 1}` : ' - ∞'} TASes`),
    '',
    'Submit your TASes in <#submit> to reach a higher role!',
    '',
    'Pick ping roles in **Channels & Roles** at the top of the channel list:',
    '<@&ping_tas> pinged on every new TAS in <#new_tas>',
    '<@&ping_kat> KAT events: **Kacky All Together**, we hop in voice and work on one chosen map together',
    '<@&ping_movie> new episodes in <#movies>',
  ].join('\n')],
  inputs: [[
    '# Start inputs',
    'Shared input files for common Kacky Reloaded starts go here. Maintainers post them; send yours in <#general> with a clip and the map number.',
  ].join('\n')],
};

/** Onboarding (Server Settings → Onboarding): only ping roles are self-assigned. */
export const ONBOARDING = {
  defaults: ['welcome', 'overview', 'how', 'links', 'milestones', 'roles', 'new_tas', 'movies', 'general', 'wip', 'submit'],
  prompts: [
    { title: 'Which pings do you want?', options: [
      { title: 'Every new TAS', roles: ['ping_tas'], emoji: '🔔' },
      { title: 'KAT (Kacky All Together) events', roles: ['ping_kat'], emoji: '🐱' },
      { title: 'New episodes', roles: ['ping_movie'], emoji: '🎬' },
    ] },
    { title: 'What brings you here?', options: [
      { title: 'I make TASes', channels: ['wip', 'submit', 'inputs'], emoji: '🛠️' },
      { title: 'I build Kacky maps', channels: ['wip', 'suggest'], emoji: '🧱' },
      { title: 'I just watch', channels: ['movies', 'videos'], emoji: '🍿' },
    ] },
  ],
};
