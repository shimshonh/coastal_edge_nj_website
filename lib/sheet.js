// Logs every lead to the owner's Google Sheet through a small Apps Script web app (tools/sheet-script.gs).
// Environment: SHEET_WEBHOOK_URL (the web app URL), SHEET_SECRET (same text as in the script). Off when not set.
// One row per lead, found by Lead ID and updated as the lead moves along. Never holds up or breaks a lead.
const TZ = 'America/New_York';
const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

async function log(id, fields, extra = {}, wait = 5000) {
  const url = process.env.SHEET_WEBHOOK_URL;
  if (!url || !id) return false;
  try {
    const key = extra.tab === 'Chats' ? 'Session' : 'Lead ID';
    const p = fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, redirect: 'follow',
      body: JSON.stringify({ secret: process.env.SHEET_SECRET || '', ...extra, fields: { [key]: id, ...fields } }) });
    // The sheet finishes the write even if we stop waiting, so a short wait never loses a row.
    const r = await Promise.race([p, new Promise((res) => setTimeout(() => res(null), wait))]);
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
// One row per chat conversation on the sheet's "Chats" tab. The transcript grows with each question.
function chat(session, fields, transcript) {
  return log(session, fields, { tab: 'Chats', append: { Transcript: transcript }, keep: ['Started', 'Page'] }, 1500);
}
const resetExamples = () => { cache = { at: 0, list: [] }; };
module.exports = { log, chat, when, examples, resetExamples };
