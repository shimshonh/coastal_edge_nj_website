// Short term rental guest registration, version 2 (STR Policy Rev 2.0 plus the Board's Dec 2026 asks).
//
// 1. The owner or their manager files one form per stay: dates, the age of everyone staying, cars, and a check box
//    that everyone under 21 is with a parent or guardian. No guest names (Shimshon, Dec 31 2026). Names stay in the
//    owner's rental agreement. Set guest_names True in sitedata.py to ask for names again; they then go by email to
//    management only and are never stored.
// 2. The full registration is emailed ONLY to management.
// 3. The owner gets a link to send the person who booked, for an outside ID check (Stripe Identity: photo ID plus
//    selfie). The cost is billed to the unit owner. We read only "verified" and the date of birth, keep the Stripe
//    reference number, and then ask Stripe to delete the ID images and data (redact).
// 4. Result, emailed to the owner and management:
//      Approved      ID verified and the person who booked is 25 or older. A late filing (under 24 hours) is
//                    still approved, but marked late.
//      Needs review  Only when names are on: ID verified, but the name on the ID does not match the form.
//      Not approved  The person who booked is under 25 per the ID, the ID check was not done by check in time,
//                    or management rejected it.
// 5. Management dashboard (/owners/guest-dashboard/, password GUEST_ADMIN_KEY) lists every stay and its result.
//
// What the website keeps (Upstash Redis), and for how long: unit, dates, head counts by age group, the owner's name
// and email, the ID check reference, the result and the reasons. No guest names, no birth dates, no ID images. Each
// record deletes itself GUEST_KEEP_DAYS (default 60) days after check out.
//
// Environment: RESEND_API_KEY, STRIPE_SECRET_KEY, KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_*),
//   GUEST_ADMIN_KEY (dashboard password, commas for more than one), optional: STRIPE_WEBHOOK_SECRET, GUEST_TO
//   (management, comma list; default general@townsmen.co), GUEST_FROM, GUEST_SECRET, GUEST_KEEP_DAYS, CRON_SECRET.
const crypto = require('crypto');

const SITE = () => process.env.SITE_URL || 'https://www.coastaledgenj.com';
const TO = () => String(process.env.GUEST_TO || 'general@townsmen.co').split(',').map((s) => s.trim()).filter(Boolean);
const FROM = () => process.env.GUEST_FROM || 'Coastal Edge Guest Registration <guests@coastaledgenj.com>';
const REPLY = () => process.env.GUEST_REPLY_TO || 'general@townsmen.co';
const KEEP_DAYS = () => Math.max(1, parseInt(process.env.GUEST_KEEP_DAYS, 10) || 60);
const TZ = 'America/New_York';
const DAY = 86400000;
const MIN_BOOKER = 25;
const UNITS = [201, 202, 203, 204, 205, 206, 207, 208, 301, 302, 303, 304, 305, 306, 307, 308,
  401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510].map(String);
const MAX_FILE = 3 * 1024 * 1024; // rental agreement attachment, bytes
const MAX_GUESTS = 20;
const FILE_TYPES = { pdf: 1, jpg: 1, jpeg: 1, png: 1, heic: 1, doc: 1, docx: 1 };
const STATUS = { waiting: 'Waiting for ID check', approved: 'Approved', review: 'Needs review', rejected: 'Not approved' };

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

