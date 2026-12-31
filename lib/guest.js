// Short term rental guest registration, version 3 (STR Policy Rev 2.0 plus Shimshon's Dec 31 2026 answers to the Board).
//
// The unit owner (or their manager) files one form per stay and is responsible for it. The building never deals with guests.
// 1. The owner fills out the form: unit, dates, the age of everyone staying (up to 6, no names), and confirms the house
//    rules, no pets, parents or guardians for anyone under 21, and that the owner pays for any damage.
//    If the form already breaks a rule (person who booked under 25, under 3 nights, no one 21 or older), it is Not
//    approved right away and nothing is charged.
// 2. Otherwise the owner pays the ID check fee by card (Stripe Checkout). No account to open.
// 3. The owner gets a link to text or email the person who booked. They open it on their phone, take a photo of their
//    driver's license or passport and a selfie (Stripe Identity). No account or app.
// 4. The result comes back on its own and is emailed to the owner and management:
//      Approved      ID confirmed and it matches the form: the age on the ID is the age the owner entered for the
//                    person who booked (one year off is fine if their birthday falls between filing and check in).
//                    Late filings (under 24 hours) are marked late.
//      Not approved  the ID does not match the form, or the ID check was not finished by check in time (checked once a day).
//    The 25+ rule is applied only to the age on the form (Shimshon 12/31: the check just confirms the guest is who they
//    say they are and that the form is true; it never decides eligibility).
//    If a try fails (blurry photo, selfie does not match), the owner is told and the guest can use the same link again.
// 5. Right after the result we ask Stripe to delete the ID images and data (redact).
//
// What is kept, and where: this website stores nothing. The stay details ride along with the payment and the ID check
// at Stripe (as metadata) until the result. We read only "verified" and the date of birth (to check 25+). The full
// registration goes only to management by email (GUEST_TO).
//
// Environment: RESEND_API_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (Stripe webhook for checkout.session.completed and
//   identity.verification_session.*), CRON_SECRET (daily run). Optional: GUEST_TO (comma list, default general@townsmen.co),
//   GUEST_FROM, GUEST_REPLY_TO, GUEST_ID_FEE_CENTS (default 300, keep in step with guest_id_fee in sitedata.py), GUEST_SECRET.
const crypto = require('crypto');

// On a Vercel preview, links point back at the preview, not the live site.
const SITE = () => process.env.SITE_URL || (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_BRANCH_URL ? 'https://' + process.env.VERCEL_BRANCH_URL : 'https://www.coastaledgenj.com');
// Test mode (Stripe test key): subjects start with [TEST] and nothing goes to management unless GUEST_TEST_TO is set.
// Demo (a Vercel preview with no Stripe key, or GUEST_DEMO=on): the payment and ID check pages are stand-ins marked
// DEMO, nothing is charged and no email is sent to anyone.
const DEMO = () => process.env.GUEST_DEMO === 'on' || (process.env.VERCEL_ENV === 'preview' && !process.env.STRIPE_SECRET_KEY);
const TEST = () => /^sk_test_/.test(process.env.STRIPE_SECRET_KEY || '');
const TO = () => String((TEST() ? process.env.GUEST_TEST_TO : process.env.GUEST_TO || 'general@townsmen.co') || '').split(',').map((s) => s.trim()).filter(Boolean);
const FROM = () => process.env.GUEST_FROM || 'Coastal Edge Guest Registration <guests@coastaledgenj.com>';
const REPLY = () => process.env.GUEST_REPLY_TO || 'general@townsmen.co';
const FEE = () => Math.max(50, parseInt(process.env.GUEST_ID_FEE_CENTS, 10) || 300);
const TZ = 'America/New_York';
const MIN_BOOKER = 25, MIN_NIGHTS = 3, MAX_GUESTS = 6; // Shimshon 12/31. To change, also change guest_max in sitedata.py
// Keep in step with the Booked through choices in src/templates/guests.html.
const PLATFORMS = ['Airbnb', 'Vrbo', 'Rental agency or manager', 'Direct with owner', 'Other'];
const UNITS = [201, 202, 203, 204, 205, 206, 207, 208, 301, 302, 303, 304, 305, 306, 307, 308,
  401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510].map(String);

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yes = (v) => v === true || v === 'on' || v === 'yes' || v === '1' || v === 1;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));
const emailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
const nice = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const nowET = (t) => new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const money = (c) => '$' + (c / 100).toFixed(2);

