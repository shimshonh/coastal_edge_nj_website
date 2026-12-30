// Short term rental guest registration (STR Policy Rev 2.0). An owner or their manager files one form per stay.
// It checks the stay against the current rules, emails the registration to management and the Board,
// sends the owner a copy as their record, and logs a row to the guest sheet if one is set up.
// Environment: RESEND_API_KEY (required), GUEST_TO (comma list; falls back to LEAD_TO), GUEST_FROM (optional),
//              GUEST_SHEET_URL (optional, web app from tools/guest-sheet-script.gs), GUEST_SHEET_SECRET (optional).
// No ID images are collected or stored: the owner confirms they checked each adult's photo ID.
const crypto = require('crypto');

const TO = () => process.env.GUEST_TO || process.env.LEAD_TO || 'info@coastaledgenj.com';
const FROM = () => process.env.GUEST_FROM || 'Coastal Edge Guest Registration <guests@coastaledgenj.com>';
const TZ = 'America/New_York';
const UNITS = [201, 202, 203, 204, 205, 206, 207, 208, 301, 302, 303, 304, 305, 306, 307, 308,
  401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510].map(String);
const MAX_ADULTS = 12;
const MAX_FILE = 3 * 1024 * 1024; // rental agreement attachment, bytes
const FILE_TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yes = (v) => v === true || v === 'on' || v === 'yes' || v === '1' || v === 1;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));
const emailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
const nice = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const nowET = (t) => new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// The moment a date and time on the Jersey Shore clock happens (handles daylight saving).
function etMoment(date, time) {
  const guess = new Date(`${date}T${time}:00Z`);
  const off = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' }).formatToParts(guess)
    .find((p) => p.type === 'timeZoneName').value; // like "GMT-5"
  const h = parseInt(off.replace('GMT', '') || '0', 10);
  return new Date(guess.getTime() - h * 3600000);
}

// Reads and checks the form. Returns { error } for something the owner must fix, or { reg, flags }.
// flags are rule problems the Board should see. The registration is still filed, marked NEEDS REVIEW.
function check(raw, now = Date.now()) {
  const r = {
    unit: clean(raw.unit, 4), ownerName: clean(raw.owner_name, 100), ownerEmail: clean(raw.owner_email, 150).toLowerCase(),
    ownerPhone: clean(raw.owner_phone, 40), manager: clean(raw.manager, 100),
    checkin: clean(raw.checkin, 10), checkout: clean(raw.checkout, 10), arrival: clean(raw.arrival, 5) || '16:00',
    bookerName: clean(raw.booker_name, 100), bookerAge: parseInt(raw.booker_age, 10), bookerPhone: clean(raw.booker_phone, 40),
    minors: Math.max(0, Math.min(20, parseInt(raw.minors, 10) || 0)), guardian: yes(raw.guardian),
    vehicles: clean(raw.vehicles, 200), parking: clean(raw.parking, 60), platform: clean(raw.platform, 60),
    idMethod: clean(raw.id_method, 80), idChecked: yes(raw.id_checked), rulesSent: yes(raw.rules_sent), noPets: yes(raw.no_pets),
    notes: clean(raw.notes, 1000),
  };
  r.adults = (Array.isArray(raw.adults) ? raw.adults : []).slice(0, MAX_ADULTS)
    .map((a) => ({ name: clean(a && a.name, 100), age: parseInt(a && a.age, 10) }))
    .filter((a) => a.name || !isNaN(a.age));

  if (!UNITS.includes(r.unit)) return { error: 'Please pick the unit.' };
  if (!r.ownerName || !emailOk(r.ownerEmail)) return { error: 'Please add your name and a valid email.' };
  if (!isDate(r.checkin) || !isDate(r.checkout)) return { error: 'Please add the check in and check out dates.' };
  if (r.checkout <= r.checkin) return { error: 'Check out must be after check in.' };
  if (!/^\d{2}:\d{2}$/.test(r.arrival)) r.arrival = '16:00';
  if (!r.bookerName || isNaN(r.bookerAge)) return { error: 'Please add the name and age of the person who booked.' };
  if (!r.adults.length) return { error: 'Please list every adult staying, with their age.' };
  if (r.adults.some((a) => !a.name || isNaN(a.age) || a.age < 1 || a.age > 110)) return { error: 'Each adult needs a name and an age.' };
  if (!r.idChecked) return { error: 'Please confirm that a photo ID was checked for every adult.' };

  const flags = [];
  const nights = Math.round((Date.parse(r.checkout) - Date.parse(r.checkin)) / 86400000);
  r.nights = nights;
  const hours = (etMoment(r.checkin, r.arrival).getTime() - now) / 3600000;
  r.hoursAhead = Math.round(hours);
  if (hours < 0) flags.push('Filed after the guests arrived');
  else if (hours < 24) flags.push(`Filed only ${Math.max(1, Math.round(hours))} hours before arrival (rule is 24 hours)`);
  if (nights < 3) flags.push(`Stay is ${nights} night${nights === 1 ? '' : 's'} (minimum is 3)`);
  if (r.bookerAge < 25) flags.push(`Person who booked is ${r.bookerAge} (must be 25 or older)`);
  if (!r.adults.some((a) => a.age >= 21)) flags.push('No guest 21 or older listed');
  const under21 = r.adults.filter((a) => a.age < 21).length + r.minors;
  if (under21 && !r.guardian) flags.push(`${under21} guest${under21 === 1 ? '' : 's'} under 21 without a parent or guardian confirmed`);
  if (!r.rulesSent) flags.push('Owner did not confirm the guests got the building rules');
  if (!r.noPets) flags.push('Owner did not confirm no pets');
  if (!r.parking) flags.push('No parking space given');

  // Optional rental agreement file, sent along with the email only.
  if (raw.agreement && raw.agreement.data) {
    const name = clean(raw.agreement.name, 120).replace(/[^\w .()-]/g, '_') || 'agreement';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const data = String(raw.agreement.data).replace(/^data:[^,]*,/, '');
    const size = Math.floor(data.length * 3 / 4);
    if (!FILE_TYPES[ext]) return { error: 'The agreement must be a PDF, Word file or photo.' };
    if (size > MAX_FILE) return { error: 'The agreement file is too big. Please keep it under 3 MB.' };
    r.agreement = { filename: name, content: data };
  }
  return { reg: r, flags };
}

