// Exercises guest registration v3 (form, payment, ID check, result) with stand-ins for Stripe and the email service.
// Run: node tools/test-guest.js  (nothing is sent, nothing is charged)
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const mails = [], calls = [];
const sessions = {}; // fake Stripe: checkout and identity sessions by id
const idem = {};
let n = 0;
const reply = (j, replayed) => ({ ok: true, json: async () => j, text: async () => '', headers: { get: (h) => (h === 'idempotent-replayed' && replayed ? 'true' : null) } });
const unform = (body) => { const o = { metadata: {} }; for (const [k, v] of new URLSearchParams(body || '')) { const m = k.match(/^metadata\[(.+)\]$/); if (m) o.metadata[m[1]] = v; else o[k] = v; } return o; };
global.fetch = async (url, o = {}) => {
  if (url.startsWith('https://api.resend.com')) { mails.push(JSON.parse(o.body)); return reply({}); }
  const p = url.replace('https://api.stripe.com/v1/', ''); calls.push([o.method, p, o.body]);
  const key = o.headers && o.headers['Idempotency-Key'];
  if (key && idem[key]) return reply(sessions[idem[key]], true);
  let out;
  if (p === 'checkout/sessions') { const f = unform(o.body); out = { id: 'cs_' + (++n), url: 'https://checkout.stripe.com/c/pay/cs_' + n, payment_status: 'unpaid', metadata: f.metadata, amount_total: +f['line_items[0][price_data][unit_amount]'] }; }
  else if (p === 'identity/verification_sessions') { const f = unform(o.body); out = { id: 'vs_' + (++n), status: 'requires_input', url: 'https://verify.stripe.com/start/vs_' + n, metadata: f.metadata }; }
  else if (/\/redact$/.test(p)) { const s = sessions[p.split('/')[2]]; s.redaction = { status: 'processing' }; out = s; }
  else if (/\/cancel$/.test(p)) { const s = sessions[p.split('/')[2]]; s.status = 'canceled'; out = s; }
  else if (p.startsWith('identity/verification_sessions?')) out = { data: Object.values(sessions).filter((s) => /^vs_/.test(s.id) && s.status === 'requires_input') };
  else { const id = decodeURIComponent(p.split('/')[2].split('?')[0]); out = sessions[id]; }
  if (out && out.id) sessions[out.id] = out;
  if (key) idem[key] = out.id;
  return reply(out);
};
process.env.RESEND_API_KEY = 'test'; process.env.STRIPE_SECRET_KEY = 'sk_test'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

const api = require(path.join(root, 'api/guest.js'));
const idApi = require(path.join(root, 'api/guest-id.js'));
const G = require(path.join(root, 'lib/guest.js'));
const call = (body) => new Promise((resolve) => {
  const res = { statusCode: 200, setHeader() {}, end(s) { resolve({ status: this.statusCode, body: s && JSON.parse(s) }); } };
  api({ method: 'POST', headers: { 'x-forwarded-for': '9.9.9.' + Math.random() }, body }, res);
});
const go = (url) => new Promise((resolve) => {
  const h = {}; const res = { statusCode: 200, setHeader(k, v) { h[k] = v; }, end() { resolve({ status: this.statusCode, to: h.Location }); } };
  idApi({ method: 'GET', url, headers: {} }, res);
});
const hook = (type, obj) => { const raw = JSON.stringify({ type, data: { object: obj } }); const t = Math.floor(Date.now() / 1000);
  return G.webhook(raw, `t=${t},v1=${crypto.createHmac('sha256', 'whsec_test').update(`${t}.${raw}`).digest('hex')}`); };
const ok = (c, label, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); if (!c) process.exitCode = 1; };
const day = (k) => new Date(Date.now() + k * 86400000).toISOString().slice(0, 10);
const good = () => ({ js: 1, unit: '306', checkin: day(5), checkout: day(8), arrival: '16:00',
  guests: [{ age: '40' }, { age: '38' }, { age: '12' }], names_kept: 'on', guardian: 'on', rules_posted: 'on', no_pets: 'on', damage: 'on',
  vehicles: 'Gray Honda, NJ ABC123', owner_name: 'Pat Owner', owner_email: 'pat@example.com', platform: 'Airbnb' });

