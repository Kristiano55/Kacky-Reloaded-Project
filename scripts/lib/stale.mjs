// Stale-data alert: pure logic for scripts/stale_check.mjs (unit-tested).
export const LABEL = 'stale-data';
const H = 3600e3;

const ago = (ms) => (ms < 48 * H ? `${Math.round(ms / H)} h` : `${Math.round(ms / (24 * H))} days`);
const time = (s) => { const t = Date.parse(s ?? ''); return Number.isNaN(t) ? null : t; };

/** Finished non-push update.yml runs, newest first (by updated_at). A run that failed later (e.g. its WR deploy)
 *  can still hold a successful data job, so dataJobDone decides; cancelled/skipped runs never refreshed. */
export const refreshCandidates = (runs) => (runs || [])
  .filter((r) => r.status === 'completed' && ['success', 'failure'].includes(r.conclusion)
    && r.event !== 'push' && time(r.updated_at) != null)
  .sort((a, b) => time(b.updated_at) - time(a.updated_at));

/** When the run's `data` job finished, or null if it didn't succeed (e.g. the gate stood down). */
export const dataJobDone = (jobs) => {
  const j = (jobs || []).find((x) => x.name === 'tas' || x.name === 'data'); // 'data' = before the TAS/WR split
  return j?.conclusion === 'success' ? j.completed_at : null;
};

/** Stale when updating fails: the last refresh finished > `hours` ago (or never), or a source hasn't answered for that long
 *  (`lastTas` / `lastWr`; the update runs still pass then, they just keep the old data). Null = unknown, no alarm.
 *  Data that simply hasn't changed is fine: some days bring no new records. */
export function staleness({ lastRefresh, lastData, lastTas = null, lastWr = null, now = Date.now(), hours = 6 }) {
  const reasons = [];
  const r = time(lastRefresh);
  if (r == null) reasons.push('No successful data refresh found in the recent update.yml runs.');
  else if (now - r > hours * H) reasons.push(`Last successful data refresh finished ${ago(now - r)} ago (${lastRefresh}).`);
  if (time(lastData) == null) reasons.push('data/updated.json is missing or unreadable.');
  for (const [name, at] of [['TMTAS Exchange', lastTas], ['Trackmania.io', lastWr]]) {
    const t = time(at);
    if (t != null && now - t > hours * H) reasons.push(`${name} last answered ${ago(now - t)} ago (${at}).`);
  }
  return { stale: reasons.length > 0, reasons };
}

/** 'open' a new alert, 'close' the open one, or 'none' (fresh, or already alerted). */
export const decide = ({ stale, openIssue }) => (stale ? (openIssue ? 'none' : 'open') : (openIssue ? 'close' : 'none'));

const actions = (repo) => `https://github.com/${repo}/actions/workflows/update.yml`;

const WORKER_README = 'https://github.com/Kristiano55/Kacky-Reloaded-Project/blob/main/worker/README.md';

/** Newest failed update.yml run's page, or null. */
export const latestFailedRun = (runs) => refreshCandidates(runs).find((r) => r.conclusion === 'failure')?.html_url || null;

/** Likely causes, most likely first, with where to look. */
export const likelyCauses = ({ failedRun } = {}) => [
  `The 10-min trigger stopped: the Cloudflare Worker \`kacky-cron\` token (GH_TOKEN) expired or the Worker isn't deployed. See ${WORKER_README}`,
  'The Google Sheet watchdog token expired: open the sheet, Kacky > Status (renew with Kacky > Set GitHub token).',
  `TMTAS Exchange or Trackmania.io is down${failedRun ? `: latest failed run ${failedRun}` : ' (check the latest failed update run)'}.`,
];

const causeLines = (o) => ['Likely causes:', ...likelyCauses(o).map((c, i) => `${i + 1}. ${c}`)];

/** Discord webhook body: plain text, no pings. */
export const alertBody = (reasons, { repo, failedRun }) => ({
  content: ['**Kacky Reloaded: site data is stale**', ...reasons.map((r) => `- ${r}`), `<${actions(repo)}>`,
    ...causeLines({ failedRun }).map((l) => l.replace(/(https:\/\/\S+?)([.:]?)(?=\s|$)/g, '<$1>$2'))].join('\n').slice(0, 1900),
  allowed_mentions: { parse: [] },
});

export const issueTitle = () => 'Site data is stale';

export const issueBody = (reasons, { repo, failedRun }) => [
  'The stale-data check found:', '', ...reasons.map((r) => `- ${r}`), '',
  `Update runs: ${actions(repo)}`, '',
  ...causeLines({ failedRun }), '',
  'This issue closes itself once data is updating again.',
].join('\n');

export const recoveredComment = () => 'Data is updating again. Closing.';

/** A reason when the main site (Cloudflare Pages, which builds on its own) still serves an older commit than
 *  main's newest one `minutes` after that commit: a failing build or the free plan's 500 builds a month used up.
 *  `live`: the site's data/version.json ({ sha }); `head`: { sha, at } of main. Null when fine or unknown. */
export function liveLag({ live, head, now = Date.now(), minutes = 40, site = 'the site' }) {
  const at = time(head?.at);
  if (!live?.sha || !head?.sha || at == null || head.sha.startsWith(live.sha) || now - at < minutes * 60e3) return null;
  return `${site} still serves commit ${live.sha}, ${Math.round((now - at) / 60e3)} min after main moved to ${head.sha.slice(0, 8)} (Cloudflare Pages build failing, or out of builds this month?).`;
}