/* ---------- reading the form ---------- */
// Returns { error, field } for something the owner must fix, or { reg, flags }. flags are rule problems that do
// not block the stay by themselves (late filing, short stay); management sees them.
function check(raw, now = Date.now()) {
  const guests = (Array.isArray(raw.guests) ? raw.guests : []).slice(0, MAX_GUESTS + 1)
    .map((g) => ({ name: clean(g && g.name, 100), age: parseInt(g && g.age, 10) }));
  const r = {
    unit: clean(raw.unit, 4), ownerName: clean(raw.owner_name, 100), ownerEmail: clean(raw.owner_email, 150).toLowerCase(),
    ownerPhone: clean(raw.owner_phone, 40), manager: clean(raw.manager, 100), platform: clean(raw.platform, 60),
    checkin: clean(raw.checkin, 10), checkout: clean(raw.checkout, 10), arrival: clean(raw.arrival, 5) || '16:00',
      guests, guardian: yes(raw.guardian),
    vehicles: clean(raw.vehicles, 200), parking: clean(raw.parking, 60), rulesSent: yes(raw.rules_sent), noPets: yes(raw.no_pets),
    notes: clean(raw.notes, 1000),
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
    const g = guests[i];
    const who = g.name || (i ? `guest ${i + 1}` : 'the person who booked');
    if (raw.names_on && !g.name) return need('guests', i ? `Please add the name of guest ${i + 1}.` : 'Please add the name of the person who booked.');
    if (isNaN(g.age) || g.age < 0 || g.age > 110) return need('guests', `Please add the age of ${who}.`);
  }
  const under21 = guests.filter((g) => g.age < 21).length;
  if (under21 && !r.guardian) return need('guardian', 'Please confirm that everyone under 21 is staying with a parent or guardian.');
  if (!r.rulesSent) return need('rules_sent', 'Please confirm the guests got the building rules.');
  if (!r.noPets) return need('no_pets', 'Please confirm that no pets will stay.');
  if (!r.ownerName) return need('owner_name', 'Please add your name.');
  if (!emailOk(r.ownerEmail)) return need('owner_email', 'Please add a valid email for yourself.');

  r.bookerName = guests[0].name || '';
  r.counts = { a21: guests.filter((g) => g.age >= 21).length, a18: guests.filter((g) => g.age >= 18 && g.age < 21).length, kids: guests.filter((g) => g.age < 18).length };
  r.total = guests.length;
  r.nights = Math.round((Date.parse(r.checkout) - Date.parse(r.checkin)) / DAY);
  const hours = (etMoment(r.checkin, r.arrival).getTime() - now) / 3600000;
  r.hoursAhead = Math.round(hours);

  const flags = [];
  if (hours < 0) flags.push('Late: filed after the guests arrived');
  else if (hours < 24) flags.push(`Late: filed ${plural(Math.max(1, Math.round(hours)), 'hour')} before arrival (rule is 24 hours)`);
  if (r.nights < 3) flags.push(`Stay is ${plural(r.nights, 'night')} (minimum is 3)`);
  if (guests[0].age < MIN_BOOKER) flags.push(`Person who booked lists age ${guests[0].age} (must be ${MIN_BOOKER} or older)`);
  if (!r.counts.a21) flags.push('No guest 21 or older staying');
  if (!r.parking) flags.push('No parking space given');

  if (raw.agreement && raw.agreement.data) {
    const name = clean(raw.agreement.name, 120).replace(/[^\w .()-]/g, '_') || 'agreement';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const data = String(raw.agreement.data).replace(/^data:[^,]*,/, '');
    if (!FILE_TYPES[ext]) return need('agreement', 'The agreement must be a PDF, Word file or photo.');
    if (Math.floor(data.length * 3 / 4) > MAX_FILE) return need('agreement', 'The agreement file is too big. Please keep it under 3 MB.');
    r.agreement = { filename: name, content: data };
  }
  return { reg: r, flags };
}

/* ---------- store (Upstash Redis REST, same store as the lead flow) ---------- */
function kv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return async (...cmd) => {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('Guest store error: ' + (j.error || r.status));
    return j.result;
  };
}
const expiresAt = (rec) => Date.parse(rec.checkout + 'T12:00:00Z') + KEEP_DAYS() * DAY;
async function save(rec) {
  const db = kv();
  const ttl = Math.max(60, Math.round((expiresAt(rec) - Date.now()) / 1000));
  await db('SET', 'guest:' + rec.ref, JSON.stringify(rec), 'EX', String(ttl));
  await db('ZADD', 'guests', String(Date.parse(rec.checkin + 'T12:00:00Z')), rec.ref);
}
async function load(ref) {
  const db = kv(); if (!db || !/^G\d{3}-[\w-]+$/.test(String(ref))) return null;
  const raw = await db('GET', 'guest:' + ref);
  return raw ? JSON.parse(raw) : null;
}
async function list() {
  const db = kv();
  // Index entries outlive nothing: drop the ones whose record has expired.
  await db('ZREMRANGEBYSCORE', 'guests', '-inf', String(Date.now() - (KEEP_DAYS() + 31) * DAY));
  const refs = await db('ZRANGE', 'guests', '0', '-1');
  const out = [];
  for (const ref of refs || []) { const r = await load(ref); if (r) out.push(r); else await db('ZREM', 'guests', ref); }
  return out;
}

