// Checks data/ before it is committed or deployed (see validateData in lib/guards.mjs).
//   node scripts/validate_data.mjs                      check only; exit 1 on a problem (deploy job)
//   node scripts/validate_data.mjs --against HEAD --revert
//       also compare with the last commit; on a problem, put data/ back as it was in that commit
//       so nothing is saved or deployed, and exit 0 so the 30-minute loop keeps going (data job)
//   --allow-deletions   a map may lose all its runs (manual full TMTAS re-check)
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { validateData } from './lib/guards.mjs';
import { guardAlert } from './lib/guard_alert.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const read = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return null; } };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

const against = arg('--against');
let prevTas = null, prevWr = null;
if (against) { try { prevWr = JSON.parse(git('show', `${against}:data/wr.json`)); } catch { prevWr = null; } }
if (against && !process.argv.includes('--allow-deletions')) { try { prevTas = JSON.parse(git('show', `${against}:data/tas.json`)); } catch { prevTas = null; } }

const errs = validateData({ maps: await read('data/maps.json'), tas: await read('data/tas.json'), wr: await read('data/wr.json'), prevTas, prevWr });
if (!errs.length) { console.log('data ok'); process.exit(0); }

for (const e of errs.slice(0, 20)) console.log(`::error::${e}`);
if (errs.length > 20) console.log(`::error::…and ${errs.length - 20} more`);
if (process.argv.includes('--revert') && against) {
  git('checkout', against, '--', 'data');
  git('clean', '-fdq', 'data');
  // runs dropped by the restore come back on the next full TMTAS sweep: make it the next run
  const st = await read('.state/tmtas_state.json');
  if (st) { st.lastFull = 0; await writeFile('.state/tmtas_state.json', JSON.stringify(st)); }
  console.log(`data failed checks: restored data/ from ${against}, nothing will be saved or deployed`);
  await guardAlert('validate', `${errs.slice(0, 5).join('; ')}. The last good data was kept.`);
  process.exit(0);
}
process.exit(1);
