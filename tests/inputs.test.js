import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { validInputs, pack, unpack, orphans } from '../scripts/lib/inputs.mjs';

const OK = '0 seed 12\n0 accel 1\n120 steer left\n130 steer -45\n900 accel 0\n';

test('every saved inputs file passes the check', () => {
  for (const f of readdirSync('data/inputs')) assert.ok(validInputs(readFileSync(`data/inputs/${f}`, 'utf8')), f);
});

test('pack/unpack keeps only listed runs with valid inputs', () => {
  const { files, rejected } = unpack(pack({ 1: OK, 2: '<script>x</script>', 3: OK, '../../x': OK }), [1, 2]);
  assert.deepEqual(files, { 1: OK });
  assert.deepEqual(rejected.sort(), ['../../x', '2', '3']);
  assert.equal(pack({}), '');
});

test('pack stays under the size limit by leaving files out', () => {
  const s = pack({ 1: OK, 2: OK + '1000 horn\n' }, pack({ 1: OK }).length);
  assert.deepEqual(Object.keys(unpack(s, [1, 2]).files), ['1']);
});

test('orphans: files of delisted runs, but nothing when the run list looks broken', () => {
  assert.deepEqual(orphans(['1', '2', '3'], [1, 3]), ['2']);
  assert.deepEqual(orphans(Array.from({ length: 50 }, (_, i) => String(i)), []), []);
});