/* ---------- signed links ---------- */
const secret = () => process.env.GUEST_SECRET || process.env.LEAD_SECRET || process.env.RESEND_API_KEY || '';
const sign = (ref) => crypto.createHmac('sha256', secret()).update('guest-id:' + ref).digest('hex').slice(0, 24);
const signOk = (ref, t) => !!secret() && typeof t === 'string' && t.length === 24 && crypto.timingSafeEqual(Buffer.from(sign(ref)), Buffer.from(t));
const idLink = (ref) => `${SITE()}/api/guest-id/?ref=${encodeURIComponent(ref)}&t=${sign(ref)}`;

/* ---------- ID check (Stripe Identity) ---------- */
async function stripe(method, path, form) {
  const body = form ? new URLSearchParams(form).toString() : undefined;
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method, headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Stripe error: ' + ((j.error && j.error.message) || r.status));
  return j;
}
function newSession(rec) {
  return stripe('POST', 'identity/verification_sessions', {
    type: 'document', client_reference_id: rec.ref, 'metadata[ref]': rec.ref,
    'options[document][require_matching_selfie]': 'true', 'options[document][require_live_capture]': 'true',
    'options[document][allowed_types][0]': 'driving_license', 'options[document][allowed_types][1]': 'passport', 'options[document][allowed_types][2]': 'id_card',
    return_url: `${SITE()}/api/guest-id/?ref=${encodeURIComponent(rec.ref)}&t=${sign(rec.ref)}&back=1`,
  });
}
const getSession = (id) => stripe('GET', `identity/verification_sessions/${encodeURIComponent(id)}?expand[]=verified_outputs&expand[]=verified_outputs.dob`);
const redact = (id) => stripe('POST', `identity/verification_sessions/${encodeURIComponent(id)}/redact`).catch((e) => console.error('Redact failed', id, e.message));

function ageOn(dob, date) {
  if (!dob || !dob.year) return NaN;
  const [y, m, d] = date.split('-').map(Number);
  return y - dob.year - ((m < dob.month || (m === dob.month && d < dob.day)) ? 1 : 0);
}
const words = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter((w) => w.length > 1);
// Same last name, and the first name on the form matches the ID or is a short form of it (Bob for Robert is a miss: management looks).
function nameMatches(formName, first, last) {
  const f = words(formName), idFirst = words(first), idLast = words(last);
  if (!f.length || !idLast.length) return false;
  const lastOk = idLast.some((w) => f.includes(w));
  const firstOk = !idFirst.length || idFirst.some((w) => f.some((x) => x === w || (x.length >= 3 && w.startsWith(x)) || (w.length >= 3 && x.startsWith(w))));
  return lastOk && firstOk;
}

/* ---------- email ---------- */
async function mail(body) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) console.error('Resend error', res.status, await res.text().catch(() => ''));
  return res.ok;
}
const para = (t) => `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(t).replace(/\n/g, '<br>')}</p>`;
const box = (color, title, lines) => `<p style="font-family:Arial,sans-serif;font-size:14px;background:${color[0]};border-left:4px solid ${color[1]};padding:10px 12px"><b>${esc(title)}</b>${lines.length ? '<br>' + lines.map(esc).join('<br>') : ''}</p>`;
const RED = ['#fdecea', '#b3261e'], GREEN = ['#e8f3ec', '#2e7d4f'], AMBER = ['#fff4e0', '#b26a00'];
const table = (rows) => '<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">'
  + rows.map((x) => `<tr><td style="color:#666;border-bottom:1px solid #eee;vertical-align:top">${esc(x[0])}</td><td style="border-bottom:1px solid #eee"><b>${esc(x[1]).replace(/\n/g, '<br>')}</b></td></tr>`).join('') + '</table>';
const short = (r) => `Unit ${r.unit}, ${nice(r.checkin).replace(/, \d{4}$/, '')} to ${nice(r.checkout).replace(/, \d{4}$/, '')}`;
const headcount = (c) => `${c.a21 + c.a18 + c.kids} total: ${c.a21} age 21+, ${c.a18} age 18 to 20, ${c.kids} under 18`;

