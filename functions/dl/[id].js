// Cloudflare Pages Function: /dl/<map number> downloads that map's .Map.Gbx.
// The file comes from Nadeo's map CDN (the same file Trackmania itself loads), not Trackmania Exchange,
// and is then kept in Cloudflare's edge cache, so later downloads are served from the nearest data centre.
// Being on the site's own address also lets the page's `download` attribute name the file "Kacky Reloaded #N.Map.Gbx".
// If Nadeo doesn't answer, the visitor is sent to the TMX download instead.
const NADEO = 'core.trackmania.nadeo.live';
const KEEP = 60 * 60 * 24 * 30; // a map file never changes under the same map id

let maps = null; // data/maps.json, kept while this worker instance lives
async function mapFor(id, env, url) {
  if (!maps) {
    const r = await env.ASSETS.fetch(new URL('/data/maps.json', url));
    if (!r.ok) return null;
    maps = await r.json();
  }
  return maps.find((m) => m.id === id) || null;
}

export async function onRequestGet({ params, request, env, waitUntil }) {
  const url = new URL(request.url);
  const id = /^\d{1,4}$/.test(params.id) ? +params.id : 0;
  const m = id ? await mapFor(id, env, url) : null;
  if (!m) return new Response('No such map', { status: 404 });

  const cache = caches.default, key = new Request(new URL(`/dl/${id}`, url));
  const hit = await cache.match(key);
  if (hit) return hit;

  const tmx = m.tmx ? `https://trackmania.exchange/mapgbx/${m.tmx}` : null;
  let src = null;
  try { src = new URL(m.file); } catch { /* no usable Nadeo link */ }
  if (src?.host === NADEO) {
    try {
      const r = await fetch(src, { cf: { cacheTtl: KEEP, cacheEverything: true }, signal: AbortSignal.timeout(15_000) });
      if (r.ok) {
        const res = new Response(r.body, {
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': `attachment; filename="Kacky Reloaded #${id}.Map.Gbx"`,
            'cache-control': `public, max-age=${KEEP}, immutable`,
          },
        });
        waitUntil(cache.put(key, res.clone()));
        return res;
      }
    } catch { /* fall through to TMX */ }
  }
  return tmx ? Response.redirect(tmx, 302) : new Response('Map file unavailable, try again later', { status: 502 });
}
