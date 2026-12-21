/**
 * Kacky Reloaded tracker: keeps the Maps tab fresh and logs GitHub Actions alerts.
 *
 * Setup (once): open the sheet, Extensions > Apps Script, paste this file, save, reload the sheet,
 * then Kacky > Install auto-refresh (every 5 min) and allow the permissions.
 *   - Auto-refresh (no secret needed): every 5 min poll() reads the site's data/version.json and, when
 *     the CSV feeds changed, gives the Maps tab's IMPORTDATA URLs a new ?v= so Sheets re-imports them
 *     now instead of after Google's ~1 h cache. Kacky > Refresh feeds now forces it.
 *   - Instant refresh + Alerts tab (optional): Deploy > New deployment > Web app, "Execute as: Me",
 *     "Who has access: Anyone", and put the web app URL in the repo secret SHEET_WEBHOOK. Keep it private.
 *     After editing this file, Deploy > Manage deployments > edit > New version.
 *
 *   - Update on edit (optional): Kacky > Set GitHub token, paste a fine-grained token for this repo with
 *     "Actions: Read and write" only, then Kacky > Install auto-refresh again. A minute after you stop editing
 *     a KR tab's Cut/Rating/Video columns or the Compilations tab, the sheet starts the site's update job,
 *     so new tags and clips go live in ~5 min instead of waiting for GitHub's (unreliable) schedule.
 *
 *   - Watchdog (needs the token above): GitHub's own cron fires only every few hours, and the Cloudflare
 *     Worker that starts update.yml every 10 min may be down. Every 10 min poll() checks update.yml's runs and,
 *     if no scheduled/fetching run started in the last 15 min, starts one (fetch on). Hourly it starts
 *     stale.yml; daily it re-enables both workflows (GitHub disables cron after 60 idle days). When the token
 *     expires within 14 days or is rejected, it logs a 'Token expiring' / 'Token rejected' row on the Alerts
 *     tab and emails you once a day. Kacky > Status shows the last check, last start and token expiry.
 *
 * After pasting a new version of this file: run Kacky > Install auto-refresh again (it replaces the old
 * triggers, never duplicates them) and, if you use the web app, Deploy > Manage deployments > New version.
 *
 * Webhook key (recommended with the web app): Kacky > Set webhook key, and the same value in the repo secret
 * SHEET_WEBHOOK_KEY (add the secret first). From then on posts without that key are refused.
 *
 * Events (JSON POST):
 *   { type: 'runs',    at, rows: [[map#, edition, runner, time, rank, gap, category, video, link], ...] }
 *   { type: 'alert',   at, kind: 'Stale data' | 'Recovered', details, link }
 *   { type: 'refresh', at, version }   -> Maps tab re-imports the site's CSV feeds now
 */
