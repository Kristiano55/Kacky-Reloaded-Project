# Kacky Reloaded Project

A live TAS tracker for **Kacky Reloaded** (Trackmania 2020): all 525 maps from KR1 (1/3) to KR7 (3/3).

- **Human world records** come from [Trackmania.io](https://trackmania.io/#/clubs/3074) (the KACKY club campaigns): maps whose WR changed in the last 30 days every run, the rest 130 per run, oldest check first (`WR_PER_RUN`)
- **TAS runs** come from [TMTAS Exchange](https://tmtas.exchange): 1 request per refresh lists new uploads; only maps with new uploads are re-fetched (full sweep once a day)
- **Inputs:** every run's inputs are extracted from its replay (with [GBX.NET](https://github.com/BigBang1112/gbx-net)) into `data/inputs/<replayId>.txt`, in the same TM2020 format as the TMTAS Input Extractor (`<ms> accel 1`, `<ms> steer -52`, …). On the site: open a map → **⌨ Inputs** → Copy.

## How it works

```
Trackmania.io ──┐                               ┌──► data/*.json ──► website (Cloudflare Pages)
TMTAS Exchange ─┼─► scripts/update.mjs ─────────┤
Google Sheet ───┘   scripts/gsheet_sync.mjs     └──► data/inputs/*.txt   (tools/extract, GBX.NET)
                         ▲                                   │
       .github/workflows/update.yml, every 10 min            └──► deploy: scripts/build_pages.mjs (share pages, sheet feeds)
```

The data job commits only when a record actually changes. Cloudflare Pages builds every push to main with `npm run pages`, which runs the syntax check, the tests and the data check first: if one fails, the last good site stays up. A new TAS makes two commits (times, then inputs); the first carries `[CF-Pages-Skip]` so only one build is used of the free plan's 500 a month.

**What a visitor downloads:** `index.html` with the minified stylesheet inside, one minified JS bundle, one data file (`data/site.json`, preloaded) and self-hosted fonts, all from the same server. Card thumbnails are 640×180 WebP copies (`thumbs/`, made once per map by the data job) and load only as you scroll. The live TMTAS check on a map page is cached for 5 minutes.

## Project structure

| Path | What it is |
|---|---|
| `index.html`, `style.css` | The page shell and all styling |
| `js/main.js` | Entry point: loads data, wires controls, one click handler for the whole page (`data-action`, `data-player`) |
| `js/format.js` | Pure helpers (`fmt`, `fmtGap`, `esc`, `slug`, …), shared with the Node scripts |
| `js/embed.js` | Video link → embeddable player (YouTube, Twitch, Medal, Streamable, files) |
| `js/model.js` | Data model: build, filter and summarise maps (pure, unit-tested) |
| `js/store.js` | Shared browser state and constants |
| `js/router.js` | URL ⇄ state (`?ed=&view=&f=&sort=&q=`), map/profile pages as history steps (`#map-N`, `#player-X`) |
| `js/html.js` | Shared HTML pieces: player links, tags, video cards, copy buttons |
| `js/views/*.js` | One file per part of the page: overview, grid, latest, timeline, mapPage, playerPage, stats, videos |
| `scripts/update.mjs` | Fetches WRs (Trackmania.io, rate-limited, oldest first) and TAS runs (TMTAS, incremental); `--tas-only` / `--wr-only` run one half (WR sweep skipped if < `WR_MIN_GAP_MIN` min since the last) |
| `scripts/lib/discord.mjs` | Posts new TAS runs to Discord (repo secret `DISCORD_TAS_WEBHOOK`; skipped when unset) |
| `scripts/stale_check.mjs` | Hourly (`stale.yml`): when updating fails (no successful refresh, or TMTAS / Trackmania.io not answering, for 6 h; or the live site stuck on an old commit), opens one `stale-data` issue and posts to Discord (repo secret `DISCORD_ALERT_WEBHOOK`, separate from the new-TAS one; no Discord post when unset); closes it on recovery |
| `scripts/gsheet_sync.mjs` | Reads tags and videos from the Google Sheet |
| `scripts/build_pages.mjs` | Share pages `m/`, `p/` and the CSV feeds the sheet imports (deploy time, not committed) |
| `scripts/bundle.mjs` | Deploy: builds `_site/` (esbuild bundle + minified CSS + only the files visitors need) |
| `scripts/cache_bust.mjs` | Deploy: stamps every asset URL with the commit |
| `scripts/hero.py` | By hand: the hero background strips (`thumbs/hero-*`), cut from `og/` |
| `scripts/thumbs.py` | Data job: 640×180 WebP card thumbnails (Pillow), once per map |
| `fonts/` | Self-hosted Chakra Petch, Inter, JetBrains Mono (Latin subset, SIL OFL) |
| `scripts/lib/` | Pure script helpers (CSV, cache-busting), unit-tested |
| `tools/extract/` | C# (GBX.NET) TM2020 input extractor, same output format as the TMTAS Input Extractor |
| `tests/` | `node --test` unit and end-to-end tests (no dependencies) |

**Conventions**
- No build step and no dependencies for the site: plain ES modules.
- Anything from outside (names, links, sheet cells) goes through `esc()`; interactivity uses `data-action` attributes handled in `main.js`, never inline `onclick` with data in it.
- Logic that can be pure lives in `js/model.js`, `js/format.js` or `scripts/lib/` and gets a test.

## Development

```bash
npm test               # unit + end-to-end tests (Node 20+, no install needed)
npm run check          # syntax-check every JS file
npm run lint           # ESLint (no install needed)
npm run bundle         # build the production site into _site/ (what gets deployed)
npm run serve          # serve the site locally, open http://localhost:3000
npm run update         # refresh WRs + TAS runs (Trackmania.io is rate-limited: ~3–4 min)
npm run sync-sheet     # read tags/videos from the Google Sheet
npm run build          # build share pages and sheet feeds
```
Pull requests run `npm run check`, `npm run lint` and `npm test` (`.github/workflows/ci.yml`).

## Adding a TAS run

Upload the replay to **[tmtas.exchange/upload](https://tmtas.exchange/upload)**. The site picks it up on the next refresh, or straight away when someone opens that map.

## Runs on its own (no paid services)

| What | Where | Free limit |
|---|---|---|
| Data job (TAS + WR refresh) and deploy | GitHub Actions (`update.yml`) | unlimited minutes on public repos |
| Hosting | Cloudflare Pages (kacky.pages.dev); the old GitHub Pages address only forwards there | 500 builds/month |
| 10-min trigger (GitHub's own cron fires only every few hours) | Cloudflare Worker `kacky-cron` ([`worker/`](worker/README.md)) | 100k requests/day |
| Backup trigger + sheet sync | Google Sheet watchdog ([`sheet/webhook.gs`](sheet/webhook.gs)): starts `update.yml` if nothing ran for 15 min, `stale.yml` hourly, re-enables both daily | Apps Script quotas (20k fetches/day) |
| New-TAS and stale-data posts | Discord webhooks | — |

**Two tokens expire and need renewing:** the Worker's `GH_TOKEN` secret and the sheet's token (**Kacky → Set GitHub token**). You're warned by an email + **Alerts** tab row from the sheet 14 days before its token expires (or when it's rejected), and by the stale-data issue / Discord post (with likely causes) when data stops updating.

**1-minute health check:** the Actions tab shows `Update data` runs every ~10 min; the site footer's "Last new record" is recent; the sheet's **Kacky → Status** shows the last watchdog check and token expiry.

Dependabot opens one PR a month bumping the workflow actions: merge it. A weekly **Lighthouse** run (`lighthouse.yml`) writes scores to the run summary and warns below 90.

Site extras: open tabs refresh themselves (checked every 5 min) when new data deploys; the site is installable as an app (web manifest); unknown URLs get a 404 page.

## Tracker sheet (Google Sheets)

[Kacky Reloaded TAS Tracker](https://docs.google.com/spreadsheets/d/1sZ8D3ALu3Ex7AUxqpjJlUAXCA4NVRdZ8VCrsmqW4lvw/edit) (view-only link; editors are invited by the owner).

- **Maps tab:** WR / TAS columns import themselves from this site (`data/sheet_core.csv`, `data/sheet_extra.csv`, generated at deploy). People fill in **Cut**, **Rating**, **Video link** and **Video title**.
- **Compilations tab:** videos not tied to one map.
- **Main tab:** progress, per-edition time saved, cut counts, ratings and a TAS'er leaderboard.
- Every 10 min the tas job reads those columns (`scripts/gsheet_sync.mjs`, CSV export, no credentials) into `data/classify.json` and `data/videos.json`.
- A tag or video remembers which TAS it was added for. When a faster TAS replaces that run, it turns red in the sheet and the site stops showing it as current.

### Auto-refresh and Alerts tab ([`sheet/webhook.gs`](sheet/webhook.gs))

Google caches `IMPORTDATA` for ~1 h. To pick up new runs within 5 min: open the sheet, **Extensions → Apps Script**, paste `sheet/webhook.gs`, save, reload the sheet, then **Kacky → Install auto-refresh (every 5 min)**. It checks the site's `data/version.json` (a hash of the CSV feeds) and re-imports only when the feeds changed. No secret needed. **Kacky → Refresh feeds now** forces it.

Optional webhook: **Deploy → New deployment → Web app** (Execute as: Me, Who has access: Anyone) and add the web app URL as the repo secret `SHEET_WEBHOOK`. Then alerts are logged on an **Alerts** tab, newest first: new TAS runs (same as the Discord post) and stale-data alerts / recoveries. The tab keeps the newest 1000 rows. Without the secret nothing is sent. Keep the URL private, like the Discord webhook. To refuse posts from anyone else who gets hold of it, add a long random value as the repo secret `SHEET_WEBHOOK_KEY`, then paste the same value in the sheet under **Kacky → Set webhook key**.

With a GitHub token set, `poll()` also runs the watchdog described above. After pasting a new version of the script, run **Kacky → Install auto-refresh** again and, if you use the web app, **Deploy → Manage deployments → New version**.

Score = average of Great 100 · Good 75 · Okay 50 · Meh 25.

## Share links

`/m/<map #>.html` and `/p/<player>.html` carry link-preview tags (thumbnail, WR vs TAS) for Discord and others, then redirect to the site. Use **🔗 Copy link** on a map or profile.

## Player profiles

Click any player name (map page, Stats tab) or go to `#player-<name>`: best TASes, time saved, cuts, ratings, per-edition breakdown, every run and any human WRs they hold.

## Campaign IDs (club 3074)

| | 1/3 | 2/3 | 3/3 |
|---|---|---|---|
| KR1 | 4398 | 4399 | 4400 |
| KR2 | 13182 | 13183 | 13184 |
| KR3 | 29580 | 29581 | 29583 |
| KR4 | 50111 | 50112 | 50113 |
| KR5 | 81240 | 81241 | 81242 |
| KR6 | 114976 | 114977 | 114978 |
| KR7 | 164289 | 164293 | 164294 |
