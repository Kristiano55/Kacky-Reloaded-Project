/**
 * Kacky Reloaded tracker: webhook for GitHub Actions alerts.
 * Paste into the sheet (Extensions > Apps Script), then Deploy > New deployment > Web app,
 * "Execute as: Me", "Who has access: Anyone". Put the web app URL in the repo secret SHEET_WEBHOOK.
 *
 * Events (JSON POST):
 *   { type: 'runs',    at, rows: [[map#, edition, runner, time, rank, gap, category, video, link], ...] }
 *   { type: 'alert',   at, kind: 'Stale data' | 'Recovered', details, link }
 *   { type: 'refresh', at, version }   -> Maps tab re-imports the site's CSV feeds now
 */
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
      refresh_(ss, String(ev.version || Date.now()));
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
}

// A new ?v= on every IMPORTDATA URL in the Maps header row makes Sheets fetch the feeds again now.
function refresh_(ss, version) {
  var sh = ss.getSheetByName('Maps');
  var row = sh.getRange(1, 1, 1, sh.getLastColumn());
  var f = row.getFormulas()[0];
  for (var i = 0; i < f.length; i++) {
    if (!/IMPORTDATA\(/i.test(f[i])) continue;
    var next = f[i].replace(/(\.csv)(\?v=[^"]*)?"/i, '$1?v=' + encodeURIComponent(version) + '"');
    if (next !== f[i]) sh.getRange(1, i + 1).setFormula(next);
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
