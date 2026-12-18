// One-off: renders icons/og.jpg, the 1200x630 link-preview image of the home page, with Playwright.
// Re-run after a design change:  node scripts/og_card.mjs   (needs the playwright package)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright'); // also found via NODE_PATH (global install)

const root = pathToFileURL(process.cwd() + '/').href;
const ED = ['#ffffff', '#5bff8a', '#3da5ff', '#ff4d6d', '#b06bff', '#ffc83d', '#35e0ff'];
const PICK = [1, 120, 190, 270, 340, 420, 500]; // one map from each edition
const maps = JSON.parse(readFileSync('data/maps.json', 'utf8'));
const strips = PICK.map((id, i) => {
  const m = maps.find((x) => x.id === id);
  return `<div class="s" style="--c:${ED[(m?.ed || i + 1) - 1]};background-image:url(${root}thumbs/${id}.webp)"><b>KR${m?.ed || i + 1}</b></div>`;
}).join('');

const html = `<!DOCTYPE html><html><head><style>
@font-face{font-family:Disp;src:url(${root}fonts/chakra-petch-latin-700-italic.woff2)}
@font-face{font-family:Disp6;src:url(${root}fonts/chakra-petch-latin-600-normal.woff2)}
@font-face{font-family:Mono;src:url(${root}fonts/jetbrains-mono-latin-400-normal.woff2)}
@font-face{font-family:Inter;src:url(${root}fonts/inter-latin-400-normal.woff2)}
html,body{margin:0;width:1200px;height:630px;background:#07080c;color:#e9ecf4;overflow:hidden}
.l{position:absolute;left:72px;top:0;bottom:0;width:600px;display:flex;flex-direction:column;justify-content:center}
.eye{font:16px Mono;color:#8a93a8;display:flex;align-items:center;gap:10px}
.eye i{width:10px;height:10px;border-radius:50%;background:#c6ff3d}
h1{font:96px/.92 Disp;margin:22px 0 22px;letter-spacing:-.02em;text-transform:uppercase}
h1 span{color:#c6ff3d;margin:0 .06em} h1 em{font-style:normal;-webkit-text-stroke:2.5px #c6ff3d;color:transparent;display:block}
p{font:24px/1.4 Inter;color:#8a93a8;margin:0;max-width:520px}
.r{position:absolute;right:-50px;top:18px;bottom:18px;width:500px;display:flex;flex-direction:column;gap:10px;transform:skewX(-8deg)}
.s{flex:1;background-size:cover;background-position:center;border-left:5px solid var(--c);box-shadow:inset 0 -40px 30px -20px #000c;border-radius:6px;position:relative;filter:saturate(.9)}
.s b{position:absolute;right:100px;bottom:6px;font:22px Disp6;color:var(--c);text-shadow:0 2px 10px #000}
.r:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#07080c 0,transparent 22%)}
</style></head><body>
<div class="l"><div class="eye"><i></i>Trackmania 2020 · Tool-assisted</div>
<h1>Kacky<span>/</span><em>Reloaded</em></h1>
<p>All 525 maps, KR1 to KR7. Live world records against the best TAS runs.</p></div>
<div class="r">${strips}</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// a file:// page, so it may load the local fonts and thumbnails
writeFileSync('.og_card.html', html);
await page.goto(root + '.og_card.html', { waitUntil: 'networkidle' });
rmSync('.og_card.html');
await page.evaluate('document.fonts.ready');
await page.screenshot({ path: 'icons/og.jpg', type: 'jpeg', quality: 85 });
await browser.close();
console.log('icons/og.jpg written');
