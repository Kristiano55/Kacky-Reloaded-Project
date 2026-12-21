// Extracted replay inputs (data/inputs/<replay id>.txt) travel from the read-only `extract` job to the job that commits
// them as one text value, and everything in it is checked again there: replays are files uploaded by strangers.
import { Buffer } from 'node:buffer';
import { gzipSync, gunzipSync } from 'node:zlib';

const LINE = /^-?\d+ (seed -?\d+|accel [01]|brake [01]|steer (left|right|-?\d+)|respawn|horn)$/;
export const MAX_FILE = 1_000_000;
/** One environment variable holds at most 128 KB on Linux; what doesn't fit is extracted again next run. */
export const MAX_PACK = 100_000;

/** Is this the text of an inputs file: only known commands, one per line? */
export const validInputs = (text) => typeof text === 'string' && text.length > 0 && text.length <= MAX_FILE
  && text.trimEnd().split('\n').every((l) => LINE.test(l));

/** { id: text } -> base64 text, leaving files out from the end until it fits. '' when there is nothing. */
export function pack(files, max = MAX_PACK) {
  for (let list = Object.entries(files); list.length; list = list.slice(0, Math.floor(list.length / 2))) {
    const s = gzipSync(JSON.stringify(Object.fromEntries(list))).toString('base64');
    if (s.length <= max) return s;
  }
  return '';
}

/** The packed files that are safe to save: a listed replay id and valid inputs. -> { files, rejected } */
export function unpack(text, ids) {
  const known = new Set([...ids].map(String)), files = {}, rejected = [];
  const all = JSON.parse(gunzipSync(Buffer.from(text, 'base64'), { maxOutputLength: 50_000_000 }).toString('utf8'));
  for (const [id, t] of Object.entries(all)) {
    if (/^\d+$/.test(id) && known.has(id) && validInputs(t)) files[id] = t; else rejected.push(id);
  }
  return { files, rejected };
}

/** Input files whose run is no longer listed. Empty when that would be more than 20 files and a fifth of them all:
 *  then the run list is more likely broken than the runs deleted. */
export function orphans(fileIds, runIds) {
  const known = new Set([...runIds].map(String));
  const gone = fileIds.filter((id) => !known.has(String(id)));
  return gone.length > 20 && gone.length > fileIds.length / 5 ? [] : gone;
}
