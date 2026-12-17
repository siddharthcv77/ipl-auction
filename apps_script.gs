// Paste into the Google Sheet: Extensions > Apps Script. See README.
const KEY = 'change-me';  // must match SCRIPT_KEY

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function tab(name) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  return book.getSheetByName(name) || book.insertSheet(name);
}

function doGet(e) {
  if (e.parameter.key !== KEY) return reply({ error: 'wrong key' });
  const sheet = tab('_state');
  const text = sheet.getLastRow()
    ? sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(r => String(r[0]).slice(1)).join('')
    : '';
  return reply({ state: text ? JSON.parse(text) : {} });
}

function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  if (data.key !== KEY) return reply({ error: 'wrong key' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  const chunks = JSON.stringify(data.state).match(/[\s\S]{1,40000}/g).map(c => ['~' + c]);
  const state = tab('_state');
  state.clearContents();
  state.getRange(1, 1, chunks.length, 1).setValues(chunks);
  const results = tab('Auction Results');
  results.clearContents();
  results.getRange(1, 1, data.rows.length, data.rows[0].length).setValues(data.rows);
  lock.releaseLock();
  return reply({ ok: true });
}
