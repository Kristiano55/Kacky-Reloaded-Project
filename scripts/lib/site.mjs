// Builds data/site.json: everything the page needs in one request, without fields it never reads.
// The page fills the dropped values back in (js/model.js buildMaps), so what it shows doesn't change.
import { replayUrl } from '../../js/model.js';

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== '').map((k) => [k, o[k]]));

/**
 * @param {object} d  { maps, wr, tas, classify, videos, dates, updated }
 * @param {(id: number) => boolean} hasThumb  whether thumbs/<id>.webp exists
 */
export function siteData({ maps = [], wr = {}, tas = {}, classify = {}, videos = [], dates = {}, updated = null }, hasThumb = () => false) {
  const runIds = new Set(Object.values(tas).flat().map((r) => String(r.id)));
  return {
    updated,
    maps: maps.map((m) => {
      const ts = hasThumb(m.id) ? 1 : 0;
      const w = wr[m.uid];
      return {
        id: m.id, ed: m.ed, uid: m.uid, ...(m.name === `Kacky Reloaded #${m.id}` ? {} : { name: m.name }), author: m.author, at: m.at, campaign: m.campaign,
        // the default name is filled back in by the page; the local WebP replaces the remote thumbnail; the download link uses TMX when the map has one
        ...(ts ? { ts } : { thumb: m.thumb }), ...(m.tmx ? { tmx: m.tmx } : { file: m.file }),
        // the WR rides along as [time, holder, date] instead of a separate object keyed by uid
        ...(w?.t ? { w: [w.t, w.by, ...(w.date ? [w.date] : [])] } : {}),
      };
    }),
    // replay links follow one pattern: drop them when they match it
    tas: Object.fromEntries(Object.entries(tas).map(([uid, runs]) => [uid, runs.map((r) => {
      const { replay, ...rest } = r;
      return replay === replayUrl(r.id) ? rest : r;
    })])),
    // tags flagged outdated are ignored by the page; it only reads cut and rating
    classify: Object.fromEntries(Object.entries(classify).filter(([, c]) => !c.outdated)
      .map(([uid, c]) => [uid, pick(c, ['cut', 'rating'])]).filter(([, c]) => Object.keys(c).length)),
    videos: videos.map((v) => ({ ...pick(v, ['map', 'url', 'title', 'runner', 'forTas']), ...(v.outdated ? { outdated: true } : {}) })),
    // upload dates only for runs the site lists
    dates: Object.fromEntries(Object.entries(dates).filter(([id]) => runIds.has(id))),
  };
}
