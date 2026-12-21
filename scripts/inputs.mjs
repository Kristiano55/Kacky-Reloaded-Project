// Replay input files between jobs (update.yml):
//   node scripts/inputs.mjs pack <dir>   new files in <dir> (not in git) -> `pack` in $GITHUB_OUTPUT (extract job, read-only)
//   node scripts/inputs.mjs save         $INPUTS_PACK -> checked, then written to data/inputs (save_inputs job)
//   node scripts/inputs.mjs prune        delete files whose run is no longer in data/tas.json (tas job)
import { readFile, writeFile, readdir, rm, appendFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pack, unpack, orphans } from './lib/inputs.mjs';

const DIR = 'data/inputs';
const [cmd, dir = DIR] = process.argv.slice(2);
const runIds = async () => Object.values(JSON.parse(await readFile('data/tas.json', 'utf8'))).flat().map((r) => String(r.id));
const idsIn = async (d) => (await readdir(d).catch(() => [])).filter((f) => /^\d+\.txt$/.test(f)).map((f) => f.slice(0, -4));

if (cmd === 'pack') {
  const fresh = execFileSync('git', ['ls-files', '--others', '--', dir], { encoding: 'utf8' }).split('\n').filter((f) => /\/\d+\.txt$/.test(f));
  const files = {};
  for (const f of fresh) files[f.match(/(\d+)\.txt$/)[1]] = await readFile(f, 'utf8');
  await appendFile(process.env.GITHUB_OUTPUT, `pack=${pack(files)}\n`);
  console.log(`inputs: ${fresh.length} new files`);
} else if (cmd === 'save') {
  const { files, rejected } = unpack(process.env.INPUTS_PACK, await runIds());
  await mkdir(DIR, { recursive: true });
  for (const [id, text] of Object.entries(files)) await writeFile(`${DIR}/${id}.txt`, text);
  console.log(`inputs: saved ${Object.keys(files).length}`);
  if (rejected.length) console.log(`::warning::inputs: ${rejected.length} files failed the check and were not saved`);
} else if (cmd === 'prune') {
  const gone = orphans(await idsIn(DIR), await runIds());
  for (const id of gone) await rm(`${DIR}/${id}.txt`);
  console.log(`inputs: removed ${gone.length} files of runs no longer listed`);
} else { console.error('usage: inputs.mjs pack|save|prune'); process.exit(1); }