// Full registration rows, guest names included. Used only in the email to management.
function fullRows(r, ref, now) {
  return [
    ['Reference', ref], ['Unit', r.unit], ['Check in', `${nice(r.checkin)}, arriving about ${fmtTime(r.arrival)}`], ['Check out', nice(r.checkout)],
    ['Nights', String(r.nights)],
    ['Ages of everyone staying', r.guests.map((g, i) => `${i + 1}. ${g.name ? g.name + ', ' : ''}${g.age}${i ? '' : ' (booked the stay)'}`).join('\n')], ['Head count', headcount(r.counts)],
    ['Under 21 with parent or guardian', r.counts.a18 + r.counts.kids ? 'Yes, confirmed' : ''],
    ['Vehicles', r.vehicles], ['Parking space', r.parking], ['Booked through', r.platform],
    ['Building rules sent to guests', 'Yes'], ['No pets', 'Confirmed'],
    ['Rental agreement', r.agreement ? `Attached (${r.agreement.filename})` : 'Not attached'],
    ['Owner', `${r.ownerName}, ${r.ownerEmail}` + (r.ownerPhone ? `, ${r.ownerPhone}` : '')], ['Manager', r.manager],
    ['Notes', r.notes], ['Filed', nowET(now) + ` (${r.hoursAhead >= 0 ? plural(r.hoursAhead, 'hour') + ' before arrival' : 'after arrival'})`],
  ].filter((x) => x[1]);
}
// Short rows for status emails: no guest names.
const statusRows = (rec) => [['Reference', rec.ref], ['Unit', rec.unit], ['Check in', nice(rec.checkin)], ['Check out', nice(rec.checkout)],
  ['Guests', headcount(rec.counts)], ['ID check reference', rec.id.session || '']].filter((x) => x[1]);

/* ---------- filing ---------- */
async function register(raw, now = Date.now()) {
  const { reg: r, flags, error, field } = check(raw, now);
  if (error) return { ok: false, status: 400, error, field };
  if (!process.env.RESEND_API_KEY || !process.env.STRIPE_SECRET_KEY || !kv()) {
    console.error('Guest registration not filed: RESEND_API_KEY, STRIPE_SECRET_KEY and the KV store must all be set.');
    return { ok: false, status: 503, error: 'Registration is not set up yet. Please email management.' };
  }
  const ref = 'G' + r.unit + '-' + r.checkin.slice(5).replace('-', '') + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const rec = {
    ref, unit: r.unit, checkin: r.checkin, checkout: r.checkout, arrival: r.arrival, nights: r.nights, counts: r.counts,
    bookerName: r.bookerName, ownerName: r.ownerName, ownerEmail: r.ownerEmail, manager: r.manager, platform: r.platform,
    flags, status: 'waiting', reasons: [], filed: now, hoursAhead: r.hoursAhead, id: {}, log: [[now, 'Filed']],
  };
  const session = await newSession(rec);
  rec.id.session = session.id;
  await save(rec);

  const link = idLink(ref);
  const sent = await mail({ from: FROM(), to: TO(), reply_to: r.ownerEmail,
    subject: (flags.length ? 'Check: ' : '') + `Guest registration ${short(r)} (${plural(r.total, 'guest')}), waiting for ID check`,
    text: (flags.length ? 'To note:\n- ' + flags.join('\n- ') + '\n\n' : '') + 'Waiting for the ID check. You will get a second email with the result.\n\n'
      + fullRows(r, ref, now).map((x) => `${x[0]}: ${x[1]}`).join('\n'),
    html: (flags.length ? box(AMBER, 'To note', flags) : '') + para('Waiting for the ID check. You will get a second email with the result.') + table(fullRows(r, ref, now)),
    attachments: r.agreement ? [r.agreement] : undefined });
  if (!sent) return { ok: false, status: 502, error: 'Could not send. Please try again.' };

  const intro = `Your guest registration is filed. Next, send this link to the person who booked. It asks for a photo of their driver's license or passport and a quick selfie, and takes about two minutes. They must be ${MIN_BOOKER} or older.`;
  const guestNote = `Message you can copy to your guest:\n\nBefore your stay at Coastal Edge, the building asks the person who booked to confirm their ID. It takes about two minutes and is done by Stripe. The ID images are deleted after the check. ${link}`;
  await mail({ from: FROM(), to: [r.ownerEmail], reply_to: REPLY(), subject: `Filed, waiting for ID check: ${short(r)} (ref ${ref})`,
    text: intro + '\n\nID check link: ' + link + '\n\nDo not send the door code yet. You will get an email when the stay is approved.' + (flags.length ? '\n\nManagement will note:\n- ' + flags.join('\n- ') : '')
      + '\n\n' + guestNote
      + '\n\n' + fullRows(r, ref, now).map((x) => `${x[0]}: ${x[1]}`).join('\n'),
    html: para(intro) + para('ID check link: ' + link) + box(AMBER, 'Do not send the door code yet.', ['You will get an email when the stay is approved.']) + (flags.length ? box(AMBER, 'Management will note', flags) : '') + para(guestNote) + table(fullRows(r, ref, now)) });
  return { ok: true, ref, review: flags, idLink: link };
}

