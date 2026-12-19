// Cache-busting helpers (see scripts/cache_bust.mjs).
export const stampHtml = (html, ver) => html.replaceAll('?v=dev', `?v=${ver}`);
/** Add ?v=<ver> to relative ES module imports: from './x.js' / import('../y.js') */
export const stampImports = (src, ver) =>
  src.replace(/(\bfrom\s+|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g, `$1$2$3?v=${ver}$2`);
/** sw.js names its cache after VERSION: `const VERSION = 'dev';` -> the deployed commit. */
export const stampSw = (src, ver) => {
  const out = src.replace(/^const VERSION = '[^']*';/m, `const VERSION = '${ver}';`);
  if (out === src && !src.includes(`const VERSION = '${ver}';`)) throw new Error('stampSw: VERSION line not found');
  return out;
};

/** Content-hash stamping: each `path?v=dev` in the HTML gets `?v=<hash of that file>` (via `hashOf(path)`,
 *  null when the file is missing: then `fallback`). Unchanged files keep their URL across deploys, so a
 *  data-only deploy doesn't make visitors download the app again. */
export const stampHtmlByContent = (html, hashOf, fallback) =>
  html.replace(/((?:src|href)=")([^"?]+)\?v=dev"/g, (_, a, path) => `${a}${path}?v=${hashOf(path) || fallback}"`);
