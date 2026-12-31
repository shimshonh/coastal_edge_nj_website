// Short term rental guest registration, version 2 (STR Policy Rev 2.0 plus Shimshon's Dec 31 2026 answers to the Board).
//
// The unit owner (or their manager) files one form per stay and is responsible for it. We never deal with the guests.
// - The owner runs the ID check of the person who booked with one of three approved outside services, on their own
//   account, and gives the service name and its reference number. Or the owner or manager checks it by hand (in
//   person or by video) and says who, when and how; management sees it marked as a manual check. No ID check, no filing.
// - The owner lists the age of everyone staying. No guest names (names can be turned on with guest_names in
//   sitedata.py). The owner confirms they hold the names and ages and will give them to management if asked.
// - The owner confirms: everyone under 21 is with a parent or guardian, the house rules are posted in the listing and
//   inside the unit, no pets, and that the owner pays for any damage, cleaning or fines caused by the guests.
// - Result is instant and emailed to the owner and to management:
//     Approved      all rules met. A late filing (under 24 hours) is still approved, but marked late.
//     Not approved  the person who booked is under 25, the stay is under 3 nights, or no one 21 or older is staying.
// Nothing is stored on the website. The registration goes only to management by email (GUEST_TO).
// Environment: RESEND_API_KEY (required), GUEST_TO (management, comma list; default general@townsmen.co), GUEST_FROM (optional).
const crypto = require('crypto');

const TO = () => String(process.env.GUEST_TO || 'general@townsmen.co').split(',').map((s) => s.trim()).filter(Boolean);
const FROM = () => process.env.GUEST_FROM || 'Coastal Edge Guest Registration <guests@coastaledgenj.com>';
const REPLY = () => process.env.GUEST_REPLY_TO || 'general@townsmen.co';
const TZ = 'America/New_York';
const MIN_BOOKER = 25, MIN_NIGHTS = 3, MAX_GUESTS = 20;
// Keep in step with guest_id_vendors in sitedata.py (the names shown on the form).
const ID_VENDORS = ['Autohost (Checktiv)', 'Chekin', 'Didit'];
const MANUAL = 'Checked manually by the owner or manager'; // allowed too (Shimshon 12/31); marked clearly for management
const UNITS = [201, 202, 203, 204, 205, 206, 207, 208, 301, 302, 303, 304, 305, 306, 307, 308,
  401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510].map(String);
const MAX_FILE = 3 * 1024 * 1024; // rental agreement attachment, bytes
const FILE_TYPES = { pdf: 1, jpg: 1, jpeg: 1, png: 1, heic: 1, doc: 1, docx: 1 };

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yes = (v) => v === true || v === 'on' || v === 'yes' || v === '1' || v === 1;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));
const emailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
const nice = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const nowET = (t) => new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// The moment a date and time on the Jersey Shore clock happens (handles daylight saving).
function etMoment(date, time) {
  const guess = new Date(`${date}T${time}:00Z`);
  const off = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' }).formatToParts(guess)
    .find((p) => p.type === 'timeZoneName').value; // like "GMT-5"
  const h = parseInt(off.replace('GMT', '') || '0', 10);
  return new Date(guess.getTime() - h * 3600000);
}

