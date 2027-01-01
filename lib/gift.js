// January owner gift (/owners/gift/). Each owner picks one of the gifts below and confirms where to ship it.
// The pick is emailed to the sales inbox with a ready line for the vendor's order sheet, and the owner gets a copy.
// Nothing is stored on the website. Environment: RESEND_API_KEY (required), GIFT_TO (comma list; default LEAD_TO, then
// info@coastaledgenj.com), GIFT_FROM (optional). Keep GIFTS in step with GIFTS in sitedata.py.
const crypto = require('crypto');

const GIFTS = {
  coffee: 'Coffee and treats',
  sweets: 'Sweet treats',
  free: 'Gluten and nut free treats',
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

async function pick(raw) {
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
  const sent = await mail({ from: FROM(), to: TO(), reply_to: r.email, subject: `Gift pick: Unit ${r.unit}, ${GIFTS[r.gift]}`, text,
    html: table + `<p style="font-family:Arial,sans-serif;font-size:12px;color:#666">Order sheet line:<br><code>${esc(order).replace(/\t/g, ' | ')}</code></p>` });
  if (!sent) { console.log('Gift pick not emailed:\n' + text); return { ok: false, status: 502, error: 'Could not send. Please try again.' }; }
  const intro = `Thank you, ${r.name.split(' ')[0]}. We have your pick and will ship it this month. If anything below is wrong, just reply to this email.`;
  await mail({ from: FROM(), to: [r.email], reply_to: TO()[0], subject: 'Your Coastal Edge gift is on its way soon',
    text: intro + '\n\n' + list.filter((x) => x[0] !== 'Owner').map((x) => `${x[0]}: ${x[1]}`).join('\n'),
    html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(intro)}</p>` + table });
  return { ok: true, ref };
}

module.exports = { check, pick, GIFTS };
