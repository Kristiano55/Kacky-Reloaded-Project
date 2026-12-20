// Kacky Reloaded TAS Discord server: the whole layout as data.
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

/** Roles, top of the list first. `perms` replaces the role's permissions; ping roles have none. */
export const ROLES = [
  { key: 'admin', name: 'Admin', color: '#ff4d6d', hoist: true, perms: P.ADMIN },
  { key: 'mod', name: 'Moderator', color: '#ffc83d', hoist: true, perms: MOD },
  { key: 'verifier', name: 'TAS Verifier', color: '#35e0ff', hoist: true, perms: all('MANAGE_MESSAGES', 'MANAGE_THREADS'),
    about: 'Checks submitted runs against the replay before they count on the site' },
  { key: 'best', name: 'Best TAS Holder', color: '#ffd700', hoist: true, perms: 0n, about: 'Holds at least one best TAS on the site' },
  { key: 'taser', name: 'TASer', color: '#5bff8a', hoist: true, perms: 0n, about: 'Has a Kacky Reloaded TAS on TMTAS Exchange' },
  { key: 'mapper', name: 'Kacky Mapper', color: '#b06bff', hoist: false, perms: 0n, about: 'Built a Kacky Reloaded map' },
  { key: 'ping_tas', name: 'New TAS ping', color: null, mentionable: false, perms: 0n, about: 'Ping on every new TAS' },
  { key: 'ping_best', name: 'Best TAS ping', color: null, mentionable: false, perms: 0n, about: 'Ping only when a best TAS is beaten' },
  { key: 'ping_event', name: 'Event ping', color: null, mentionable: false, perms: 0n, about: 'Kacky events, TAS sessions, compilations' },
];

// Channel overwrites, by role key ('everyone' = @everyone). allow/deny are permission bigints.
const readOnly = [{ role: 'everyone', allow: P.VIEW | P.HISTORY | P.ADD_REACTIONS, deny: P.SEND | P.PUBLIC_THREADS | P.THREAD_SEND }];
const staffOnly = [{ role: 'everyone', deny: P.VIEW }, { role: 'mod', allow: P.VIEW | P.SEND | P.HISTORY }, { role: 'verifier', allow: P.VIEW | P.SEND | P.HISTORY }];
const tag = (name, emoji) => ({ name, emoji_name: emoji ?? null, moderated: false });
const modTag = (name, emoji) => ({ ...tag(name, emoji), moderated: true });
const editionTags = EDITIONS.map((e) => tag(e.name));

/**
 * Categories and their channels, in order. type: text | announce | forum | voice.
 * Announcement and forum channels need Community turned on (setup falls back to text if not).
 */
export const CATEGORIES = [
  {
    name: 'Start here',
    channels: [
      { key: 'welcome', name: 'welcome', type: 'text', topic: 'What this server is and where to start', overwrites: readOnly },
      { key: 'rules', name: 'rules', type: 'text', topic: 'Read before posting', overwrites: readOnly },
      { key: 'announcements', name: 'announcements', type: 'announce', topic: 'Site updates, events and big news', overwrites: readOnly },
      { key: 'links', name: 'links', type: 'text', topic: `Site, tracker sheet, TMTAS Exchange and tools`, overwrites: readOnly },
    ],
  },
  {
    name: 'TAS feed',
    channels: [
      { key: 'new_tas', name: 'new-tas', type: 'announce', overwrites: readOnly, webhook: { name: 'Kacky TAS', secret: 'DISCORD_TAS_WEBHOOK' },
        topic: 'Every new Kacky Reloaded TAS on TMTAS Exchange, posted automatically by the site' },
      { key: 'records', name: 'records', type: 'text', overwrites: readOnly,
        topic: 'Best TAS milestones and new human WRs, posted by staff' },
    ],
  },
  {
    name: 'Submissions',
    channels: [
      { key: 'submit', name: 'submit-your-tas', type: 'forum', default_reaction: '🏁',
        topic: 'One post per run: map number in the title (e.g. "#504 3.217"), video or replay attached. Side attempts go in the replies.',
        tags: [...editionTags, tag('Best TAS', '🏆'), tag('Side attempt', '🧪'), tag('Needs replay', '📎'), modTag('Verified', '✅'), modTag('On the site', '🌐')] },
      { key: 'compilations', name: 'compilations', type: 'text', topic: 'Edition compilations and multi-map videos (they get listed on the site)' },
    ],
  },
  {
    name: 'TAS talk',
    channels: [
      { key: 'general', name: 'general', type: 'text', topic: 'Kacky Reloaded TAS chat' },
      { key: 'routing', name: 'routing', type: 'forum', default_reaction: '🧠',
        topic: 'One post per map: routes, skips, inputs and ideas. Title = map number.',
        tags: [...editionTags, tag('Skip found', '⚡'), tag('Untouched', '🆕'), tag('Impossible?', '💀')] },
      { key: 'help', name: 'tas-help', type: 'forum', default_reaction: '👍',
        topic: 'Stuck on a tool, a script or a replay? Ask here.',
        tags: [tag('Tools', '🛠️'), tag('Inputs', '⌨️'), tag('Replays', '📼'), tag('Validation', '🔍'), modTag('Solved', '✅')] },
      { key: 'clips', name: 'clips', type: 'text', topic: 'Fun fails, near misses and showcase clips' },
      { key: 'offtopic', name: 'off-topic', type: 'text', topic: 'Anything not Kacky' },
    ],
  },
  {
    name: 'Site',
    channels: [
      { key: 'feedback', name: 'site-feedback', type: 'forum', default_reaction: '👀',
        topic: `Bugs and ideas for ${SITE_URL}`,
        tags: [tag('Bug', '🐛'), tag('Idea', '💡'), tag('Wrong data', '📊'), modTag('Fixed', '✅'), modTag('Planned', '🗓️')] },
      { key: 'bots', name: 'bot-commands', type: 'text', topic: 'Bot commands go here' },
    ],
  },
  {
    name: 'Voice',
    channels: [
      { key: 'vc_lounge', name: 'Lounge', type: 'voice' },
      { key: 'vc_session', name: 'TAS session', type: 'voice' },
    ],
  },
  {
    name: 'Staff',
    overwrites: staffOnly,
    channels: [
      { key: 'staff', name: 'staff-chat', type: 'text' },
      { key: 'verify', name: 'verify-queue', type: 'text', topic: 'Runs waiting for a replay check' },
      { key: 'alerts', name: 'site-alerts', type: 'text', webhook: { name: 'Kacky alerts', secret: 'DISCORD_ALERT_WEBHOOK' },
        topic: 'Stale-data and pipeline alerts from GitHub Actions' },
      { key: 'modlog', name: 'mod-log', type: 'text', topic: 'Set as the AutoMod / safety alerts channel' },
    ],
  },
];

