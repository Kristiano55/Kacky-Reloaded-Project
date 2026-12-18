# kacky-cron (Cloudflare Worker)

GitHub's scheduled runs fire only every 5 to 7 hours on this repo. This free-tier Worker
dispatches `update.yml` every 10 minutes and `stale.yml` once an hour (at :10) through the
GitHub API. The GitHub `schedule:` lines stay as a fallback; extra runs just queue behind
each job's concurrency group.

## Setup (once)

1. **GitHub token**: github.com → Settings → Developer settings → Fine-grained tokens →
   Generate. Repository access: only `Kristiano55/Kacky-Reloaded-Project`.
   Permissions: **Actions: Read and write** (Metadata: read is added automatically).
   Pick an expiry you'll remember to renew.
2. **Deploy** (Node 20+):
   ```sh
   cd worker
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GH_TOKEN   # paste the token
   ```
   Or in the dashboard: Workers & Pages → Create → Hello World, paste `index.mjs`,
   add the secret `GH_TOKEN` under Settings → Variables, and a Cron Trigger `*/10 * * * *`.
3. **Check**: `npx wrangler tail` and wait for the next :x0 minute, or look at
   the Actions tab for a "workflow_dispatch" run of *Update data & deploy*.

## Cost

144 cron runs a day, 1–2 GitHub calls each, well under 10 ms CPU. Free tier allows
100,000 requests/day and 5 Cron Triggers per account; this uses 1.

## Rollback

`npx wrangler delete` (or delete the Worker in the dashboard). GitHub's own cron keeps running.
If the token leaks, revoke it on GitHub; the Worker then fails harmlessly.