/* ---------- results ---------- */
async function decide(rec, status, reasons, by, now = Date.now()) {
  if (rec.status === status && JSON.stringify(rec.reasons) === JSON.stringify(reasons)) return rec;
  rec.status = status; rec.reasons = reasons; rec.decided = now; rec.log.push([now, STATUS[status] + (by ? ` (${by})` : '') + (reasons.length ? ': ' + reasons.join('; ') : '')]);
  await save(rec);
  const rows = statusRows(rec);
  const late = rec.flags.filter((f) => /^Late/.test(f));
  let subject, ownerText, color;
  if (status === 'approved') {
    subject = `Approved: guest registration ${short(rec)} (ref ${rec.ref})`; color = GREEN;
    ownerText = 'The stay is approved. You can now send the guests their door code.' + (late.length ? ' Note: this registration was filed late. Please file at least 24 hours before arrival.' : '');
  } else if (status === 'review') {
    subject = `Needs review: guest registration ${short(rec)} (ref ${rec.ref})`; color = AMBER;
    ownerText = 'The ID check is done, but management needs to look at one thing before the stay is approved. Do not send the door code yet. You will get an email with the decision.';
  } else {
    subject = `Not approved: guest registration ${short(rec)} (ref ${rec.ref})`; color = RED;
    ownerText = 'The stay is not approved. Do not send the guests the door code. Questions: Townsmen Properties, 732-988-0048.';
  }
  const lines = reasons.concat(rec.flags.filter((f) => !reasons.includes(f)));
  const text = ownerText + (lines.length ? '\n\n- ' + lines.join('\n- ') : '') + '\n\n' + rows.map((x) => `${x[0]}: ${x[1]}`).join('\n');
  const html = box(color, STATUS[status], [ownerText]) + (lines.length ? box(AMBER, 'Details', lines) : '') + table(rows);
  await mail({ from: FROM(), to: [rec.ownerEmail], reply_to: REPLY(), subject, text, html });
  await mail({ from: FROM(), to: TO(), reply_to: rec.ownerEmail, subject, text: text + `\n\nDashboard: ${SITE()}/owners/guest-dashboard/`, html: html + para(`Dashboard: ${SITE()}/owners/guest-dashboard/`) });
  return rec;
}

// Reads the Stripe result for one waiting registration and decides it. Safe to call again and again.
async function refresh(rec, now = Date.now()) {
  if (!rec || rec.status !== 'waiting') return rec;
  let s = null;
  if (rec.id.session) { try { s = await getSession(rec.id.session); } catch (e) { console.error(e.message); } }
  if (s && s.status === 'verified') {
    const out = s.verified_outputs || {};
    const age = ageOn(out.dob, rec.checkin);
    rec.id = { session: rec.id.session, verified: true, at: now, age25: age >= MIN_BOOKER, nameMatch: rec.bookerName ? nameMatches(rec.bookerName, out.first_name, out.last_name) : null };
    redact(s.id);
    if (!(age >= MIN_BOOKER)) return decide(rec, 'rejected', [isNaN(age) ? 'ID check could not read a date of birth' : `Person who booked is under ${MIN_BOOKER} per their ID`], 'ID check', now);
    if (rec.id.nameMatch === false) return decide(rec, 'review', ['Name on the ID does not match the name on the form'], 'ID check', now);
    return decide(rec, 'approved', [], 'ID check', now);
  }
  if (now >= etMoment(rec.checkin, rec.arrival).getTime()) {
    if (s && s.id) stripe('POST', `identity/verification_sessions/${s.id}/cancel`).catch(() => {});
    return decide(rec, 'rejected', ['ID check was not finished by check in time'], 'automatic', now);
  }
  return rec;
}