// The moment a date and time on the Jersey Shore clock happens (handles daylight saving).
function etMoment(date, time) {
  const guess = new Date(`${date}T${time}:00Z`);
  const off = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' }).formatToParts(guess)
    .find((p) => p.type === 'timeZoneName').value; // like "GMT-5"
  const h = parseInt(off.replace('GMT', '') || '0', 10);
  return new Date(guess.getTime() - h * 3600000);
}

// Reads and checks the form. Returns { error, field } for something the owner must fix, or { reg, reasons, flags }.
// reasons make the stay Not approved. flags (late) are noted but the stay can still be approved.
function check(raw, now = Date.now()) {
  const guests = (Array.isArray(raw.guests) ? raw.guests : []).slice(0, MAX_GUESTS + 1)
    .map((g) => ({ name: clean(g && g.name, 100), age: parseInt(g && g.age, 10) }));
  const r = {
    unit: clean(raw.unit, 4), ownerName: clean(raw.owner_name, 100), ownerEmail: clean(raw.owner_email, 150).toLowerCase(),
    ownerPhone: clean(raw.owner_phone, 40), manager: clean(raw.manager, 100), platform: clean(raw.platform, 60),
    checkin: clean(raw.checkin, 10), checkout: clean(raw.checkout, 10), arrival: clean(raw.arrival, 5) || '16:00',
    guests, vehicles: clean(raw.vehicles, 200), notes: clean(raw.notes, 400),
  };
  const need = (field, error) => ({ error, field });
  if (!UNITS.includes(r.unit)) return need('unit', 'Please pick the unit.');
  if (!PLATFORMS.includes(r.platform)) return need('platform', 'Please pick where the stay was booked.');
  if (r.platform === 'Other') { const o = clean(raw.platform_other, 60); if (!o) return need('platform_other', 'Please say where the stay was booked.'); r.platform = 'Other: ' + o; }
  if (!isDate(r.checkin)) return need('checkin', 'Please add the check in date.');
  if (!isDate(r.checkout)) return need('checkout', 'Please add the check out date.');
  if (r.checkout <= r.checkin) return need('checkout', 'Check out must be after check in.');
  if (!/^\d{2}:\d{2}$/.test(r.arrival)) r.arrival = '16:00';
  if (!guests.length) return need('guests', 'Please list everyone staying, starting with the person who booked.');
  if (guests.length > MAX_GUESTS) return need('guests', `Maximum ${MAX_GUESTS} guests total, including children.`);
  for (let i = 0; i < guests.length; i++) {
    const who = i ? `guest ${i + 1}` : 'the person who booked';
    if (raw.names_on && !guests[i].name) return need('guests', `Please add the name of ${who}.`);
    if (isNaN(guests[i].age) || guests[i].age < 0 || guests[i].age > 110) return need('guests', `Please add the age of ${who}.`);
  }
  const under21 = guests.filter((g) => g.age < 21).length;
  if (!yes(raw.names_kept)) return need('names_kept', 'Please confirm you have the names and ages of everyone staying.');
  if (under21 && !yes(raw.guardian)) return need('guardian', 'Please confirm that everyone under 21 is staying with a parent or guardian.');
  if (!yes(raw.rules_posted)) return need('rules_posted', 'Please confirm the house rules are in your listing and posted in the unit.');
  if (!yes(raw.no_pets)) return need('no_pets', 'Please confirm that no pets will stay.');
  if (!yes(raw.damage)) return need('damage', 'Please confirm that you, the owner, are responsible for damage, cleaning and fines.');
  if (!r.ownerName) return need('owner_name', 'Please add the owner or agent name.');
  if (!emailOk(r.ownerEmail)) return need('owner_email', 'Please add a valid owner or agent email.');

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
  return { reg: r, reasons, flags };
}

