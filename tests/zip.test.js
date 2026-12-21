import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, zipParts } from '../js/zip.js';

test('crc32 matches the standard value', () => {
  assert.equal(crc32(new globalThis.TextEncoder().encode('hello')), 0x3610a686);
});

test('zipParts makes a zip that Python reads back intact', (t) => {
  const files = [
    { name: 'KR1/Kacky Reloaded #1.Map.Gbx', data: new Uint8Array([1, 2, 3, 250]) },
    { name: 'KR1/Kacky Reloaded #2.Map.Gbx', data: new globalThis.TextEncoder().encode('second file') },
  ];
  const bytes = Buffer.concat(zipParts(files).map((p) => Buffer.from(p)));
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  const f = join(mkdtempSync(join(tmpdir(), 'zip-')), 'a.zip');
  writeFileSync(f, bytes);
  let out;
  try {
    out = execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print("|".join(f"{i.filename}:{len(z.read(i))}" for i in z.infolist()))', f]).toString().trim();
  } catch (e) {
    if (e.code === 'ENOENT') return t.skip('python3 not installed');
    throw e;
  }
  assert.equal(out, 'KR1/Kacky Reloaded #1.Map.Gbx:4|KR1/Kacky Reloaded #2.Map.Gbx:11');
});
