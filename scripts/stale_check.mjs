// Hourly stale-data alert (.github/workflows/stale.yml). One alert per stale episode:
// an open issue labelled `stale-data` is the state. Stale + no issue -> open it and post to Discord;
// stale + issue -> nothing; fresh + issue -> comment and close. Always exits 0 (an alert, not a check).
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, DISCORD_ALERT_WEBHOOK (else DISCORD_TAS_WEBHOOK, else no post),
// SHEET_WEBHOOK (optional: logs the alert and the recovery on the sheet's Alerts tab).
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { postWebhook } from './lib/discord.mjs';
import { postSheet, alertEvent } from './lib/sheet.mjs';
import { LABEL, refreshCandidates, latestFailedRun, dataJobDone, staleness, decide, alertBody, issueTitle, issueBody, recoveredComment } from './lib/stale.mjs';

export async function run({ env = process.env, fetch: f = globalThis.fetch, now = Date.now(), dataFile = 'data/updated.json', post = postWebhook, sheet = postSheet } = {}) {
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

  const { stale, reasons } = staleness({ lastRefresh, lastData, now });
  const action = decide({ stale, openIssue });
  console.log(`stale: last refresh ${lastRefresh || 'none'}, data ${lastData || 'none'} -> ${stale ? 'STALE' : 'fresh'}, ${action}`);
  for (const r of reasons) console.log('  ' + r);

  try {
    if (action === 'open') {
      // the label must exist or GitHub drops it, and the next run would alert again
      await gh('/labels', 'POST', { name: LABEL, color: 'd93f0b', description: 'Opened and closed by the stale-data check' }).catch((e) => { if (e.status !== 422) throw e; });
      const issue = await gh('/issues', 'POST', { title: issueTitle(), body: issueBody(reasons, { repo, failedRun }), labels: [LABEL] });
      console.log(`stale: opened issue #${issue.number}`);
      const hook = env.DISCORD_ALERT_WEBHOOK || env.DISCORD_TAS_WEBHOOK;
      if (hook) await post(hook, alertBody(reasons, { repo, failedRun }));
      else console.log('stale: no Discord webhook set, not posting');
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
