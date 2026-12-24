// Hourly stale-data alert (.github/workflows/stale.yml). One alert per stale episode:
// an open issue labelled `stale-data` is the state. Stale + no issue -> open it and post to Discord;
// stale + issue -> nothing; fresh + issue -> comment and close. Always exits 0 (an alert, not a check).
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, DISCORD_ALERT_WEBHOOK (unset = no Discord post; never the new-TAS webhook),
// SHEET_WEBHOOK (optional: logs the alert and the recovery on the sheet's Alerts tab).
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { postWebhook } from './lib/discord.mjs';
import { postSheet, alertEvent } from './lib/sheet.mjs';
import { LABEL, refreshCandidates, latestFailedRun, dataJobDone, staleness, liveLag, decide, alertBody, issueTitle, issueBody, recoveredComment } from './lib/stale.mjs';
import { SITE_URL } from './lib/site_url.mjs';

/** What the main site serves now (its data/version.json), or null when it can't be read. */
const liveVersion = (f) => f(`${SITE_URL}/data/version.json?t=${Date.now()}`, { signal: globalThis.AbortSignal.timeout(20_000) })
  .then((r) => (r.ok ? r.json() : null)).catch(() => null);
/** main's newest commit, asked from GitHub at check time. The checkout (GITHUB_SHA) can be older:
 *  a dispatched run that sat queued for 20+ min once compared the live site against a stale sha. */
const headCommit = (gh) => gh('/commits/main').then((c) => ({ sha: c.sha, at: c.commit.committer.date })).catch(() => null);

// Run state the update jobs keep in the Actions cache; stale.yml restores it to these two folders.
const STATE_FILES = { tas: '.state/tmtas_state.json', wr: '.state-wr/wr_checked.json' };
/** When TMTAS Exchange and Trackmania.io last gave a usable answer (ISO), null when unknown. */
export async function sourceTimes({ tas, wr } = STATE_FILES) {
  const rd = (f) => readFile(f, 'utf8').then(JSON.parse).catch(() => ({}));
  const iso = (ms) => (ms > 0 ? new Date(ms).toISOString() : null);
  return { lastTas: iso((await rd(tas)).lastCheck * 1000), lastWr: iso(Math.max(0, ...Object.values(await rd(wr)))) };
}

// `live` / `head` (injectable for tests): the deployed site's version.json and main's newest commit.
// Only read in Actions (GITHUB_SHA set); elsewhere the live-site check is skipped.
export async function run({ env = process.env, fetch: f = globalThis.fetch, now = Date.now(), dataFile = 'data/updated.json', stateFiles = STATE_FILES, post = postWebhook, sheet = postSheet,
  live = env.GITHUB_SHA ? () => liveVersion(f) : async () => null, head } = {}) {
  const repo = env.GITHUB_REPOSITORY;
  if (!repo || !env.GITHUB_TOKEN) { console.log('stale: GITHUB_REPOSITORY / GITHUB_TOKEN not set, skipping'); return 'skip'; }
  const gh = async (path, method = 'GET', body) => {
    const res = await f(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw Object.assign(new Error(`GitHub ${method} ${path}: HTTP ${res.status}`), { status: res.status });
    return res.status === 204 ? null : res.json();
  };

  let lastRefresh = null, openIssue, failedRun = null;
  try {
    const { workflow_runs: runs } = await gh('/actions/workflows/update.yml/runs?per_page=50');
    failedRun = latestFailedRun(runs);
    // a finished run whose TAS job was skipped/failed did no refresh, so check that job (newest 10 at most)
    for (const r of refreshCandidates(runs).slice(0, 10)) {
      lastRefresh = dataJobDone((await gh(`/actions/runs/${r.id}/jobs`)).jobs);
      if (lastRefresh) break;
    }
    [openIssue] = await gh(`/issues?state=open&labels=${LABEL}&per_page=1`);
  } catch (e) { console.log(`stale: ${e.message}, can't tell, skipping`); return 'error'; }

  let lastData = null;
  try { lastData = JSON.parse(await readFile(dataFile, 'utf8')).at; } catch { /* missing = stale */ }

  const { lastTas, lastWr } = await sourceTimes(stateFiles);
  const { stale: dataStale, reasons } = staleness({ lastRefresh, lastData, lastTas, lastWr, now });
  const lag = liveLag({ live: await live(), head: await (head ? head() : headCommit(gh)), now, site: SITE_URL });
  if (lag) reasons.push(lag);
  const stale = dataStale || !!lag;
  const action = decide({ stale, openIssue });
  console.log(`stale: last refresh ${lastRefresh || 'none'}, TMTAS ${lastTas || 'unknown'}, Trackmania.io ${lastWr || 'unknown'}, data changed ${lastData || 'none'} -> ${stale ? 'STALE' : 'fresh'}, ${action}`);
  for (const r of reasons) console.log('  ' + r);

  try {
    if (action === 'open') {
      // the label must exist or GitHub drops it, and the next run would alert again
      await gh('/labels', 'POST', { name: LABEL, color: 'd93f0b', description: 'Opened and closed by the stale-data check' }).catch((e) => { if (e.status !== 422) throw e; });
      const issue = await gh('/issues', 'POST', { title: issueTitle(), body: issueBody(reasons, { repo, failedRun }), labels: [LABEL] });
      console.log(`stale: opened issue #${issue.number}`);
      const hook = env.DISCORD_ALERT_WEBHOOK;
      if (hook) await post(hook, alertBody(reasons, { repo, failedRun }));
      else console.log('stale: no Discord webhook set (DISCORD_ALERT_WEBHOOK), not posting');
      if (env.SHEET_WEBHOOK) await sheet(env.SHEET_WEBHOOK, alertEvent('Stale data', reasons, issue.html_url));
    } else if (action === 'close') {
      await gh(`/issues/${openIssue.number}/comments`, 'POST', { body: recoveredComment() });
      await gh(`/issues/${openIssue.number}`, 'PATCH', { state: 'closed', state_reason: 'completed' });
      console.log(`stale: closed issue #${openIssue.number}`);
      if (env.SHEET_WEBHOOK) await sheet(env.SHEET_WEBHOOK, alertEvent('Recovered', ['Data is updating again.'], openIssue.html_url));
    } else if (stale) console.log(`stale: already alerted (issue #${openIssue.number}), not posting again`);
  } catch (e) { console.log(`stale: ${e.message}`); return 'error'; }
  return action;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await run();
