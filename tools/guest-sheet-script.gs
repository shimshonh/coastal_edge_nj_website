// Coastal Edge guest registrations log. Make a new Google Sheet (share it with management and the Board),
// paste this into Extensions > Apps Script, then Deploy > New deployment > Web app, Execute as: Me,
// Who has access: Anyone. Put the web app URL in Vercel as GUEST_SHEET_URL. Optional: set SECRET here and the
// same text as GUEST_SHEET_SECRET in Vercel. One row per registration, newest at the bottom.
const SECRET = '';
const HEAD = ['Filed', 'Unit', 'Check in', 'Check out', 'Nights', 'Adults', 'Children', 'Booked by', 'Guests', 'Vehicles', 'Parking',
  'ID checked', 'Agreement', 'Status', 'Issues', 'Owner', 'Owner email', 'Manager', 'Reference'];

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (SECRET && d.secret !== SECRET) return ContentService.createTextOutput('no');
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const top = sh.getRange(1, 1, 1, HEAD.length);
    if (top.getValues()[0].join('|') !== HEAD.join('|')) { top.setValues([HEAD]).setFontWeight('bold'); sh.setFrozenRows(1); }
    sh.appendRow(HEAD.map((h) => (d.fields[h] === undefined ? '' : d.fields[h])));
    if (d.fields.Status === 'Needs review') sh.getRange(sh.getLastRow(), HEAD.indexOf('Status') + 1).setBackground('#fdecea');
  } finally { lock.releaseLock(); }
  return ContentService.createTextOutput('ok');
}
