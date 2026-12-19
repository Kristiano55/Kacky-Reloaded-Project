// Cloudflare Pages Function for "/" only (Pages routes nothing else here; GitHub Pages ignores this folder).
// A shared app link like /?ed=3&map=221 or /?player=Name gets that map's / player's preview card
// (Discord, etc.), taken from the matching m/<n>.html or p/<slug>.html share page built by scripts/build_pages.mjs.
// Any other request, or a missing share page, gets index.html unchanged.
const slug = (n) => String(n).replace(/[^A-Za-z0-9._-]/g, (c) => '_' + c.codePointAt(0).toString(16)); // same as js/format.js

// the tags a preview card is made of
const CARD = /<meta (?:property="og:|name="twitter:|name="description")[^>]*>/g;

export async function onRequestGet({ request, env, next }) {
  const url = new URL(request.url);
  const map = url.searchParams.get('map'), player = url.searchParams.get('player');
  const share = map && /^\d+$/.test(map) ? `/m/${map}` : player ? `/p/${slug(player)}` : null;
  const res = await next();
  if (!share || !res.ok || !(res.headers.get('content-type') || '').includes('text/html')) return res;

  const page = await env.ASSETS.fetch(new URL(share, url));
  if (!page.ok) return res;
  const card = (await page.text()).match(CARD);
  if (!card) return res;

  // drop the home page's card tags, then add the share page's
  const out = new HTMLRewriter()
    .on('meta[property^="og:"], meta[name^="twitter:"], meta[name="description"]', { element: (e) => e.remove() })
    .on('head', { element: (e) => e.append(card.join('\n'), { html: true }) })
    .transform(res);
  const headers = new Headers(out.headers);
  headers.delete('etag'); headers.delete('content-length');
  return new Response(out.body, { status: out.status, headers });
}