/* ---------- the stay, packed into Stripe metadata (values up to 500 characters) ---------- */
function pack(r, ref, flags, now) {
  return {
    ref, unit: r.unit, checkin: r.checkin, checkout: r.checkout, arrival: r.arrival,
    ages: r.guests.map((g) => g.age).join(','), names: r.guests.some((g) => g.name) ? r.guests.map((g) => g.name.replace(/[,|]/g, ' ')).join('|').slice(0, 500) : '',
    owner: r.ownerName, email: r.ownerEmail, phone: r.ownerPhone, manager: r.manager, platform: r.platform,
    vehicles: r.vehicles, notes: r.notes, flags: flags.join('|').slice(0, 500), filed: String(now), hours: String(r.hoursAhead),
  };
}
function unpack(m) {
  const ages = String(m.ages || '').split(',').filter(Boolean).map(Number);
  const names = m.names ? String(m.names).split('|') : [];
  const guests = ages.map((age, i) => ({ age, name: names[i] || '' }));
  const counts = { a21: ages.filter((a) => a >= 21).length, a18: ages.filter((a) => a >= 18 && a < 21).length, kids: ages.filter((a) => a < 18).length };
  return {
    ref: m.ref, unit: m.unit, checkin: m.checkin, checkout: m.checkout, arrival: m.arrival || '16:00', guests, counts, total: ages.length,
    nights: Math.round((Date.parse(m.checkout) - Date.parse(m.checkin)) / 86400000),
    ownerName: m.owner, ownerEmail: m.email, ownerPhone: m.phone, manager: m.manager, platform: m.platform,
    vehicles: m.vehicles, notes: m.notes, flags: m.flags ? String(m.flags).split('|') : [], filed: Number(m.filed), hoursAhead: Number(m.hours),
  };
}
const meta = (obj, prefix = 'metadata') => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [`${prefix}[${k}]`, String(v)]));

/* ---------- signed guest link ---------- */
const secret = () => process.env.GUEST_SECRET || process.env.STRIPE_WEBHOOK_SECRET || process.env.RESEND_API_KEY || '';
const sign = (id) => crypto.createHmac('sha256', secret()).update('guest-id:' + id).digest('hex').slice(0, 16);
const signRef = (ref) => sign('ref:' + ref);
const signOk = (id, t) => !!secret() && typeof t === 'string' && t.length === 16 && crypto.timingSafeEqual(Buffer.from(sign(id)), Buffer.from(t));
const guestLink = (vs) => `${SITE()}/id/?v=${encodeURIComponent(vs)}&t=${sign(vs)}`;

/* ---------- Stripe (payment) and the ID check provider ---------- */
const stripe = require('./stripe');
// Swappable: set GUEST_ID_PROVIDER and add lib/idcheck/<name>.js with the same calls (see lib/idcheck/stripe.js).
const ID = require('./idcheck/' + String(process.env.GUEST_ID_PROVIDER || 'stripe').replace(/[^a-z0-9-]/g, ''));
function ageOn(dob, date) {
  if (!dob || !dob.year) return NaN;
  const [y, m, d] = date.split('-').map(Number);
  return y - dob.year - ((m < dob.month || (m === dob.month && d < dob.day)) ? 1 : 0);
}