function summary(r, flags, ref, now) {
  const people = r.adults.map((a) => `${a.name} (${a.age})`).join(', ');
  const rows = [
    ['Reference', ref], ['Unit', r.unit], ['Check in', `${nice(r.checkin)}, arriving about ${fmtTime(r.arrival)}`], ['Check out', nice(r.checkout)],
    ['Nights', String(r.nights)], ['Person who booked', `${r.bookerName}, age ${r.bookerAge}` + (r.bookerPhone ? `, ${r.bookerPhone}` : '')],
    ['Adults staying', `${r.adults.length}: ${people}`], ['Children under 18', String(r.minors)],
    ['Parent or guardian staying', r.minors || r.adults.some((a) => a.age < 21) ? (r.guardian ? 'Yes' : 'Not confirmed') : ''],
    ['Vehicles', r.vehicles], ['Parking space', r.parking], ['Booked through', r.platform],
    ['ID check', `${r.idChecked ? 'Confirmed for every adult' : 'NOT confirmed'}` + (r.idMethod ? ` (${r.idMethod})` : '')],
    ['Building rules sent to guests', r.rulesSent ? 'Yes' : 'Not confirmed'], ['No pets', r.noPets ? 'Confirmed' : 'Not confirmed'],
    ['Rental agreement', r.agreement ? `Attached (${r.agreement.filename})` : 'Not attached'],
    ['Owner', `${r.ownerName}, ${r.ownerEmail}` + (r.ownerPhone ? `, ${r.ownerPhone}` : '')], ['Manager', r.manager],
    ['Notes', r.notes], ['Filed', nowET(now) + ` (${r.hoursAhead >= 0 ? r.hoursAhead + ' hours before arrival' : 'after arrival'})`],
  ].filter((x) => x[1]);
  const text = (flags.length ? 'NEEDS REVIEW:\n- ' + flags.join('\n- ') + '\n\n' : 'Meets the STR rules on file.\n\n') + rows.map((x) => `${x[0]}: ${x[1]}`).join('\n');
  const html = (flags.length
    ? `<p style="font-family:Arial,sans-serif;font-size:14px;background:#fdecea;border-left:4px solid #b3261e;padding:10px 12px"><b>Needs review</b><br>${flags.map(esc).join('<br>')}</p>`
    : '<p style="font-family:Arial,sans-serif;font-size:14px;background:#e8f3ec;border-left:4px solid #2e7d4f;padding:10px 12px"><b>Meets the STR rules on file.</b></p>')
    + '<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">'
    + rows.map((x) => `<tr><td style="color:#666;border-bottom:1px solid #eee;vertical-align:top">${esc(x[0])}</td><td style="border-bottom:1px solid #eee"><b>${esc(x[1])}</b></td></tr>`).join('') + '</table>';
  return { rows, text, html };
}
function fmtTime(t) { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; }