var SITE = 'https://kacky.pages.dev'; // keep in step with scripts/lib/site_url.mjs (a test checks)
var VERSION_KEY = 'feedVersion';
var MAX_ALERTS = 1000; // newest data rows kept on the Alerts tab
var ALERTS = 'Alerts';
var REPO = 'Kristiano55/Kacky-Reloaded-Project';
var TOKEN_KEY = 'githubToken';
var HOOK_KEY = 'webhookKey';
var DIRTY_KEY = 'editedAt';     // ms of the last edit the site hasn't picked up yet
var SENT_KEY = 'dispatchedAt';  // ms of the last update job we started
var QUIET_MS = 60 * 1000;       // wait this long after the last edit, so a burst of edits is one job
var MIN_GAP_MS = 3 * 60 * 1000; // never start jobs closer together than this
var WATCH_KEY = 'watchdogAt';   // ms of the last watchdog check
var KICK_KEY = 'watchdogKickAt'; // ms of the last update job the watchdog started
var STALE_KEY = 'staleAt';       // ms of the last stale.yml start
var ENABLE_KEY = 'enabledAt';    // ms of the last workflow re-enable
var WARNED_KEY = 'tokenWarnedAt';// ms of the last token warning
var EXPIRY_KEY = 'tokenExpiry';  // token expiry as GitHub reported it
var WATCH_MS = 10 * 60 * 1000;
var IDLE_MS = 15 * 60 * 1000;    // no fetching run started for this long -> start one
var HOUR_MS = 60 * 60 * 1000;
var DAY_MS = 24 * HOUR_MS;
var HEAD = ['Detected', 'Type', 'Map #', 'Edition', 'Runner', 'Time', 'Rank', 'Gap vs WR', 'Category', 'Video', 'Details / link'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  // Another alert is still being written: answer with an error (the Action logs it) instead of an HTML error page
  if (!lock.tryLock(20000)) return out_({ ok: false, error: 'busy' });
  try {
    var ev = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty(HOOK_KEY);
    if (key && ev.key !== key) return out_({ ok: false, error: 'wrong key' });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var when = new Date(ev.at || Date.now());
    if (ev.type === 'runs') {
      var rows = (ev.rows || []).map(function (r) {
        return [when, 'New TAS'].concat(r.slice(0, 8)).concat([r[8] || '']);
      });
      log_(ss, rows);
    } else if (ev.type === 'alert') {
      log_(ss, [[when, String(ev.kind || 'Alert'), '', '', '', '', '', '', '', '', String(ev.details || '') + (ev.link ? ' ' + ev.link : '')]]);
    } else if (ev.type === 'refresh') {
      var v = String(ev.version || Date.now());
      refresh_(ss, v);
      // Same version poll() will read from data/version.json, so it doesn't re-import a second time
      PropertiesService.getScriptProperties().setProperty(VERSION_KEY, v);
    } else {
      return out_({ ok: false, error: 'unknown type' });
    }
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Newest first, right under the header. Text format so times like 1:02.345 stay as typed.
function log_(ss, rows) {
  if (!rows.length) return;
  var sh = ss.getSheetByName(ALERTS) || ss.insertSheet(ALERTS);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
    sh.setFrozenRows(1);
    sh.setHiddenGridlines(true);
    sh.getRange(1, 1, 1, HEAD.length)
      .setFontFamily('Comfortaa').setFontWeight('bold').setBackground('#cfe2f3')
      .setHorizontalAlignment('center').setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, false, '#000000', SpreadsheetApp.BorderStyle.SOLID);
    sh.setRowHeight(1, 30);
  }
  sh.insertRowsAfter(1, rows.length);
  var range = sh.getRange(2, 1, rows.length, HEAD.length);
  // Same look as the other tabs: grey body, green first column, no inherited header styling.
  range.setFontFamily('Comfortaa').setFontWeight('normal').setBackground('#f3f3f3')
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setBorder(false, true, false, true, false, false, '#000000', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(2, 1, rows.length, 1).setBackground('#d9ead3');
  sh.getRange(2, HEAD.length, rows.length, 1).setHorizontalAlignment('left');
  range.setNumberFormat('@');
  sh.getRange(2, 1, rows.length, 1).setNumberFormat('yyyy-mm-dd hh:mm');
  // Names come from outside: a leading ' keeps text starting with = from becoming a formula
  range.setValues(rows.map(function (r) {
    return r.map(function (c) { return typeof c === 'string' && c.charAt(0) === '=' ? "'" + c : c; });
  }));
  // Keep the newest MAX_ALERTS rows (+ header): drop the oldest at the bottom.
  var extra = sh.getMaxRows() - 1 - MAX_ALERTS;
  if (extra > 0) sh.deleteRows(MAX_ALERTS + 2, extra);
}

// A new ?v= on every IMPORTDATA URL in the Maps header row makes Sheets fetch the feeds again now.
function refresh_(ss, version) {
  var sh = ss.getSheetByName('Maps');
  if (!sh || sh.getLastColumn() === 0) return false;
  var row = sh.getRange(1, 1, 1, sh.getLastColumn());
  var f = row.getFormulas()[0];
  for (var i = 0; i < f.length; i++) {
    if (!/IMPORTDATA\(/i.test(f[i])) continue;
    var next = f[i].replace(/(\.csv)(\?v=[^"]*)?"/i, '$1?v=' + encodeURIComponent(version) + '"');
    if (next !== f[i]) sh.getRange(1, i + 1).setFormula(next);
  }
  return true;
}

// Time trigger (see setup): re-import the feeds when the site's data/version.json has a new "v",
// then run the watchdog. Each part fails on its own; a failure just waits for the next run.
function poll() {
  try { pollVersion_(); } catch (err) { console.warn('poll version: ' + err); }
  try { watchdog_(); } catch (err) { console.warn('watchdog: ' + err); }
}

function pollVersion_() {
  var v;
  try {
    var res = UrlFetchApp.fetch(SITE + '/data/version.json?t=' + Date.now(), { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() !== 200) return;
    v = String(JSON.parse(res.getContentText()).v || '');
  } catch (err) {
    return;
  }
  if (!v) return;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(VERSION_KEY) === v) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    if (props.getProperty(VERSION_KEY) === v) return;
    if (refresh_(SpreadsheetApp.getActiveSpreadsheet(), v)) props.setProperty(VERSION_KEY, v);
  } finally {
    lock.releaseLock();
  }
}

// Backup trigger for the site's update job (see the header). At most once per WATCH_MS.
function watchdog_() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty(TOKEN_KEY);
  if (!token) return;
  var now = Date.now();
  if (now - Number(props.getProperty(WATCH_KEY) || 0) < WATCH_MS) return;
  props.setProperty(WATCH_KEY, String(now));

  var res = gh_('get', '/actions/workflows/update.yml/runs?per_page=10');
  var code = res.getResponseCode();
  checkToken_(res, now);
  if (code !== 200) { console.warn('watchdog: runs HTTP ' + code); return; }
  var runs = JSON.parse(res.getContentText()).workflow_runs || [];
  var newest = 0;
  for (var i = 0; i < runs.length; i++) {
    var r = runs[i];
    if (r.event === 'push' || /sheet only/i.test(r.display_title || '')) continue;
    newest = Math.max(newest, Date.parse(r.created_at) || 0);
  }
  if (now - newest > IDLE_MS && dispatch_('update.yml', { fetch: 'true' })) props.setProperty(KICK_KEY, String(now));

  if (now - Number(props.getProperty(STALE_KEY) || 0) >= HOUR_MS) {
    if (dispatch_('stale.yml')) props.setProperty(STALE_KEY, String(now));
  }
  if (now - Number(props.getProperty(ENABLE_KEY) || 0) >= DAY_MS) {
    props.setProperty(ENABLE_KEY, String(now));
    ['update.yml', 'stale.yml'].forEach(function (w) {
      try { gh_('put', '/actions/workflows/' + w + '/enable'); } catch (err) { /* ignore */ }
    });
  }
}

// Authenticated GitHub API call; never throws on HTTP errors.
function gh_(method, path, payload) {
  var opts = {
    method: method,
    headers: { Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty(TOKEN_KEY), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    muteHttpExceptions: true
  };
  if (payload) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(payload); }
  return UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + path, opts);
}

// Records the token's expiry and warns (Alerts tab + email, once a day) when it's close or rejected.
function checkToken_(res, now) {
  var props = PropertiesService.getScriptProperties();
  var code = res.getResponseCode();
  var headers = res.getAllHeaders();
  var exp = '';
  for (var k in headers) if (k.toLowerCase() === 'github-authentication-token-expiration') exp = String(headers[k]);
  if (exp) props.setProperty(EXPIRY_KEY, exp);
  var kind = '', details = '';
  if (code === 401 || code === 403) {
    kind = 'Token rejected';
    details = 'GitHub answered HTTP ' + code + ' to the sheet watchdog, so it can no longer start site updates.';
  } else if (exp) {
    var t = Date.parse(exp.replace(' UTC', 'Z').replace(' ', 'T').replace(/ ?([+-]\d\d)(\d\d)$/, '$1:$2'));
    if (isNaN(t)) t = Date.parse(exp);
    if (!isNaN(t) && t - now < 14 * DAY_MS) {
      kind = 'Token expiring';
      details = 'The sheet\'s GitHub token expires ' + exp + '.';
    }
  }
  if (!kind || now - Number(props.getProperty(WARNED_KEY) || 0) < DAY_MS) return;
  props.setProperty(WARNED_KEY, String(now));
  var fix = 'Create a new fine-grained token for ' + REPO + ' with "Actions: Read and write" and paste it via Kacky > Set GitHub token in the sheet.';
  try { log_(SpreadsheetApp.getActiveSpreadsheet(), [[new Date(now), kind, '', '', '', '', '', '', '', '', details + ' ' + fix]]); } catch (err) { console.warn('alert log: ' + err); }
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Kacky Reloaded tracker: ' + kind,
      details + '\n\n' + fix + '\n\nUntil then the sheet cannot start site updates when the 10-minute trigger stops.');
  } catch (err) { console.warn('mail: ' + err); }
}