/* ---------- email ---------- */
async function mail(body) {
  if (!body.to || !body.to.length) { console.log('Guest email skipped (test mode, no GUEST_TEST_TO):', body.subject); return true; }
  if (TEST() && !process.env.RESEND_API_KEY) { console.log('Guest email skipped (test mode, no RESEND_API_KEY):', body.subject); return true; }
  if (TEST()) body = { ...body, subject: '[TEST] ' + body.subject };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) console.error('Resend error', res.status, await res.text().catch(() => ''));
  return res.ok;
}
const para = (t) => `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(t).replace(/\n/g, '<br>')}</p>`;
const box = (color, title, lines) => `<p style="font-family:Arial,sans-serif;font-size:14px;background:${color[0]};border-left:4px solid ${color[1]};padding:10px 12px"><b>${esc(title)}</b>${lines.length ? '<br>' + lines.map(esc).join('<br>') : ''}</p>`;
const RED = ['#fdecea', '#b3261e'], GREEN = ['#e8f3ec', '#2e7d4f'], AMBER = ['#fff4e0', '#b26a00'];
const table = (list) => '<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">'
  + list.map((x) => `<tr><td style="color:#666;border-bottom:1px solid #eee;vertical-align:top">${esc(x[0])}</td><td style="border-bottom:1px solid #eee"><b>${esc(x[1]).replace(/\n/g, '<br>')}</b></td></tr>`).join('') + '</table>';
const short = (r) => `Unit ${r.unit}, ${nice(r.checkin).replace(/, \d{4}$/, '')} to ${nice(r.checkout).replace(/, \d{4}$/, '')}`;
const asText = (list) => list.map((x) => `${x[0]}: ${x[1]}`).join('\n');

function rows(r, idLine) {
  return [
    ['Reference', r.ref], ['Unit', r.unit], ['Check in', `${nice(r.checkin)}, arriving about ${fmtTime(r.arrival)}`], ['Check out', nice(r.checkout)],
    ['Nights', String(r.nights)],
    ['Ages of everyone staying', r.guests.map((g, i) => `${i + 1}. ${g.name ? g.name + ', ' : ''}${g.age}${i ? '' : ' (booked the stay)'}`).join('\n')],
    ['Head count', `${plural(r.total, 'guest')}: ${r.counts.a21} age 21 or older, ${r.counts.a18} age 18 to 20, ${r.counts.kids} under age 18`],
    ['ID check of person who booked', idLine],
    ['Owner confirms', ['Has the names and ages of everyone staying', r.counts.a18 + r.counts.kids ? 'Everyone under 21 is with a parent or guardian' : '',
      'House rules are in the listing and posted in the unit', 'No pets', 'Owner pays for any damage, cleaning or fines caused by guests'].filter(Boolean).join('\n')],
    ['Vehicles', r.vehicles], ['Booked through', r.platform],
    ['Owner', `${r.ownerName}, ${r.ownerEmail}` + (r.ownerPhone ? `, ${r.ownerPhone}` : '')], ['Manager', r.manager],
    ['Notes', r.notes], ['Filed', nowET(r.filed) + ` (${r.hoursAhead >= 0 ? plural(r.hoursAhead, 'hour') + ' before arrival' : 'after arrival'})`],
  ].filter((x) => x[1]);
}

