// Trackmania-style start countdown (3 · 2 · 1 · GO!) shown over the map page before a download starts.
// Three start lights fill in red one by one, then all turn green on GO. Click anywhere on it to skip.
// Skipped for visitors who ask for reduced motion.
import { REDUCED_MOTION } from './store.js';

const STEP = 650; // ms per number

/** Run the countdown over `host` (the open dialog), then call `go`. */
export function countdown(host, go) {
  if (REDUCED_MOTION || host.querySelector('.cd')) { go(); return; }
  const el = document.createElement('div');
  el.className = 'cd';
  el.setAttribute('role', 'status');
  el.innerHTML = '<div class="cd-lights"><i></i><i></i><i></i></div><div class="cd-n" aria-live="assertive"></div><div class="cd-hint">Click to skip</div>';
  host.append(el);
  const n = el.querySelector('.cd-n'), lights = el.querySelectorAll('.cd-lights i');
  let step = 0, timer = 0, done = false;
  const finish = (skip) => {
    if (done) return;
    done = true; clearTimeout(timer);
    host.removeEventListener('close', cancel);
    go();
    if (skip) { el.remove(); return; }
    setTimeout(() => el.classList.add('out'), 450);
    setTimeout(() => el.remove(), 800);
  };
  const cancel = () => { if (!done) { done = true; clearTimeout(timer); el.remove(); } };
  const tick = () => {
    if (step < 3) {
      lights[step].className = 'red';
      n.textContent = String(3 - step);
      n.className = 'cd-n'; void n.offsetWidth; n.className = 'cd-n pop'; // restart the pop animation
      step++;
      timer = setTimeout(tick, STEP);
    } else {
      lights.forEach((l) => (l.className = 'green'));
      n.textContent = 'GO!';
      n.className = 'cd-n go'; void n.offsetWidth; n.className = 'cd-n go pop';
      finish(false);
    }
  };
  el.addEventListener('click', () => finish(true));
  host.addEventListener('close', cancel, { once: true }); // closing the page cancels the download
  tick();
}

/** Start a file download from a link's address. */
export function save(href, name) {
  const a = Object.assign(document.createElement('a'), { href, download: name || '' });
  document.body.append(a); a.click(); a.remove();
}
