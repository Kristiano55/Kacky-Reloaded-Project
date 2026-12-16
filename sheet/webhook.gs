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
 * Events (JSON POST):
 *   { type: 'runs',    at, rows: [[map#, edition, runner, time, rank, gap, category, video, link], ...] }
 *   { type: 'alert',   at, kind: 'Stale data' | 'Recovered', details, link }
 *   { type: 'refresh', at, version }   -> Maps tab re-imports the site's CSV feeds now
 */
var SITE = 'https://kristiano55.github.io/Kacky-Reloaded-Project';
var VERSION_KEY = 'feedVersion';
var MAX_ALERTS = 1000; // newest data rows kept on the Alerts tab
var ALERTS = 'Alerts';
var REPO = 'Kristiano55/Kacky-Reloaded-Project';
var TOKEN_KEY = 'githubToken';
var DIRTY_KEY = 'editedAt';     // ms of the last edit the site hasn't picked up yet
var SENT_KEY = 'dispatchedAt';  // ms of the last update job we started
var QUIET_MS = 60 * 1000;       // wait this long after the last edit, so a burst of edits is one job
var MIN_GAP_MS = 3 * 60 * 1000; // never start jobs closer together than this
var HEAD = ['Detected', 'Type', 'Map #', 'Edition', 'Runner', 'Time', 'Rank', 'Gap vs WR', 'Category', 'Video', 'Details / link'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  // Another alert is still being written: answer with an error (the Action logs it) instead of an HTML error page
  if (!lock.tryLock(20000)) return out_({ ok: false, error: 'busy' });
  try {
    var ev = JSON.parse(e.postData.contents);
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
  range.setValues(rows);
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

// Time trigger (see setup): re-import the feeds when the site's data/version.json has a new "v".
// Any failure (site down, bad JSON) just waits for the next run.
function poll() {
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
    if (dispatch_()) {
      props.setProperty(SENT_KEY, String(now));
      props.deleteProperty(DIRTY_KEY);
    }
  } finally {
    lock.releaseLock();
  }
}

// Starts update.yml on main without the TMTAS fetch: it reads this sheet, commits tags/videos and deploys.
function dispatch_() {
  var token = PropertiesService.getScriptProperties().getProperty(TOKEN_KEY);
  if (!token) return false;
  try {
    var res = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + '/actions/workflows/update.yml/dispatches', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      payload: JSON.stringify({ ref: 'main', inputs: { fetch: false } }),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    if (code !== 204) console.warn('GitHub dispatch failed: HTTP ' + code + ' ' + res.getContentText().slice(0, 200));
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

// Menu: start the site update now (same as an edit, without waiting).
function updateSiteNow() {
  if (!PropertiesService.getScriptProperties().getProperty(TOKEN_KEY)) return toast_('Set a GitHub token first (Kacky > Set GitHub token).');
  var ok = dispatch_();
  if (ok) {
    PropertiesService.getScriptProperties().setProperty(SENT_KEY, String(Date.now()));
    PropertiesService.getScriptProperties().deleteProperty(DIRTY_KEY);
  }
  toast_(ok ? 'Site update started: live in about 5 minutes.' : 'Could not start the update. Check the token (Extensions > Apps Script > Executions).');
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
    .addSeparator()
    .addItem('Install auto-refresh (every 5 min)', 'setup')
    .addItem('Set GitHub token', 'setToken')
    .addToUi();
}

function toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Kacky'); } catch (err) { /* run from a trigger or the editor */ }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