// Reads and checks the form. Returns { error, field } for something the owner must fix, or { reg, reasons, flags }.
// reasons make the stay Not approved. flags (late, no parking) are noted but the stay is still approved.
function check(raw, now = Date.now()) {
  const guests = (Array.isArray(raw.guests) ? raw.guests : []).slice(0, MAX_GUESTS + 1)
    .map((g) => ({ name: clean(g && g.name, 100), age: parseInt(g && g.age, 10) }));
  const r = {
    unit: clean(raw.unit, 4), ownerName: clean(raw.owner_name, 100), ownerEmail: clean(raw.owner_email, 150).toLowerCase(),
    ownerPhone: clean(raw.owner_phone, 40), manager: clean(raw.manager, 100), platform: clean(raw.platform, 60),
    checkin: clean(raw.checkin, 10), checkout: clean(raw.checkout, 10), arrival: clean(raw.arrival, 5) || '16:00',
    guests, idVendor: clean(raw.id_vendor, 60), idRef: clean(raw.id_ref, 80),
    idWho: clean(raw.id_who, 100), idDate: clean(raw.id_date, 10), idHow: clean(raw.id_how, 20),
    vehicles: clean(raw.vehicles, 200), parking: clean(raw.parking, 60), notes: clean(raw.notes, 1000),
  };
  const need = (field, error) => ({ error, field });
  if (!UNITS.includes(r.unit)) return need('unit', 'Please pick the unit.');
  if (!isDate(r.checkin)) return need('checkin', 'Please add the check in date.');
  if (!isDate(r.checkout)) return need('checkout', 'Please add the check out date.');
  if (r.checkout <= r.checkin) return need('checkout', 'Check out must be after check in.');
  if (!/^\d{2}:\d{2}$/.test(r.arrival)) r.arrival = '16:00';
  if (!guests.length) return need('guests', 'Please list everyone staying, starting with the person who booked.');
  if (guests.length > MAX_GUESTS) return need('guests', `Please list no more than ${MAX_GUESTS} guests.`);
  for (let i = 0; i < guests.length; i++) {
    const who = i ? `guest ${i + 1}` : 'the person who booked';
    if (raw.names_on && !guests[i].name) return need('guests', `Please add the name of ${who}.`);
    if (isNaN(guests[i].age) || guests[i].age < 0 || guests[i].age > 110) return need('guests', `Please add the age of ${who}.`);
  }
  const under21 = guests.filter((g) => g.age < 21).length;
  r.manual = r.idVendor === MANUAL;
  if (!r.manual && !ID_VENDORS.includes(r.idVendor)) return need('id_vendor', 'Please pick how the ID was checked.');
  if (r.manual) {
    if (!r.idWho) return need('id_who', 'Please add who checked the ID.');
    if (!isDate(r.idDate)) return need('id_date', 'Please add the date the ID was checked.');
    if (!['In person', 'By video'].includes(r.idHow)) return need('id_how', 'Please say if the ID was checked in person or by video.');
  } else if (!r.idRef) return need('id_ref', 'Please add the reference number from the ID check.');
  if (!yes(raw.id_done)) return need('id_done', 'The ID check of the person who booked must be completed and passed before you file.');
  if (!yes(raw.names_kept)) return need('names_kept', 'Please confirm you have the names and ages of everyone staying.');
  if (under21 && !yes(raw.guardian)) return need('guardian', 'Please confirm that everyone under 21 is staying with a parent or guardian.');
  if (!yes(raw.rules_posted)) return need('rules_posted', 'Please confirm the house rules are in your listing and posted in the unit.');
  if (!yes(raw.no_pets)) return need('no_pets', 'Please confirm that no pets will stay.');
  if (!yes(raw.damage)) return need('damage', 'Please confirm that you, the owner, are responsible for damage, cleaning and fines.');
  if (!r.ownerName) return need('owner_name', 'Please add your name.');
  if (!emailOk(r.ownerEmail)) return need('owner_email', 'Please add a valid email for yourself.');

  r.counts = { a21: guests.filter((g) => g.age >= 21).length, a18: guests.filter((g) => g.age >= 18 && g.age < 21).length, kids: guests.filter((g) => g.age < 18).length };
  r.total = guests.length;
  r.nights = Math.round((Date.parse(r.checkout) - Date.parse(r.checkin)) / 86400000);
  const hours = (etMoment(r.checkin, r.arrival).getTime() - now) / 3600000;
  r.hoursAhead = Math.round(hours);

  const reasons = [], flags = [];
  if (guests[0].age < MIN_BOOKER) reasons.push(`The person who booked is ${guests[0].age}. They must be ${MIN_BOOKER} or older.`);
  if (r.nights < MIN_NIGHTS) reasons.push(`The stay is ${plural(r.nights, 'night')}. The minimum is ${MIN_NIGHTS} nights.`);
  if (!r.counts.a21) reasons.push('No one 21 or older is staying.');
  if (hours < 0) flags.push('Late: filed after the guests arrived');
  else if (hours < 24) flags.push(`Late: filed ${plural(Math.max(1, Math.round(hours)), 'hour')} before arrival (rule is 24 hours)`);
  if (r.manual) flags.push(`Manual ID check: by ${r.idWho}, ${r.idHow.toLowerCase()}, on ${nice(r.idDate)} (not an outside service)`);
  if (!r.parking) flags.push('No parking space given');

  if (raw.agreement && raw.agreement.data) {
    const name = clean(raw.agreement.name, 120).replace(/[^\w .()-]/g, '_') || 'agreement';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const data = String(raw.agreement.data).replace(/^data:[^,]*,/, '');
    if (!FILE_TYPES[ext]) return need('agreement', 'The agreement must be a PDF, Word file or photo.');
    if (Math.floor(data.length * 3 / 4) > MAX_FILE) return need('agreement', 'The agreement file is too big. Please keep it under 3 MB.');
    r.agreement = { filename: name, content: data };
  }
  return { reg: r, reasons, flags };
}

