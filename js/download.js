// "Download KRn": every map file of an edition in one .zip, built in the browser.
// Each file comes from /dl/<n> (functions/dl/[id].js: Nadeo's CDN through Cloudflare's cache). One request
// per map keeps every Pages Function call far under Cloudflare's 50-subrequest limit.
import { zipParts } from './zip.js';
import { icon } from './html.js';

const AT_ONCE = 6;
let job = null; // { ed, done, total }

/** The button's text: progress while that edition is downloading. */
export const zipLabel = (ed, n) =>
  job?.ed === ed ? `Zipping KR${ed}… ${job.done}/${job.total}` : `${icon('download')} Download KR${ed} (${n} maps)`;
export const zipBusy = () => job != null;

async function getFile(id) {
  for (let tries = 0; tries < 2; tries++) {
    try {
      const r = await fetch(`dl/${id}`);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
    } catch { /* try again once */ }
  }
  return null;
}

/** Fetch the maps (6 at a time), zip them, save "Kacky Reloaded KRn.zip". `onTick` redraws the button. */
export async function downloadEdition(ed, maps, onTick) {
  if (job) return;
  job = { ed, done: 0, total: maps.length };
  onTick();
  const files = new Array(maps.length), missing = [];
  let next = 0;
  const worker = async () => {
    while (next < maps.length) {
      const i = next++, m = maps[i];
      const data = await getFile(m.id);
      if (data) files[i] = { name: `Kacky Reloaded KR${ed}/Kacky Reloaded #${m.id}.Map.Gbx`, data };
      else missing.push(m.id);
      job.done++;
      onTick();
    }
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    const got = files.filter(Boolean);
    if (!got.length) throw new Error('no files');
    if (missing.length) {
      got.push({ name: `Kacky Reloaded KR${ed}/missing.txt`, data: new globalThis.TextEncoder().encode(
        `These maps could not be downloaded right now. Get them from their map page:\n${missing.sort((a, b) => a - b).map((id) => `#${id}`).join('\n')}\n`) });
    }
    const url = URL.createObjectURL(new window.Blob(zipParts(got), { type: 'application/zip' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `Kacky Reloaded KR${ed}.zip` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: got.length - (missing.length ? 1 : 0), missing };
  } catch {
    return { ok: 0, missing: maps.map((m) => m.id) };
  } finally {
    job = null;
    onTick();
  }
}