(async () => {
  // 1. Form passes: owner is sent to pay, nothing emailed yet.
  let r = await call(good());
  ok(r.status === 200 && r.body.ok && /^https:\/\/checkout\.stripe\.com/.test(r.body.pay) && r.body.approved === null && /^G306-/.test(r.body.ref), 'clean form goes to payment', r.body.ref);
  const cs = Object.values(sessions).find((s) => /^cs_/.test(s.id));
  ok(cs.amount_total === 300 && cs.metadata.ages === '40,38,12' && cs.metadata.email === 'pat@example.com' && !cs.metadata.names, 'fee $3, ages and owner ride with the payment, no names');
  ok(mails.length === 0, 'no email before payment');

  // 2. Paid: owner lands on the next page, gets the guest link by email once.
  cs.payment_status = 'paid';
  let g = await go('/api/guest-id/?cs=' + cs.id);
  ok(/^\/owners\/guest-registration\/next\/\?ref=G306-.+&v=vs_\d+&t=[0-9a-f]{16}$/.test(g.to), 'after payment, owner sees the guest link page', g.to);
  ok(mails.length === 1 && mails[0].to[0] === 'pat@example.com' && /^Next step: send the ID check link/.test(mails[0].subject) && /\/id\/\?v=vs_/.test(mails[0].text), 'owner emailed the guest link');
  await hook('checkout.session.completed', cs);
  ok(mails.length === 1 && Object.values(sessions).filter((s) => /^vs_/.test(s.id)).length === 1, 'webhook for the same payment adds no second check or email');
  const vs = Object.values(sessions).find((s) => /^vs_/.test(s.id));
  ok(vs.metadata.ref === cs.metadata.ref && vs.metadata.paid === cs.id, 'ID check carries the stay');

  // 3. Guest opens the link: sent to Stripe. Bad token: link not found.
  const q = new URLSearchParams(g.to.split('?')[1]);
  g = await go(`/api/guest-id/?v=${q.get('v')}&t=${q.get('t')}`);
  ok(g.to === vs.url, 'guest link goes to Stripe', g.to);
  g = await go(`/api/guest-id/?v=${q.get('v')}&t=0000000000000000`);
  ok(g.to === '/owners/id-check/?s=bad', 'tampered link refused');

  // 4a. A failed try: owner told, guest can retry.
  mails.length = 0;
  vs.last_error = { code: 'selfie_face_mismatch' };
  await hook('identity.verification_session.requires_input', vs);
  ok(mails.length === 1 && /^ID check needs another try/.test(mails[0].subject) && /selfie did not match/.test(mails[0].text), 'failed try: owner told to have them try again');

  // 4b. Verified, 25+: approved to both, then Stripe deletes the ID data.
  mails.length = 0; calls.length = 0;
  Object.assign(vs, { status: 'verified', last_error: null, verified_outputs: { dob: { year: +day(5).slice(0, 4) - 40, month: 1, day: 1 } } }); // form says 40
  await hook('identity.verification_session.verified', vs);
  ok(mails.length === 2 && mails[0].to.join() === 'general@townsmen.co' && /^Approved: guest registration Unit 306/.test(mails[0].subject) && /^Approved/.test(mails[1].subject) && mails[1].to[0] === 'pat@example.com', 'ID age matches the form: approved emails to management and owner', mails[0].subject);
  ok(calls.some((c) => /\/redact$/.test(c[1])), 'ID data deleted at Stripe');
  ok(/1\. 40 \(booked the stay\)/.test(mails[0].text) && /3 guests: 2 age 21 or older, 0 age 18 to 20, 1 under age 18/.test(mails[0].text) && /ID confirmed by Stripe Identity .*matches the form/.test(mails[0].text) && !/too young|under 25/i.test(mails[0].text), 'email has ages, head count and ID result, no names');
  mails.length = 0;
  await hook('identity.verification_session.verified', vs);
  ok(mails.length === 0, 'repeat webhook sends nothing more');
  g = await go(`/api/guest-id/?v=${q.get('v')}&t=${q.get('t')}`);
  ok(g.to === '/owners/id-check/?s=done', 'link after the check says done');

  // 4c. ID age differs from the form: not approved, worded as a mismatch.
  mails.length = 0;
  const young = { id: 'vs_y', status: 'verified', metadata: { ...vs.metadata }, verified_outputs: { dob: { year: new Date().getFullYear() - 30, month: 1, day: 1 } } };
  sessions.vs_y = young;
  await G.result(await G.ID.get('vs_y'));
  ok(mails.length === 2 && /^Not approved/.test(mails[0].subject) && /ID does not match the form/.test(mails[0].text) && !/too young|under 25/i.test(mails[0].text), 'ID age differs from the form: not approved as a mismatch');

  // Birthday between filing and check in: either age matches.
  mails.length = 0;
  const bday = { id: 'vs_b', status: 'verified', metadata: { ...vs.metadata, ages: '40,38', checkin: '2027-01-05', checkout: '2027-01-08', filed: String(Date.parse('2026-12-31T15:00:00Z')) }, verified_outputs: { dob: { year: 1986, month: 1, day: 2 } } };
  sessions.vs_b = bday;
  await G.result(await G.ID.get('vs_b'));
  ok(/^Approved/.test(mails[0].subject), 'turns 41 two days after filing, form says 40: still matches');

  // 4d. Not done by check in time: the daily run closes it.
  mails.length = 0;
  const late = { id: 'vs_l', status: 'requires_input', metadata: { ...vs.metadata, checkin: day(-1) } };
  sessions.vs_l = late;
  const sw = await G.sweep();
  ok(sw.closed === 1 && late.status === 'canceled' && mails.length === 2 && /not finished by check in time/.test(mails[0].text), 'unfinished by check in: not approved', JSON.stringify(sw));

  // Form rules that fail on their face: not approved at once, no charge.
  mails.length = 0; calls.length = 0;
  r = await call({ ...good(), checkin: day(0), checkout: day(2), guests: [{ age: '20' }, { age: '19' }] });
  ok(r.status === 200 && r.body.approved === false && !r.body.pay && r.body.reasons.length === 3 && /^Not approved/.test(mails[0].subject), 'under 25, short stay, no one 21+: not approved', r.body.reasons.join(' | '));
  ok(!calls.some((c) => c[1] === 'checkout/sessions'), 'not approved on the form: no payment asked');

  const c = G.check({ ...good(), checkin: '2027-01-10', checkout: '2027-01-13' }, G.etMoment('2027-01-09', '17:00').getTime());
  ok(!c.error && !c.reasons.length && c.flags.some((f) => /^Late: filed 23 hours/.test(f)), '23 hours ahead: allowed, marked late', c.flags.join('; '));

  // Required items
  for (const [k, v, f] of [['names_kept', '', 'names_kept'], ['guardian', '', 'guardian'], ['rules_posted', '', 'rules_posted'], ['no_pets', '', 'no_pets'],
    ['damage', '', 'damage'], ['unit', '999', 'unit'], ['platform', '', 'platform'], ['checkout', day(4), 'checkout'], ['owner_email', 'x', 'owner_email']]) {
    r = await call({ ...good(), [k]: v });
    ok(r.status === 400 && r.body.field === f, `${k} required`, r.body.error);
  }
  r = await call({ ...good(), guests: [{ age: '40' }, { age: '' }] });
  ok(r.status === 400 && /guest 2/.test(r.body.error), 'missing age named', r.body.error);
  r = await call({ ...good(), guests: [{ age: '40' }, { age: '30' }], guardian: '' });
  ok(r.status === 200 && r.body.pay, 'no guardian box needed with no one under 21');
  r = await call({ ...good(), names_on: 1 });
  ok(r.status === 400 && /name of the person who booked/.test(r.body.error), 'with names on, names required');
  r = await call({ ...good(), guests: Array(7).fill({ age: '30' }) });
  ok(r.status === 400 && /Maximum 6 guests total/.test(r.body.error), '7 guests refused', r.body.error);
  r = await call({ ...good(), platform: 'Other' });
  ok(r.status === 400 && r.body.field === 'platform_other', 'Other needs where it was booked', r.body.error);
  r = await call({ ...good(), platform: 'Other', platform_other: 'Booking.com' });
  ok(r.status === 200 && Object.values(sessions).some((x) => x.metadata && x.metadata.platform === 'Other: Booking.com'), 'Other plus where goes with the stay');
  r = await call({ ...good(), guests: Array(6).fill({ age: '30' }) });
  ok(r.status === 200, '6 guests allowed');
  r = await call({ ...good(), checkout: day(3) });
  ok(r.status === 400 && /after check in/.test(r.body.error), 'check out before check in refused');

  ok((await G.webhook('{"type":"x","data":{"object":{}}}', 't=1,v1=abc')).status === 400, 'webhook without a good signature refused');
  mails.length = 0;
  r = await call({ ...good(), website: 'spam' });
  ok(r.body.ok && mails.length === 0, 'bot honeypot drops silently');
  ok(G.etMoment('2027-07-04', '16:00').toISOString() === '2027-07-04T20:00:00.000Z' && G.etMoment('2027-01-04', '16:00').toISOString() === '2027-01-04T21:00:00.000Z', 'Eastern time handled');
})();