function rows(r, ref, now) {
  return [
    ['Reference', ref], ['Unit', r.unit], ['Check in', `${nice(r.checkin)}, arriving about ${fmtTime(r.arrival)}`], ['Check out', nice(r.checkout)],
    ['Nights', String(r.nights)],
    ['Ages of everyone staying', r.guests.map((g, i) => `${i + 1}. ${g.name ? g.name + ', ' : ''}${g.age}${i ? '' : ' (booked the stay)'}`).join('\n')],
    ['Head count', `${r.total} total: ${r.counts.a21} age 21+, ${r.counts.a18} age 18 to 20, ${r.counts.kids} under 18`],
    ['ID check of person who booked', r.manual ? `MANUAL CHECK, not an outside service. Checked ${r.idHow.toLowerCase()} by ${r.idWho} on ${nice(r.idDate)}`
      : `Completed and passed, ${r.idVendor}, reference ${r.idRef}`],
    ['Owner confirms', ['Has the names and ages of everyone staying', r.counts.a18 + r.counts.kids ? 'Everyone under 21 is with a parent or guardian' : '',
      'House rules are in the listing and posted in the unit', 'No pets', 'Owner pays for any damage, cleaning or fines caused by guests'].filter(Boolean).join('\n')],
    ['Vehicles', r.vehicles], ['Parking space', r.parking], ['Booked through', r.platform],
    ['Rental agreement', r.agreement ? `Attached (${r.agreement.filename})` : ''],
    ['Owner', `${r.ownerName}, ${r.ownerEmail}` + (r.ownerPhone ? `, ${r.ownerPhone}` : '')], ['Manager', r.manager],
    ['Notes', r.notes], ['Filed', nowET(now) + ` (${r.hoursAhead >= 0 ? plural(r.hoursAhead, 'hour') + ' before arrival' : 'after arrival'})`],
  ].filter((x) => x[1]);
}

async function mail(body) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) console.error('Resend error', res.status, await res.text().catch(() => ''));
  return res.ok;
}
const box = (color, title, lines) => `<p style="font-family:Arial,sans-serif;font-size:14px;background:${color[0]};border-left:4px solid ${color[1]};padding:10px 12px"><b>${esc(title)}</b>${lines.length ? '<br>' + lines.map(esc).join('<br>') : ''}</p>`;
const RED = ['#fdecea', '#b3261e'], GREEN = ['#e8f3ec', '#2e7d4f'], AMBER = ['#fff4e0', '#b26a00'];
const table = (list) => '<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">'
  + list.map((x) => `<tr><td style="color:#666;border-bottom:1px solid #eee;vertical-align:top">${esc(x[0])}</td><td style="border-bottom:1px solid #eee"><b>${esc(x[1]).replace(/\n/g, '<br>')}</b></td></tr>`).join('') + '</table>';

async function register(raw, now = Date.now()) {
  const { reg: r, reasons, flags, error, field } = check(raw, now);
  if (error) return { ok: false, status: 400, error, field };
  if (!process.env.RESEND_API_KEY) { console.error('Guest registration not sent: RESEND_API_KEY is not set.'); return { ok: false, status: 503, error: 'Email is not set up yet.' }; }
  const ref = 'G' + r.unit + '-' + r.checkin.slice(5).replace('-', '') + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const approved = !reasons.length;
  const late = flags.some((f) => /^Late/.test(f));
  const short = `Unit ${r.unit}, ${nice(r.checkin).replace(/, \d{4}$/, '')} to ${nice(r.checkout).replace(/, \d{4}$/, '')}`;
  const list = rows(r, ref, now);
  const head = approved
    ? 'Approved. You can send the guests their door code.' + (late ? ' This one was filed late. Please file at least 24 hours before arrival.' : '')
    : 'Not approved. Do not send the guests the door code. If something on the form was wrong, file a new form with the right details.';
  const status = approved ? 'Approved' : 'Not approved';
  const text = head + (reasons.length ? '\n\nWhy:\n- ' + reasons.join('\n- ') : '') + (flags.length ? '\n\nNoted:\n- ' + flags.join('\n- ') : '')
    + '\n\n' + list.map((x) => `${x[0]}: ${x[1]}`).join('\n');
  const html = box(approved ? GREEN : RED, status, [head]) + (reasons.length ? box(RED, 'Why', reasons) : '') + (flags.length ? box(AMBER, 'Noted', flags) : '') + table(list);

  const sent = await mail({ from: FROM(), to: TO(), reply_to: r.ownerEmail, subject: `${status}${late ? ' (late)' : ''}${r.manual ? ' (manual ID check)' : ''}: guest registration ${short} (${plural(r.total, 'guest')})`,
    text, html, attachments: r.agreement ? [r.agreement] : undefined });
  if (!sent) { console.log('Guest registration not emailed:\n' + text); return { ok: false, status: 502, error: 'Could not send. Please try again.' }; }
  await mail({ from: FROM(), to: [r.ownerEmail], reply_to: REPLY(), subject: `${status}: guest registration ${short} (ref ${ref})`,
    text: text + '\n\nQuestions: Townsmen Properties, 732-988-0048.', html: html + '<p style="font-family:Arial,sans-serif;font-size:14px">Questions: Townsmen Properties, 732-988-0048.</p>' });
  return { ok: true, ref, approved, reasons, flags };
}

module.exports = { check, register, etMoment, UNITS, ID_VENDORS, MANUAL };
