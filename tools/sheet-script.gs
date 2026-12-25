// Coastal Edge website leads: paste this into the Google Sheet (Extensions > Apps Script), set SECRET,
// then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone. Put the web app URL in
// Vercel as SHEET_WEBHOOK_URL and the same secret as SHEET_SECRET.
const SECRET = 'PASTE-THE-SAME-SECRET-AS-IN-VERCEL';
const HEAD = ['Date', 'Name', 'Email', 'Phone', 'Type', 'Residence', 'Spam score', 'Result', 'Answer', 'Intro to Mike',
  'Contact confirmed', 'Rating', 'Comment', 'Message', 'Spam reasons', 'Page', 'Lead ID'];

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.secret !== SECRET) return ContentService.createTextOutput('no');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sh.getLastRow() === 0) { sh.appendRow(HEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, HEAD.length).setFontWeight('bold'); }
    const idCol = HEAD.indexOf('Lead ID') + 1;
    const last = sh.getLastRow();
    const ids = last > 1 ? sh.getRange(2, idCol, last - 1, 1).getValues().map((r) => String(r[0])) : [];
    const found = ids.indexOf(String(d.fields['Lead ID']));
    const row = found >= 0 ? found + 2 : last + 1;
    const cur = found >= 0 ? sh.getRange(row, 1, 1, HEAD.length).getValues()[0] : HEAD.map(() => '');
    HEAD.forEach((h, i) => { if (d.fields[h] !== undefined) cur[i] = d.fields[h]; });
    sh.getRange(row, 1, 1, HEAD.length).setValues([cur]);
  } finally { lock.releaseLock(); }
  return ContentService.createTextOutput('ok');
}