// Installable on-edit trigger: remember that the site's tags/videos changed. Only the typed columns count
// (KR1..KR7 Cut/Rating/Video link/Video title = I:L, any column of Compilations); the rest is imported data.
function markEdited(e) {
  try {
    var r = e && e.range;
    if (!r) return;
    var name = r.getSheet().getName();
    var typed = name === 'Compilations' ||
      (/^KR\d+$/.test(name) && r.getLastColumn() >= 9 && r.getColumn() <= 12);
    if (typed) PropertiesService.getScriptProperties().setProperty(DIRTY_KEY, String(Date.now()));
  } catch (err) { /* never block an edit */ }
}

// Every minute: once edits have been quiet for QUIET_MS, start the site's update job (one per burst of edits).
function flush() {
  var props = PropertiesService.getScriptProperties();
  var edited = Number(props.getProperty(DIRTY_KEY) || 0);
  var now = Date.now();
  if (!edited || now - edited < QUIET_MS) return;
  if (now - Number(props.getProperty(SENT_KEY) || 0) < MIN_GAP_MS) return;
  if (!props.getProperty(TOKEN_KEY)) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    if (props.getProperty(DIRTY_KEY) !== String(edited)) return; // edited again meanwhile: next minute
    if (dispatch_('update.yml', { fetch: 'false' })) {
      props.setProperty(SENT_KEY, String(now));
      props.deleteProperty(DIRTY_KEY);
    }
  } finally {
    lock.releaseLock();
  }
}

