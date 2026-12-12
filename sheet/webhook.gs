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
 * Events (JSON POST):
 *   { type: 'runs',    at, rows: [[map#, edition, runner, time, rank, gap, category, video, link], ...] }
 *   { type: 'alert',   at, kind: 'Stale data' | 'Recovered', details, link }
 *   { type: 'refresh', at, version }   -> Maps tab re-imports the site's CSV feeds now
 */
var SITE = 'https://kristiano55.github.io/Kacky-Reloaded-Project';
var VERSION_KEY = 'feedVersion';
var MAX_ALERTS = 1000; // newest data rows kept on the Alerts tab
var ALERTS = 'Alerts';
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

// Installs the 5-minute poll trigger (replacing any earlier one).
function setup() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'poll') ScriptApp.deleteTrigger(triggers[i]);
  }
  ScriptApp.newTrigger('poll').timeBased().everyMinutes(5).create();
  poll();
  toast_('Auto-refresh installed: the Maps tab checks the site every 5 minutes.');
}

function refreshNow() {
  var v = 'manual-' + Date.now();
  var ok = refresh_(SpreadsheetApp.getActiveSpreadsheet(), v);
  toast_(ok ? 'Feeds re-importing now.' : 'No Maps tab found.');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Kacky')
    .addItem('Refresh feeds now', 'refreshNow')
    .addItem('Install auto-refresh (every 5 min)', 'setup')
    .addToUi();
}

function toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Kacky'); } catch (err) { /* run from a trigger or the editor */ }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
