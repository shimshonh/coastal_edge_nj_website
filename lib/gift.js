// January owner gift (/owners/gift/). Each owner picks one of the gifts below and confirms where to ship it.
// The pick is emailed to the sales inbox with a ready line for the vendor's order sheet, and the owner gets a copy.
// Nothing is stored on the website. Environment: RESEND_API_KEY (required), GIFT_TO (comma list; default LEAD_TO, then
// info@coastaledgenj.com), GIFT_FROM (optional), GIFT_SECRET (turns on the "Mark as shipped" link), SITE_URL (optional).
// Keep GIFTS in step with GIFTS in sitedata.py.
// Shipped email: the pick email carries a signed link to /owners/gift/shipped/. Whoever places the order opens it,
// types the tracking number, and the owner gets a "your gift has shipped" email. The link holds the owner's name,
// email and gift, signed with GIFT_SECRET, so it cannot be forged and nothing needs to be stored.
const crypto = require('crypto');

const GIFTS = {
  throw: 'Sherpa throw blanket',
  towel: 'Beach towel',
  bottle: 'Owala water bottle',
};
const UNITS = [201, 202, 203, 204, 205, 206, 207, 208, 301, 302, 303, 304, 305, 306, 307, 308,
  401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510].map(String);
const TO = () => (process.env.GIFT_TO || process.env.LEAD_TO || 'info@coastaledgenj.com').split(',').map((s) => s.trim()).filter(Boolean);
const FROM = () => process.env.GIFT_FROM || process.env.LEAD_FROM || 'Coastal Edge <info@coastaledgenj.com>';

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const emailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
const yes = (v) => v === true || v === 'on' || v === 'yes' || v === '1' || v === 1;

function check(raw) {
  const r = {
    unit: clean(raw.unit, 4), name: clean(raw.name, 100), email: clean(raw.email, 150).toLowerCase(), phone: clean(raw.phone, 40),
    gift: clean(raw.gift, 20), shipName: clean(raw.ship_name, 100), street: clean(raw.street, 150), apt: clean(raw.apt, 60),
    city: clean(raw.city, 80), state: clean(raw.state, 2).toUpperCase(), zip: clean(raw.zip, 10), notes: clean(raw.notes, 500),
    confirmed: yes(raw.confirmed),
  };
  if (!UNITS.includes(r.unit)) return { error: 'Please pick your unit.' };
  if (!r.name || !emailOk(r.email)) return { error: 'Please add your name and a valid email.' };
  if (!GIFTS[r.gift]) return { error: 'Please pick a gift.' };
  if (!r.street || !r.city) return { error: 'Please add the street and city to ship to.' };
  if (!/^[A-Z]{2}$/.test(r.state)) return { error: 'Please add the state as two letters, like NJ.' };
  if (!/^\d{5}(-\d{4})?$/.test(r.zip)) return { error: 'Please check the ZIP code.' };
  if (!r.confirmed) return { error: 'Please confirm the address is good for a January delivery.' };
  if (!r.shipName) r.shipName = r.name;
  return { r };
}

function rows(r, ref) {
  const addr = [r.street, r.apt].filter(Boolean).join(', ') + `, ${r.city}, ${r.state} ${r.zip}`;
  return [['Reference', ref], ['Unit', r.unit], ['Gift', GIFTS[r.gift]], ['Ship to', `${r.shipName}, ${addr}`],
    ['Owner', `${r.name}, ${r.email}` + (r.phone ? `, ${r.phone}` : '')], ['Delivery notes', r.notes]].filter((x) => x[1]);
}

async function mail(body) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) console.error('Resend error', res.status, await res.text().catch(() => ''));
  return res.ok;
}