// Starts a workflow on main. update.yml with fetch:false only reads this sheet, commits tags/videos and deploys.
function dispatch_(workflow, inputs) {
  var token = PropertiesService.getScriptProperties().getProperty(TOKEN_KEY);
  if (!token) return false;
  try {
    var body = { ref: 'main' };
    if (inputs) body.inputs = inputs;
    var res = gh_('post', '/actions/workflows/' + workflow + '/dispatches', body);
    var code = res.getResponseCode();
    if (code !== 204) console.warn('GitHub dispatch of ' + workflow + ' failed: HTTP ' + code + ' ' + res.getContentText().slice(0, 200));
    return code === 204;
  } catch (err) {
    console.warn('GitHub dispatch failed: ' + err);
    return false;
  }
}

// Installs the 5-minute poll trigger, and the on-edit + 1-minute update triggers (replacing earlier ones).
function setup() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    var fn = triggers[i].getHandlerFunction();
    if (fn === 'poll' || fn === 'markEdited' || fn === 'flush') ScriptApp.deleteTrigger(triggers[i]);
  }
  ScriptApp.newTrigger('poll').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('markEdited').forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create();
  ScriptApp.newTrigger('flush').timeBased().everyMinutes(1).create();
  poll();
  var hasToken = !!PropertiesService.getScriptProperties().getProperty(TOKEN_KEY);
  toast_('Auto-refresh installed. ' + (hasToken
    ? 'Edits to tags and videos now start a site update a minute after you stop editing.'
    : 'Use Kacky > Set GitHub token to also update the site after edits.'));
}