// One result email to management and one to the owner.
async function decide(r, approved, reasons, idLine) {
  const late = r.flags.some((f) => /^Late/.test(f));
  const status = approved ? 'Approved' : 'Not approved';
  const head = approved
    ? 'Approved. You can send the guests their door code.' + (late ? ' This one was filed late. Please file at least 24 hours before arrival.' : '')
    : 'Not approved. Do not send the guests the door code. If something on the form was wrong, file a new form with the right details.';
  const list = rows(r, idLine);
  const text = head + (reasons.length ? '\n\nWhy:\n- ' + reasons.join('\n- ') : '') + (r.flags.length ? '\n\nNoted:\n- ' + r.flags.join('\n- ') : '') + '\n\n' + asText(list);
  const html = box(approved ? GREEN : RED, status, [head]) + (reasons.length ? box(RED, 'Why', reasons) : '') + (r.flags.length ? box(AMBER, 'Noted', r.flags) : '') + table(list);
  const sent = await mail({ from: FROM(), to: TO(), reply_to: r.ownerEmail, subject: `${status}${late ? ' (late)' : ''}: guest registration ${short(r)} (${plural(r.total, 'guest')})`, text, html });
  if (!sent) console.log('Guest registration not emailed:\n' + text);
  await mail({ from: FROM(), to: [r.ownerEmail], reply_to: REPLY(), subject: `${status}: guest registration ${short(r)} (ref ${r.ref})`,
    text: text + '\n\nQuestions: Townsmen Properties, 732-988-0048.', html: html + para('Questions: Townsmen Properties, 732-988-0048.') });
  return sent;
}

/* ---------- 1 and 2: the form, then payment ---------- */
async function register(raw, now = Date.now()) {
  const { reg: r, reasons, flags, error, field } = check(raw, now);
  if (error) return { ok: false, status: 400, error, field };
  if (DEMO()) {
    const ref = 'DEMO-' + r.unit + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    if (reasons.length) return { ok: true, ref, approved: false, reasons, flags };
    const d = Buffer.from(JSON.stringify({ ref, unit: r.unit, checkin: r.checkin, checkout: r.checkout, ages: r.guests.map((g) => g.age), flags })).toString('base64url');
    return { ok: true, ref, approved: null, reasons: [], flags, pay: `/owners/guest-registration/demo/?step=pay&d=${d}` };
  }
  if (!process.env.RESEND_API_KEY && !TEST()) { console.error('Guest registration: RESEND_API_KEY is not set.'); return { ok: false, status: 503, error: 'Registration is not set up yet. Please email management.' }; }
  const ref = 'G' + r.unit + '-' + r.checkin.slice(5).replace('-', '') + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  r.ref = ref; r.flags = flags; r.filed = now;
  // Breaks a rule on its face: Not approved now, nothing charged.
  if (reasons.length) {
    const sent = await decide(r, false, reasons, 'Not needed (not approved on the form)');
    if (!sent) return { ok: false, status: 502, error: 'Could not send. Please try again.' };
    return { ok: true, ref, approved: false, reasons, flags };
  }
  if (!process.env.STRIPE_SECRET_KEY) { console.error('Guest registration: STRIPE_SECRET_KEY is not set.'); return { ok: false, status: 503, error: 'The ID check is not set up yet. Please email management.' }; }
  const m = pack(r, ref, flags, now);
  const pay = await stripe('POST', 'checkout/sessions', {
    mode: 'payment', 'payment_method_types[0]': 'card', customer_email: r.ownerEmail, client_reference_id: ref, ...meta(m),
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(FEE()),
    'line_items[0][price_data][product_data][name]': `Guest ID check, Unit ${r.unit}, ${nice(r.checkin)}`,
    'payment_intent_data[description]': `Coastal Edge guest ID check ${ref}`,
    success_url: `${SITE()}/api/guest-id/?cs={CHECKOUT_SESSION_ID}`, cancel_url: `${SITE()}/owners/guest-registration/?paid=no`,
  }, 'pay-' + ref);
  return { ok: true, ref, approved: null, reasons: [], flags, pay: pay.url };
}