/** Posts the setup bot writes once into read-only channels (skipped when the channel already has messages). */
export const POSTS = {
  welcome: [
    '# Welcome to Kacky Reloaded TAS',
    'This is the home of **tool-assisted runs on the Kacky Reloaded maps** (Trackmania 2020, KR1 to KR7, 525 maps).',
    '',
    `- **Site**: ${SITE_URL}. Best TAS vs human WR on every map, updated every 10 minutes.`,
    '- **New runs**: <#new_tas> posts every TAS uploaded to TMTAS Exchange by itself.',
    '- **Show a run**: make a post in <#submit>, map number in the title.',
    '- **Plan a route**: <#routing> has one post per map.',
    '- **Stuck?** Ask in <#help>.',
    '',
    'Pick your ping roles in **Channels & Roles** at the top of the channel list. Read <#rules> first.',
  ].join('\n'),
  rules: [
    '# Rules',
    '1. **Be decent.** No harassment, slurs or drama. Disagree about runs, not people.',
    '2. **TAS is TAS.** Never pass a TAS off as a real-time run, here or anywhere else. Label clips clearly.',
    '3. **Credit people.** Name the runner and the mapper; do not repost someone else\'s run as your own.',
    '4. **No cheating help** for live servers, ranked or leaderboards. Tools talk is for TAS only.',
    '5. **Right channel.** Runs in <#submit>, route ideas in <#routing>, site bugs in <#feedback>.',
    '6. **Spoilers.** Put new skips on unfinished maps in `||spoiler||` tags if the mapper asks.',
    '7. **No spam or self-promo** outside <#clips> and <#compilations>. Streams and videos about Kacky TAS are welcome.',
    '8. **English** in the main channels, please, so everyone can follow.',
    '',
    'Staff may remove posts or time out members who break these. Questions: ping a Moderator.',
  ].join('\n'),
  links: [
    '# Links',
    `- Kacky Reloaded TAS site: ${SITE_URL}`,
    '- TMTAS Exchange (upload your TAS here so the site picks it up): https://tmtas.exchange',
    '- Trackmania.io (human WRs): https://trackmania.io',
    '- Trackmania Exchange (map downloads): https://trackmania.exchange',
    `- Site source: https://github.com/Kristiano55/Kacky-Reloaded-Project`,
  ].join('\n'),
};

/** Onboarding (Server Settings → Onboarding): only ping roles are self-assigned; TASer / Mapper are
 *  given by staff. Keys refer to ROLES / channel keys. */
export const ONBOARDING = {
  defaults: ['welcome', 'rules', 'announcements', 'links', 'new_tas', 'general', 'submit', 'routing', 'help'],
  prompts: [
    { title: 'Which pings do you want?', options: [
      { title: 'Every new TAS', roles: ['ping_tas'], emoji: '🔔' },
      { title: 'Only beaten best TASes', roles: ['ping_best'], emoji: '🏆' },
      { title: 'Events and compilations', roles: ['ping_event'], emoji: '📅' },
    ] },
    { title: 'What brings you here?', options: [
      { title: 'I make TASes', channels: ['help', 'routing', 'submit'], emoji: '🛠️' },
      { title: 'I build Kacky maps', channels: ['routing', 'feedback'], emoji: '🧱' },
      { title: 'I just watch', channels: ['clips', 'compilations'], emoji: '🍿' },
    ] },
  ],
};