// Stores the GitHub token in this script's properties (never in the sheet).
function setToken() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('GitHub token', 'Fine-grained token for ' + REPO + ' with "Actions: Read and write". Leave empty to remove it.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var t = r.getResponseText().trim();
  var props = PropertiesService.getScriptProperties();
  if (t) props.setProperty(TOKEN_KEY, t); else props.deleteProperty(TOKEN_KEY);
  toast_(t ? 'Token saved.' : 'Token removed.');
}

// Stores the key that posts to the web app must carry (same value as the repo secret SHEET_WEBHOOK_KEY).
function setWebhookKey() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Webhook key', 'Same value as the repo secret SHEET_WEBHOOK_KEY. Leave empty to accept posts without a key.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var k = r.getResponseText().trim();
  var props = PropertiesService.getScriptProperties();
  if (k) props.setProperty(HOOK_KEY, k); else props.deleteProperty(HOOK_KEY);
  toast_(k ? 'Webhook key saved.' : 'Webhook key removed.');
}

// Menu: start the site update now (same as an edit, without waiting).
function updateSiteNow() {
  if (!PropertiesService.getScriptProperties().getProperty(TOKEN_KEY)) return toast_('Set a GitHub token first (Kacky > Set GitHub token).');
  var ok = dispatch_('update.yml', { fetch: 'false' });
  if (ok) {
    PropertiesService.getScriptProperties().setProperty(SENT_KEY, String(Date.now()));
    PropertiesService.getScriptProperties().deleteProperty(DIRTY_KEY);
  }
  toast_(ok ? 'Site update started: live in about 5 minutes.' : 'Could not start the update. Check the token (Extensions > Apps Script > Executions).');
}

// Menu: what the watchdog last did.
function status() {
  var p = PropertiesService.getScriptProperties();
  var at = function (k) { var t = Number(p.getProperty(k) || 0); return t ? new Date(t).toLocaleString() : 'never'; };
  var msg = p.getProperty(TOKEN_KEY)
    ? 'Last watchdog check: ' + at(WATCH_KEY) + '\nLast update job it started: ' + at(KICK_KEY) +
      '\nLast sheet edit update: ' + at(SENT_KEY) + '\nLast stale check started: ' + at(STALE_KEY) +
      '\nToken expires: ' + (p.getProperty(EXPIRY_KEY) || 'unknown (no expiry reported yet)')
    : 'No GitHub token set: the watchdog is off. Use Kacky > Set GitHub token.';
  try { SpreadsheetApp.getUi().alert('Kacky status', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (err) { toast_(msg); }
}

function refreshNow() {
  var v = 'manual-' + Date.now();
  var ok = refresh_(SpreadsheetApp.getActiveSpreadsheet(), v);
  toast_(ok ? 'Feeds re-importing now.' : 'No Maps tab found.');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Kacky')
    .addItem('Refresh feeds now', 'refreshNow')
    .addItem('Update site now', 'updateSiteNow')
    .addItem('Status', 'status')
    .addSeparator()
    .addItem('Install auto-refresh (every 5 min)', 'setup')
    .addItem('Set GitHub token', 'setToken')
    .addItem('Set webhook key', 'setWebhookKey')
    .addToUi();
}

function toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Kacky'); } catch (err) { /* run from a trigger or the editor */ }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