/* ---------- 3: after payment, start the ID check and send the owner the guest link ---------- */
async function afterPay(csId) {
  const cs = await stripe('GET', `checkout/sessions/${encodeURIComponent(csId)}`);
  const m = cs.metadata || {};
  if (cs.payment_status !== 'paid' || !m.ref) return null;
  const vs = await ID.create({ ...m, paid: cs.id }, 'vs-' + cs.id, `${SITE()}/api/guest-id/?back=${encodeURIComponent(m.ref)}&t=${signRef(m.ref)}`); // same answer if called again (owner's page and the webhook)
  const link = guestLink(vs.id);
  if (!vs.replayed) {
    const r = unpack(m);
    const intro = `Paid, thank you. Now send this link to the person who booked. On their phone it asks for a photo of their driver's license or passport and a selfie, and takes about two minutes. No account or app.`;
    const guestNote = `Before your stay at Coastal Edge, the building asks the person who booked to confirm their ID. It takes about two minutes on your phone: ${link}`;
    await mail({ from: FROM(), to: [r.ownerEmail], reply_to: REPLY(), subject: `Next step: send the ID check link, ${short(r)} (ref ${r.ref})`,
      text: intro + '\n\nID check link: ' + link + '\n\nDo not send the door code yet. You and management get an email with the result as soon as the check is done.\n\nMessage you can copy to your guest:\n' + guestNote,
      html: para(intro) + para('ID check link: ' + link) + box(AMBER, 'Do not send the door code yet.', ['You and management get an email with the result as soon as the check is done.']) + para('Message you can copy to your guest:\n' + guestNote) });
  }
  return { vs: vs.id, t: sign(vs.id), ref: m.ref, link };
}

/* ---------- 4: the guest's link and the result ---------- */
async function guestStart(v, t, now = Date.now()) {
  if (DEMO() && /^demo_[\w-]+$/.test(v)) return { redirect: `/owners/guest-registration/demo/?step=start&d=${v.slice(5)}` };
  if (!signOk(v, t)) return { page: 'bad' };
  const s = await ID.get(v).catch(() => null);
  if (!s || !s.meta.ref) return { page: 'bad' };
  if (s.status === 'verified' || s.status === 'processing') { if (s.status === 'verified') await result(s); return { page: 'done' }; }
  if (s.status === 'canceled') return { page: 'closed' };
  if (now >= etMoment(s.meta.checkin, s.meta.arrival || '16:00').getTime()) { await timeout(s); return { page: 'closed' }; }
  if (!s.url) return { page: 'retry' };
  return { redirect: s.url };
}

// The guest comes back from Stripe: read the result now (the webhook may not have arrived, or may not be set up).
async function guestBack(ref, t) {
  if (!secret() || typeof t !== 'string' || t.length !== 16 || !crypto.timingSafeEqual(Buffer.from(signRef(ref)), Buffer.from(t))) return { page: 'bad' };
  const s = await ID.findByRef(ref).catch(() => null);
  if (!s) return { page: 'bad' };
  if (s.status === 'verified') { await result(await ID.get(s.id)); return { page: 'done' }; }
  if (s.status === 'processing') return { page: 'done' };
  if (s.status === 'canceled') return { page: 'closed' };
  if (s.errorCode && !process.env.STRIPE_WEBHOOK_SECRET) await failedTry(s); // with a webhook, it sends this email instead
  return { page: s.errorCode ? 'retry' : 'done' };
}

async function result(s) {
  if (s.status !== 'verified' || s.handled) return false; // already handled
  const r = unpack(s.meta);
  const formAge = r.guests.length ? r.guests[0].age : NaN;
  const filedOn = new Date(r.filed || Date.now()).toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
  const ages = [ageOn(s.dob, filedOn), ageOn(s.dob, r.checkin)]; // a birthday between filing and check in is fine
  const known = !isNaN(ages[0]);
  // Stripe test mode always reads the date of birth as Jan 1, 1901: treat that as a match so a test can pass.
  const testId = TEST() && s.dob && s.dob.year === 1901 && s.dob.month === 1 && s.dob.day === 1;
  const ok = testId || (known && ages.includes(formAge));
  await ID.erase(s.id); // the provider deletes the ID images and data. Also marks this check as handled.
  await decide(r, ok, ok ? [] : [known ? 'The ID does not match the form: the age on the ID is not the age entered for the person who booked.' : 'The ID check could not confirm the date of birth, so it does not match the form.'],
    ok ? `ID confirmed by ${ID.name} (photo ID and selfie), matches the form. Check ${s.id}. ID data deleted after the check.`
      : `ID does not match the form (${ID.name} check ${s.id}). ID data deleted after the check.`);
  return true;
}