const SITE = () => (process.env.SITE_URL || 'https://www.coastaledgenj.com').replace(/\/$/, '');
const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (body) => crypto.createHmac('sha256', process.env.GIFT_SECRET || '').update(body).digest('base64url');
function makeToken(r, ref) {
  const body = b64(JSON.stringify({ e: r.email, n: r.name, g: r.gift, u: r.unit, r: ref }));
  return body + '.' + sign(body);
}
function readToken(t) {
  if (!process.env.GIFT_SECRET) return null;
  const [body, mac] = String(t || '').split('.');
  if (!body || !mac) return null;
  const want = sign(body);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return emailOk(d.e) && GIFTS[d.g] ? d : null; } catch (e) { return null; }
}
// Personal invite link, one per unit: /owners/gift/?i=<token>. The token holds the unit and the last day to answer,
// signed with GIFT_SECRET. With GIFT_SECRET set, a pick needs a valid, unexpired invite, and the unit comes from it.
// Make the links with tools/gift_links.js. If a unit answers twice, the newest email wins (the emails say so).
function makeInvite(unit, lastDay) {
  const body = b64(JSON.stringify({ k: 'i', u: String(unit), x: lastDay }));
  return body + '.' + sign(body);
}
function readInvite(t, now = Date.now()) {
  if (!process.env.GIFT_SECRET) return null;
  const [body, mac] = String(t || '').split('.');
  if (!body || !mac) return null;
  const want = sign(body);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try {
    const d = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (d.k !== 'i' || !UNITS.includes(d.u) || !/^\d{4}-\d{2}-\d{2}$/.test(d.x)) return null;
    d.expired = now > Date.parse(d.x + 'T23:59:59-05:00'); // end of the last day, Jersey Shore time
    return d;
  } catch (e) { return null; }
}
const niceDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

const CARRIERS = {
  UPS: (n) => `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`,
  USPS: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}`,
  FedEx: (n) => `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}`,
};

// Sends the owner the "your gift has shipped" email. raw: { t, carrier, tracking }.
async function shipped(raw) {
  const d = readToken(raw.t);
  if (!d) return { ok: false, status: 403, error: 'This link is not valid.' };
  const carrier = clean(raw.carrier, 20), tracking = clean(raw.tracking, 60).replace(/\s+/g, '');
  if (!tracking) return { ok: false, status: 400, error: 'Please add the tracking number.' };
  if (!process.env.RESEND_API_KEY) return { ok: false, status: 503, error: 'Email is not set up yet.' };
  const link = CARRIERS[carrier] ? CARRIERS[carrier](tracking) : '';
  const first = d.n.split(' ')[0];
  const lines = [`Hi ${first},`, '', `Your Coastal Edge gift (${GIFTS[d.g].toLowerCase()}) is on its way.`,
    `Tracking: ${carrier ? carrier + ' ' : ''}${tracking}` + (link ? `\n${link}` : ''), '', 'Thank you again for being part of Coastal Edge. Enjoy!', '', 'Coastal Edge'];
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#22323b">`
    + `<p>Hi ${esc(first)},</p><p>Your Coastal Edge gift (${esc(GIFTS[d.g].toLowerCase())}) is on its way.</p>`
    + `<p><b>Tracking:</b> ${esc((carrier ? carrier + ' ' : '') + tracking)}` + (link ? `<br><a href="${esc(link)}" style="color:#a8644f">Track your package</a>` : '') + '</p>'
    + '<p>Thank you again for being part of Coastal Edge. Enjoy!</p><p>Coastal Edge</p></div>';
  const sent = await mail({ from: FROM(), to: [d.e], reply_to: TO()[0], subject: 'Your Coastal Edge gift has shipped', text: lines.join('\n'), html });
  if (!sent) return { ok: false, status: 502, error: 'Could not send. Please try again.' };
  await mail({ from: FROM(), to: TO(), subject: `Shipped: Unit ${d.u}, ${GIFTS[d.g]}`, text: `Shipping email sent to ${d.n} (${d.e}), ${carrier} ${tracking}. Ref ${d.r}.` });
  return { ok: true, name: d.n };
}

