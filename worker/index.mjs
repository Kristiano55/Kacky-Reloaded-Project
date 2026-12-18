// Cloudflare Worker (free tier): GitHub's own cron barely fires on this repo (every 5-7 h),
// so this Worker's Cron Trigger dispatches the workflows instead.
//   every 10 min        -> update.yml (TAS check, WR sweep when due, deploy)
//   once an hour (:10)  -> stale.yml  (stale-data alert)
// Secret GH_TOKEN: fine-grained token, this repo only, "Actions: Read and write". Set with `wrangler secret put GH_TOKEN`.

export const DEFAULTS = { REPO: 'Kristiano55/Kacky-Reloaded-Project', REF: 'main' };

/** Workflows to dispatch for a cron firing at `time` (ms). */
export function workflowsFor(time) {
  const list = ['update.yml'];
  if (new Date(time).getUTCMinutes() === 10) list.push('stale.yml');
  return list;
}

export async function dispatch(env, workflow, fetchImpl = fetch) {
  const repo = env.REPO || DEFAULTS.REPO;
  const res = await fetchImpl(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'kacky-cron-worker',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: env.REF || DEFAULTS.REF }),
  });
  // 204 (or 200 with run details on newer API versions) means queued
  if (!res.ok) throw new Error(`${workflow}: GitHub answered ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.status;
}

export async function run(env, time, fetchImpl = fetch) {
  if (!env.GH_TOKEN) throw new Error('GH_TOKEN secret is not set');
  const results = await Promise.allSettled(workflowsFor(time).map((w) => dispatch(env, w, fetchImpl)));
  const failed = results.filter((r) => r.status === 'rejected').map((r) => r.reason.message);
  if (failed.length) throw new Error(failed.join('; ')); // shows as a failed cron run in the Worker's logs
  return results.length;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env, event.scheduledTime));
  },
  // No public trigger: anyone could hit the URL. Health check only.
  async fetch() {
    return new Response('kacky-cron: dispatches update.yml every 10 min\n', { headers: { 'content-type': 'text/plain' } });
  },
};