// A try that did not pass: tell the owner once per try. The guest can use the same link again.
async function failedTry(s) {
  if (s.status !== 'open' || !s.errorCode) return false;
  const r = unpack(s.meta);
  const why = { document_expired: 'the ID is expired', document_unverified_other: 'the ID could not be read', document_type_not_supported: 'that type of ID is not accepted',
    selfie_face_mismatch: 'the selfie did not match the ID photo', selfie_unverified_other: 'the selfie could not be checked', selfie_document_missing_photo: 'the ID has no photo',
    under_supported_age: 'the check could not be completed', consent_declined: 'they did not agree to the check' }[s.errorCode] || 'the photos could not be checked';
  const text = `The ID check for ${short(r)} did not pass yet: ${why}. Nothing more is charged. Ask the person who booked to open the same link again and retake the photos in good light, with the whole ID in the frame: ${guestLink(s.id)}\n\nIf it is not done by check in time, the stay is not approved.`;
  await mail({ from: FROM(), to: [r.ownerEmail], reply_to: REPLY(), subject: `ID check needs another try: ${short(r)} (ref ${r.ref})`, text, html: para(text) });
  return true;
}

async function timeout(s) {
  if (s.status === 'canceled' || s.status === 'verified') return false;
  await ID.cancel(s.id);
  await ID.erase(s.id);
  await decide(unpack(s.meta), false, ['The ID check was not finished by check in time.'], `Not finished (${ID.name} check ${s.id})`);
  return true;
}

// Stripe webhook: verifies the signature on the raw body.
async function webhook(raw, sigHeader, now = Date.now()) {
  const wsecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!wsecret) return { status: 400 };
  const pairs = String(sigHeader || '').split(',').map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]);
  const t = (pairs.find((p) => p[0] === 't') || [])[1];
  const expected = crypto.createHmac('sha256', wsecret).update(`${t}.${raw}`).digest('hex');
  const good = pairs.some((p) => p[0] === 'v1' && p[1].length === expected.length && crypto.timingSafeEqual(Buffer.from(p[1]), Buffer.from(expected)));
  if (!good || Math.abs(now / 1000 - Number(t)) > 600) return { status: 400 };
  const ev = JSON.parse(raw);
  const obj = (ev.data && ev.data.object) || {};
  if (!obj.metadata || !obj.metadata.ref) return { status: 200 };
  if (ev.type === 'checkout.session.completed') { await afterPay(obj.id); return { status: 200 }; }
  const e = ID.event ? ID.event(ev) : null; // ID check events, when the provider is Stripe. Another provider brings its own webhook.
  if (e && e.kind === 'verified') await result(await ID.get(e.id));
  else if (e && e.kind === 'failed') await failedTry(await ID.get(e.id));
  return { status: 200 };
}

// Once a day: any ID check still not done after check in time is closed and the stay is Not approved.
async function sweep(now = Date.now()) {
  if (!process.env.STRIPE_SECRET_KEY) return { skipped: 'no Stripe key' };
  const since = Math.floor(now / 1000) - 60 * 86400;
  const list = await ID.listOpen(since);
  let closed = 0;
  for (const s of list) {
    const m = s.meta;
    if (m.ref && m.checkin && now >= etMoment(m.checkin, m.arrival || '16:00').getTime() && await timeout(s)) closed++;
  }
  return { checked: list.length, closed };
}

module.exports = { DEMO, check, register, afterPay, guestStart, guestBack, result, failedTry, ID, webhook, sweep, etMoment, ageOn, sign, guestLink, pack, unpack, UNITS, MIN_BOOKER, FEE };