async function pick(raw, now = Date.now()) {
  let inv = null;
  if (process.env.GIFT_SECRET) {
    inv = readInvite(raw.i, now);
    if (!inv) return { ok: false, status: 403, error: 'Please use the personal link from your gift email.' };
    if (inv.expired) return { ok: false, status: 410, error: `Sorry, picks closed on ${niceDay(inv.x)}. Please reply to the gift email and we will help.` };
    raw = { ...raw, unit: inv.u };
  }
  const { r, error } = check(raw);
  if (error) return { ok: false, status: 400, error };
  if (!process.env.RESEND_API_KEY) { console.error('Gift pick not sent: RESEND_API_KEY is not set.'); return { ok: false, status: 503, error: 'Email is not set up yet.' }; }
  const ref = 'GIFT' + r.unit + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const list = rows(r, ref);
  // One tab separated line to paste into the vendor's order sheet.
  const order = [r.unit, GIFTS[r.gift], r.shipName, r.street, r.apt, r.city, r.state, r.zip, r.phone, r.email].join('\t');
  const text = list.map((x) => `${x[0]}: ${x[1]}`).join('\n') + '\n\nOrder sheet line (unit, gift, name, street, apt, city, state, zip, phone, email):\n' + order;
  const table = '<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">'
    + list.map((x) => `<tr><td style="color:#666;border-bottom:1px solid #eee;vertical-align:top">${esc(x[0])}</td><td style="border-bottom:1px solid #eee"><b>${esc(x[1])}</b></td></tr>`).join('') + '</table>';
  const shipLink = process.env.GIFT_SECRET ? `${SITE()}/owners/gift/shipped/?t=${makeToken(r, ref)}` : '';
  const sent = await mail({ from: FROM(), to: TO(), reply_to: r.email, subject: `Gift pick: Unit ${r.unit}, ${GIFTS[r.gift]}`,
    text: text + '\n\nOne gift per unit: if this unit sends another pick' + (inv ? ` before ${niceDay(inv.x)}` : '') + ', use the newest one.' + (shipLink ? `\n\nWhen it ships, open this link and add the tracking number to email the owner:\n${shipLink}` : ''),
    html: table + `<p style="font-family:Arial,sans-serif;font-size:12px;color:#666">Order sheet line:<br><code>${esc(order).replace(/\t/g, ' | ')}</code></p>`
      + `<p style="font-family:Arial,sans-serif;font-size:12px;color:#666">One gift per unit: if this unit sends another pick${inv ? ' before ' + esc(niceDay(inv.x)) : ''}, use the newest one.</p>`
      + (shipLink ? `<p style="font-family:Arial,sans-serif;font-size:14px"><a href="${esc(shipLink)}" style="background:#a8644f;color:#fff;padding:10px 16px;border-radius:3px;text-decoration:none;display:inline-block">Mark as shipped</a><br><span style="font-size:12px;color:#666">Add the tracking number when it ships. The owner gets an email with it.</span></p>` : '') });
  if (!sent) { console.log('Gift pick not emailed:\n' + text); return { ok: false, status: 502, error: 'Could not send. Please try again.' }; }
  const intro = `Thank you, ${r.name.split(' ')[0]}! We are ordering your ${GIFTS[r.gift].toLowerCase()} now, and we will email you the tracking number as soon as it ships. If anything below is wrong, just reply to this email` + (inv ? `, or use the same link again by ${niceDay(inv.x)} and we will go with your latest pick.` : '.');
  await mail({ from: FROM(), to: [r.email], reply_to: TO()[0], subject: 'Thank you! Your Coastal Edge gift is being ordered',
    text: intro + '\n\n' + list.filter((x) => x[0] !== 'Owner').map((x) => `${x[0]}: ${x[1]}`).join('\n'),
    html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(intro)}</p>` + table });
  return { ok: true, ref };
}

module.exports = { check, pick, shipped, makeToken, readToken, makeInvite, readInvite, GIFTS };
