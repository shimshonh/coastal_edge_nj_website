// Coastal Edge website leads: paste this into the Google Sheet (Extensions > Apps Script),
// then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone. Put the web app URL in
// Vercel as SHEET_WEBHOOK_URL. Optional: set SECRET here and the same text as SHEET_SECRET in Vercel.
// "Your pick" is a dropdown (Spam / Real / Not sure). The website reads those picks to score new leads better.
const SECRET = '';
const HEAD = ['Date', 'Name', 'Email', 'Phone', 'Type', 'Residence', 'Spam score', 'Result', 'Your pick', 'Answer',
  'Intro to Mike', 'Contact confirmed', 'Rating', 'Comment', 'Message', 'Spam reasons', 'Page', 'Lead ID'];
const PICKS = ['Spam', 'Real', 'Not sure'];

function setup(sh) {
  const top = sh.getRange(1, 1, 1, HEAD.length);
  if (top.getValues()[0].join('|') !== HEAD.join('|')) { top.setValues([HEAD]).setFontWeight('bold'); sh.setFrozenRows(1); }
  const col = HEAD.indexOf('Your pick') + 1;
  const cells = sh.getRange(2, col, sh.getMaxRows() - 1, 1);
  if (!cells.getDataValidation()) {
    cells.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(PICKS, true).setAllowInvalid(false).build());
  }
}

// The leads Shimshon marked by hand, newest first: what the website learns from.
function examples(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const rows = sh.getRange(2, 1, last - 1, HEAD.length).getValues();
  const at = (h) => HEAD.indexOf(h);
  const out = [];
  for (let i = rows.length - 1; i >= 0 && out.length < 80; i--) {
    const pick = String(rows[i][at('Your pick')]);
    if (pick !== 'Spam' && pick !== 'Real') continue;
    out.push({ pick: pick, name: String(rows[i][at('Name')]).slice(0, 80), email: String(rows[i][at('Email')]).slice(0, 120),
      message: String(rows[i][at('Message')]).slice(0, 300) });
  }
  return out;
}

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (SECRET && d.secret !== SECRET) return ContentService.createTextOutput('no');
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (d.action === 'examples') {
    return ContentService.createTextOutput(JSON.stringify(examples(sh))).setMimeType(ContentService.MimeType.JSON);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    setup(sh);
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
