// Preloaded with `node --import` in script tests: answers fetch() from files instead of the network.
// MOCK_FETCH='{"gid=0":"/path/maps.csv","gid=20":"/path/comp.csv"}'  (first key found in the URL wins)
// MOCK_FETCH_FLAKY=N: the first N requests fail (503 + HTML error page), to exercise retries.
import { readFileSync } from 'node:fs';
const routes = JSON.parse(process.env.MOCK_FETCH || '{}');
let flaky = Number(process.env.MOCK_FETCH_FLAKY || 0);
globalThis.fetch = async (url) => {
  if (flaky-- > 0) return { ok: false, status: 503, text: async () => '<html>error</html>', json: async () => ({}) };
  const key = Object.keys(routes).find((k) => String(url).includes(k));
  if (!key) return { ok: false, status: 404, text: async () => 'not found', json: async () => ({}) };
  const body = readFileSync(routes[key], 'utf8');
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
};
