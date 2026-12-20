# Kacky Reloaded TAS Discord server

A brand-new server for Kacky Reloaded TAS, laid out in [`blueprint.mjs`](blueprint.mjs) and built by
[`setup.mjs`](setup.mjs) in about a minute. Discord doesn't let bots create servers any more, so you make
the empty server and the script fills it.

## Layout

| Category | Channels |
|---|---|
| **Start here** | `#welcome` · `#rules` · `#announcements` (followable) · `#links` (all read-only, pre-written) |
| **TAS feed** | `#new-tas` (site webhook posts every new TAS, followable from other servers) · `#records` |
| **Submissions** | `#submit-your-tas` forum (tags KR1–KR7, Best TAS, Side attempt, Needs replay, staff-only Verified / On the site) · `#compilations` |
| **TAS talk** | `#general` · `#routing` forum (one post per map) · `#tas-help` forum · `#clips` · `#off-topic` |
| **Site** | `#site-feedback` forum (Bug, Idea, Wrong data, Fixed, Planned) · `#bot-commands` |
| **Voice** | Lounge · TAS session |
| **Staff** (hidden) | `#staff-chat` · `#verify-queue` · `#site-alerts` (stale-data webhook) · `#mod-log` |

**Roles** (top to bottom): Admin, Moderator, TAS Verifier, Best TAS Holder (gold), TASer, Kacky Mapper,
plus three self-pick ping roles: New TAS ping, Best TAS ping, Event ping. Edition colours match the site.

**Onboarding** asks new members which pings they want and what brings them here (TASer / mapper / watcher),
so they only see the channels that matter to them. TASer and Mapper roles are given by staff.

## Setup (about 10 minutes)

1. **Make the server**: Discord → **+** → *Create My Own* → *For a club or community*. Name it
   *Kacky Reloaded TAS*.
2. **Turn on Community**: Server Settings → *Enable Community* → follow the steps (let it make its own
   rules/updates channels; the script repoints them and you can delete Discord's ones afterwards).
   Without this, forums and announcement channels become plain text channels.
3. **Make a setup bot**: https://discord.com/developers/applications → *New Application* → *Bot* →
   *Reset Token* and copy it. Then *OAuth2 → URL Generator*: scope `bot`, permission `Administrator`,
   open the URL and add it to the new server.
4. **Copy the server id**: User Settings → Advanced → Developer Mode on, then right-click the server → *Copy Server ID*.
5. **Run** (Node 20+, from the repo folder):
   ```sh
   DISCORD_TOKEN=xxx GUILD_ID=123 node discord/setup.mjs --dry-run   # shows what it would make
   DISCORD_TOKEN=xxx GUILD_ID=123 node discord/setup.mjs
   ```
   On Windows PowerShell: `$env:DISCORD_TOKEN="xxx"; $env:GUILD_ID="123"; node discord/setup.mjs`
6. **Wire the site to it**: the script prints two webhook URLs once. Put them in GitHub → repo Settings →
   Secrets and variables → Actions as `DISCORD_TAS_WEBHOOK` (new TAS posts) and `DISCORD_ALERT_WEBHOOK`
   (stale-data alerts). Replacing the old `DISCORD_TAS_WEBHOOK` moves the TAS feed to this server.
   Test it with the *Discord test post* workflow in the Actions tab.
7. **Remove the setup bot** (right-click → Kick) and reset its token. It's only needed for setup.

## By hand afterwards

- Server icon and banner (the site's `icons/` and `og/` images work).
- Server Settings → AutoMod: turn on *Block mention spam* and *Block suspected spam*, alerts to `#mod-log`.
- Give yourself **Admin**, and **TASer** / **Best TAS Holder** to the current runners on the site.
- Check Onboarding preview (Server Settings → Onboarding) and press *Save* if Discord asks.
- Make an invite that never expires from `#welcome` and add it to the site footer.

Re-running the script is safe: it only adds what's missing and never deletes anything.
