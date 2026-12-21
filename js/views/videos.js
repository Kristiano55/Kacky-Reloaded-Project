// Videos view: every clip from the tracker sheet and from runs on TMTAS Exchange, filtered by edition.
import { $, store, state, edColor, mapById } from '../store.js';
import { videoGrid } from '../html.js';

let drawn = null; // the HTML in #videosView: an unchanged list keeps its DOM, so a playing video isn't cut off
export function renderVideos() {
  const list = store.videos.filter((v) => !state.ed || mapById(v.map)?.ed === state.ed);
  const html = list.length
    ? `<div class="scope" style="--c:${edColor(state.ed)}">${state.ed ? 'KR' + state.ed + ' videos' : 'Videos'} · ${list.length}</div>${videoGrid(list)}`
    : `<div class="panel"><h2>Videos</h2><p class="muted">No videos ${state.ed ? 'for KR' + state.ed + ' ' : ''}yet. Attach a video when uploading a run to TMTAS Exchange, or add a YouTube, Twitch, Medal, Streamable or .mp4 link in the tracker sheet's <b>Video link</b> column, and it shows up here.</p></div>`;
  if (html !== drawn) $('#videosView').innerHTML = drawn = html;
}