// The booker's link: send them to Stripe, or say where things stand.
async function idStart(ref, t, back) {
  if (!signOk(ref, t)) return { page: 'bad' };
  let rec = await load(ref);
  if (!rec) return { page: 'bad' };
  if (back || rec.status !== 'waiting') rec = await refresh(rec);
  if (rec.status !== 'waiting') return { page: rec.status === 'rejected' ? 'closed' : 'done' };
  let s = await getSession(rec.id.session).catch(() => null);
  if (s && s.status === 'processing') return { page: 'done' };
  if (back && s && s.status === 'requires_input' && s.last_error) return { redirect: s.url || null, page: 'retry' };
  if (!s || !s.url || s.status === 'canceled') { s = await newSession(rec); rec.id.session = s.id; await save(rec); }
  return { redirect: s.url };
}

// Stripe webhook (optional, makes results instant). Verifies the signature on the raw body.
async function webhook(raw, sigHeader, now = Date.now()) {
  const wsecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!wsecret) return { status: 400 };
  const parts = Object.fromEntries(String(sigHeader || '').split(',').map((p) => p.split('=')));
  const expected = crypto.createHmac('sha256', wsecret).update(`${parts.t}.${raw}`).digest('hex');
  if (!parts.v1 || parts.v1.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected))
    || Math.abs(now / 1000 - Number(parts.t)) > 600) return { status: 400 };
  const ev = JSON.parse(raw);
  const ref = ev.data && ev.data.object && ev.data.object.metadata && ev.data.object.metadata.ref;
  if (ref && /^identity\.verification_session\./.test(ev.type)) await refresh(await load(ref), now);
  return { status: 200 };
}

// Daily run and dashboard load: decide anything still waiting whose result is in or whose check in has passed.
async function sweep(now = Date.now()) {
  if (!kv()) return { skipped: 'no store' };
  const all = await list(); let changed = 0;
  for (const rec of all) if (rec.status === 'waiting') { const before = rec.status; await refresh(rec, now); if (rec.status !== before) changed++; }
  return { checked: all.length, changed };
}

/* ---------- dashboard ---------- */
const adminOk = (key) => { const keys = String(process.env.GUEST_ADMIN_KEY || '').split(',').map((s) => s.trim()).filter((s) => s.length >= 8);
  return !!key && keys.some((k) => k.length === key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key))); };
const publicRow = (r) => ({ ref: r.ref, unit: r.unit, checkin: r.checkin, checkout: r.checkout, nights: r.nights, counts: r.counts, booker: r.bookerName, idRef: r.id.session || '',
  owner: r.ownerName, ownerEmail: r.ownerEmail, manager: r.manager, platform: r.platform, status: r.status, statusText: STATUS[r.status],
  reasons: r.reasons, flags: r.flags, filed: r.filed, hoursAhead: r.hoursAhead, id: { verified: !!r.id.verified, age25: r.id.age25, nameMatch: r.id.nameMatch }, log: r.log });
async function dashboard() { await sweep(); return (await list()).map(publicRow); }
async function override(ref, action, note, now = Date.now()) {
  const rec = await load(ref);
  if (!rec) return { ok: false, error: 'Not found.' };
  if (action === 'approve') await decide(rec, 'approved', note ? [clean(note, 200)] : [], 'management', now);
  else if (action === 'reject') await decide(rec, 'rejected', [clean(note, 200) || 'Rejected by management'], 'management', now);
  else return { ok: false, error: 'Unknown action.' };
  return { ok: true, row: publicRow(rec) };
}

module.exports = { check, register, refresh, idStart, webhook, sweep, dashboard, override, adminOk, etMoment, nameMatches, ageOn, sign, UNITS, STATUS, MIN_BOOKER };