async function mail(body) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) console.error('Resend error', res.status, await res.text().catch(() => ''));
  return res.ok;
}

async function logSheet(r, flags, ref, now) {
  const url = process.env.GUEST_SHEET_URL;
  if (!url) return;
  try {
    const p = fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, redirect: 'follow', body: JSON.stringify({ secret: process.env.GUEST_SHEET_SECRET || '', fields: {
      Filed: nowET(now), Unit: r.unit, 'Check in': r.checkin, 'Check out': r.checkout, Nights: r.nights, Adults: r.adults.length, Children: r.minors,
      'Booked by': `${r.bookerName} (${r.bookerAge})`, Guests: r.adults.map((a) => `${a.name} (${a.age})`).join(', '), Vehicles: r.vehicles, Parking: r.parking,
      'ID checked': r.idChecked ? 'Yes' + (r.idMethod ? ', ' + r.idMethod : '') : 'No', Agreement: r.agreement ? 'Emailed' : 'No',
      Status: flags.length ? 'Needs review' : 'OK', Issues: flags.join('; '), Owner: r.ownerName, 'Owner email': r.ownerEmail, Manager: r.manager, Reference: ref } }) });
    const res = await Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), 5000))]);
    if (res && !res.ok) console.error('Guest sheet log failed', res.status);
  } catch (e) { console.error('Guest sheet log failed', e.message); }
}

async function register(raw, now = Date.now()) {
  const { reg: r, flags, error } = check(raw, now);
  if (error) return { ok: false, status: 400, error };
  if (!process.env.RESEND_API_KEY) { console.error('Guest registration not sent: RESEND_API_KEY is not set.'); return { ok: false, status: 503, error: 'Email is not set up yet.' }; }
  const ref = 'G' + r.unit + '-' + r.checkin.slice(5).replace('-', '') + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const { text, html } = summary(r, flags, ref, now);
  const short = `Unit ${r.unit}, ${nice(r.checkin).replace(/, \d{4}$/, '')} to ${nice(r.checkout).replace(/, \d{4}$/, '')}`;
  const attachments = r.agreement ? [r.agreement] : undefined;

  const sent = await mail({ from: FROM(), to: TO().split(',').map((s) => s.trim()).filter(Boolean), reply_to: r.ownerEmail,
    subject: (flags.length ? 'NEEDS REVIEW: ' : '') + `Guest registration ${short} (${r.adults.length} adult${r.adults.length === 1 ? '' : 's'})`, text, html, attachments });
  if (!sent) { console.log('Guest registration not emailed:\n' + text); return { ok: false, status: 502, error: 'Could not send. Please try again.' }; }

  const intro = 'Thank you. Your guest registration is filed with Coastal Edge management. Keep this email as your record. '
    + 'Please send the guests their door code only after this registration is filed.';
  const ownerNote = flags.length ? 'Management will review these items:\n- ' + flags.join('\n- ') : '';
  await mail({ from: FROM(), to: [r.ownerEmail], reply_to: (process.env.GUEST_REPLY_TO || 'general@townsmen.co'), subject: `Filed: guest registration ${short} (ref ${ref})`,
    text: intro + '\n\n' + (ownerNote ? ownerNote + '\n\n' : '') + text.replace(/^(NEEDS REVIEW:[\s\S]*?\n\n|Meets the STR rules on file\.\n\n)/, ''),
    html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(intro)}</p>` + html });
  await logSheet(r, flags, ref, now);
  return { ok: true, ref, review: flags };
}

module.exports = { check, register, etMoment, UNITS };
