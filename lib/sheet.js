// Logs every lead to the owner's Google Sheet through a small Apps Script web app (tools/sheet-script.gs).
// Environment: SHEET_WEBHOOK_URL (the web app URL), SHEET_SECRET (same text as in the script). Off when not set.
// One row per lead, found by Lead ID and updated as the lead moves along. Never holds up or breaks a lead.
const TZ = 'America/New_York';
const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

async function log(id, fields) {
  const url = process.env.SHEET_WEBHOOK_URL;
  if (!url || !id) return false;
  try {
    const p = fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, redirect: 'follow',
      body: JSON.stringify({ secret: process.env.SHEET_SECRET || '', fields: { 'Lead ID': id, ...fields } }) });
    const r = await Promise.race([p, new Promise((res) => setTimeout(() => res(null), 5000))]);
    if (r && !r.ok) console.error('Sheet log failed', r.status);
    return !!(r && r.ok);
  } catch (e) { console.error('Sheet log failed', e.message); return false; }
}
// The leads the owner marked Spam or Real in the sheet's "Your pick" column, newest first.
// Kept for 10 minutes so most leads don't wait on the sheet. [] when the sheet is off or slow.
let cache = { at: 0, list: [] };
async function examples() {
  const url = process.env.SHEET_WEBHOOK_URL;
  if (!url) return [];
  if (Date.now() - cache.at < 10 * 60 * 1000) return cache.list;
  try {
    const p = fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, redirect: 'follow',
      body: JSON.stringify({ secret: process.env.SHEET_SECRET || '', action: 'examples' }) });
    const r = await Promise.race([p, new Promise((res) => setTimeout(() => res(null), 3000))]);
    if (!r || !r.ok) return cache.list;
    const list = await r.json();
    if (Array.isArray(list)) cache = { at: Date.now(), list: list.filter((x) => x && (x.pick === 'Spam' || x.pick === 'Real')) };
  } catch (e) { console.error('Sheet picks not read', e.message); }
  return cache.list;
}
const resetExamples = () => { cache = { at: 0, list: [] }; };
module.exports = { log, when, examples, resetExamples };
