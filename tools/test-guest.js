// Exercises the guest registration v2 (lib/guest.js and its api files) with stand-ins for Resend, Stripe and Redis.
// Run: node tools/test-guest.js   (nothing is sent anywhere)
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const mails = [], stripeCalls = [];
const store = new Map(), zset = new Map();
let stripeState = { status: 'requires_input', dob: { day: 1, month: 6, year: 1980 }, first: 'Dana', last: 'Lee' };
let sessionN = 0;

global.fetch = async (url, o = {}) => {
  const json = (j, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => j, text: async () => JSON.stringify(j) });
  if (url.startsWith('https://api.resend.com')) { mails.push(JSON.parse(o.body)); return json({ id: 'm' }); }
  if (url.startsWith('https://api.stripe.com')) {
    stripeCalls.push({ url, method: o.method, body: o.body });
    if (o.method === 'POST' && /verification_sessions$/.test(url)) { sessionN++; return json({ id: 'vs_test' + sessionN, status: 'requires_input', url: 'https://verify.stripe.com/start/' + sessionN }); }
    if (o.method === 'GET') {
      const id = url.match(/verification_sessions\/([^?]+)/)[1];
      return json({ id, status: stripeState.status, url: stripeState.status === 'requires_input' ? 'https://verify.stripe.com/start/x' : null,
        verified_outputs: stripeState.status === 'verified' ? { dob: stripeState.dob, first_name: stripeState.first, last_name: stripeState.last } : null });
    }
    return json({});
  }
  if (url === 'https://kv.test') {
    const [cmd, ...a] = JSON.parse(o.body);
    let result = null;
    if (cmd === 'SET') store.set(a[0], a[1]);
    else if (cmd === 'GET') result = store.get(a[0]) || null;
    else if (cmd === 'ZADD') zset.set(a[2], Number(a[1]));
    else if (cmd === 'ZRANGE') result = [...zset.entries()].sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    else if (cmd === 'ZREM') zset.delete(a[0]);
    return json({ result });
  }
  throw new Error('Unexpected fetch ' + url);
};
Object.assign(process.env, { RESEND_API_KEY: 'test', STRIPE_SECRET_KEY: 'sk_test', KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 't',
  GUEST_ADMIN_KEY: 'board-password-1', STRIPE_WEBHOOK_SECRET: 'whsec_test', GUEST_SECRET: 'secret' });

const G = require(path.join(root, 'lib/guest.js'));
const api = (file) => require(path.join(root, 'api', file));
const call = (handler, req) => new Promise((resolve) => {
  const headers = {};
  const res = { statusCode: 200, setHeader(k, v) { headers[k.toLowerCase()] = v; }, end(s) { let b = s; try { b = s && JSON.parse(s); } catch (e) {} resolve({ status: this.statusCode, body: b, headers }); } };
  handler({ method: 'GET', headers: { 'x-forwarded-for': '9.9.9.' + Math.random() }, url: '/', ...req }, res);
});
const ok = (c, label, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); if (!c) process.exitCode = 1; };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const good = () => ({ js: 1, unit: '306', checkin: day(5), checkout: day(8), arrival: '16:00',
  guests: [{ age: '40' }, { age: '38' }, { age: '12' }], guardian: 'on', parking: 'P12', vehicles: 'Gray Honda, NJ ABC123',
  rules_sent: 'on', no_pets: 'on', owner_name: 'Pat Owner', owner_email: 'pat@example.com', platform: 'Airbnb' });
const post = (body) => call(api('guest.js'), { method: 'POST', body });
const recOf = (ref) => JSON.parse(store.get('guest:' + ref));

(async () => {
  // Filing
  let r = await post(good());
  const ref = r.body.ref;
  ok(r.status === 200 && r.body.ok && /^G306-/.test(ref) && r.body.idLink.includes('/api/guest-id/?ref=' + ref), 'files and returns the ID check link', ref);
  ok(mails.length === 2 && mails[0].to.join() === 'general@townsmen.co' && mails[1].to[0] === 'pat@example.com', 'emails management, then the owner (no guest email)', mails.map((m) => m.to).join(' | '));
  ok(/1\. 40 \(booked the stay\)/.test(mails[0].text) && /3\. 12/.test(mails[0].text) && /3 total: 2 age 21\+, 0 age 18 to 20, 1 under 18/.test(mails[0].text), 'management email lists ages and head count');
  ok(/Do not send the door code yet/.test(mails[1].text) && mails[1].text.includes(r.body.idLink), 'owner email has the link and the door code warning');
  const rec = recOf(ref);
  ok(rec.status === 'waiting' && rec.id.session === 'vs_test1' && !('guests' in rec) && !rec.vehicles && rec.bookerName === '', 'store keeps no guest names, ages list or cars', Object.keys(rec).join(','));
  ok(/^\d+$/.test(String(rec.counts.a21)) && rec.counts.a21 === 2 && rec.counts.kids === 1, 'store keeps head counts');

  // Missing items are named
  r = await post({ ...good(), guests: [{ age: '40' }, { age: '' }] });
  ok(r.status === 400 && r.body.field === 'guests' && /guest 2/.test(r.body.error), 'missing age is named', r.body.error);
  r = await post({ ...good(), guardian: '' });
  ok(r.status === 400 && r.body.field === 'guardian', 'under 21 needs the guardian box');
  r = await post({ ...good(), guests: [{ age: '40' }, { age: '30' }], guardian: '' });
  ok(r.status === 200, 'no guardian box needed with no one under 21');
  r = await post({ ...good(), rules_sent: '' });
  ok(r.status === 400 && r.body.field === 'rules_sent', 'rules box required');
  r = await post({ ...good(), unit: '999' });
  ok(r.status === 400 && r.body.field === 'unit', 'unit must be real');
  r = await post({ ...good(), checkout: day(4) });
  ok(r.status === 400 && r.body.field === 'checkout', 'checkout after checkin');
  r = await post({ ...good(), names_on: 1 });
  ok(r.status === 400 && /name of the person who booked/.test(r.body.error), 'with names on, names are required');

  // Late filing is taken and marked late, not refused
  const c = G.check({ ...good(), checkin: '2027-01-10', checkout: '2027-01-13' }, G.etMoment('2027-01-09', '17:00').getTime());
  ok(!c.error && c.flags.some((f) => /^Late: filed 23 hours/.test(f)), '23 hours ahead is taken, marked late', c.flags.join('; '));

  // The guest's link sends them to Stripe
  const t = G.sign(ref);
  r = await call(api('guest-id.js'), { url: `/api/guest-id/?ref=${ref}&t=${t}` });
  ok(r.status === 302 && /verify\.stripe\.com/.test(r.headers.location), 'ID link redirects to Stripe', r.headers.location);
  r = await call(api('guest-id.js'), { url: `/api/guest-id/?ref=${ref}&t=wrongwrongwrongwrongwron` });
  ok(r.status === 302 && /s=bad/.test(r.headers.location), 'bad token refused');

  // Verified and 25+: approved, emails both, Stripe data redacted
  mails.length = 0; stripeCalls.length = 0; stripeState = { status: 'verified', dob: { day: 1, month: 6, year: 1980 }, first: 'Dana', last: 'Lee' };
  r = await call(api('guest-id.js'), { url: `/api/guest-id/?ref=${ref}&t=${t}&back=1` });
  ok(/s=done/.test(r.headers.location) && recOf(ref).status === 'approved', 'verified adult is approved', recOf(ref).status);
  ok(mails.length === 2 && /^Approved/.test(mails[0].subject) && /send the guests their door code/.test(mails[0].text), 'approval emails sent', mails.map((m) => m.subject).join(' | '));
  ok(stripeCalls.some((x) => /redact$/.test(x.url)), 'Stripe asked to delete the ID data');
  ok(!/Dana|Lee/.test(JSON.stringify(recOf(ref))), 'name from the ID is not stored');

  // Under 25 per the ID: not approved
  stripeState = { status: 'requires_input' };
  const r2 = (await post(good())).body.ref;
  stripeState = { status: 'verified', dob: { day: 1, month: 1, year: new Date().getFullYear() - 22 }, first: 'Kid', last: 'Young' };
  mails.length = 0;
  await G.refresh(recOf(r2));
  ok(recOf(r2).status === 'rejected' && /under 25/.test(recOf(r2).reasons[0]) && /^Not approved/.test(mails[0].subject), 'booker under 25 per ID is not approved');

  // Not done by check in time: not approved
  stripeState = { status: 'requires_input' };
  const r3 = (await post({ ...good(), checkin: day(1), checkout: day(4) })).body.ref;
  await G.sweep(Date.now() + 3 * 86400000);
  ok(recOf(r3).status === 'rejected' && /not finished by check in/.test(recOf(r3).reasons[0]), 'unfinished ID check is not approved at check in');

  // Names on: mismatch goes to review
  stripeState = { status: 'requires_input' };
  const r4 = (await post({ ...good(), names_on: 1, guests: [{ name: 'Dana Lee', age: 40 }, { name: 'Sam Lee', age: 38 }] })).body.ref;
  stripeState = { status: 'verified', dob: { day: 1, month: 6, year: 1980 }, first: 'Chris', last: 'Morgan' };
  await G.refresh(recOf(r4));
  ok(recOf(r4).status === 'review', 'names on: name mismatch needs review');
  ok(G.nameMatches('Dana Lee', 'DANA', 'LEE') && G.nameMatches('Rob Smith', 'Robert', 'Smith') && !G.nameMatches('Dana Lee', 'Chris', 'Morgan'), 'name match rules');

  // Webhook signature
  const raw = JSON.stringify({ type: 'identity.verification_session.verified', data: { object: { metadata: { ref: r4 } } } });
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', 'whsec_test').update(`${ts}.${raw}`).digest('hex');
  ok((await G.webhook(raw, `t=${ts},v1=${sig}`)).status === 200, 'webhook with good signature accepted');
  ok((await G.webhook(raw, `t=${ts},v1=${'0'.repeat(64)}`)).status === 400, 'webhook with bad signature refused');

  // Dashboard
  const admin = api('guest-admin.js');
  r = await call(admin, { headers: { 'x-guest-key': 'nope' } });
  ok(r.status === 401, 'dashboard needs the password');
  r = await call(admin, { headers: { 'x-guest-key': 'board-password-1' } });
  ok(r.status === 200 && r.body.rows.length >= 4 && r.body.rows.every((x) => !('guests' in x)), 'dashboard lists stays', r.body.rows.map((x) => x.status).join(','));
  mails.length = 0;
  r = await call(admin, { method: 'POST', headers: { 'x-guest-key': 'board-password-1' }, body: { ref: r4, action: 'approve', note: 'Name is her married name' } });
  ok(r.status === 200 && r.body.row.status === 'approved' && /^Approved/.test(mails[0].subject), 'management can approve from the dashboard');

  // Honeypot
  mails.length = 0;
  r = await post({ ...good(), website: 'spam' });
  ok(r.body.ok && mails.length === 0, 'bot honeypot drops silently');

  ok(G.etMoment('2027-07-04', '16:00').toISOString() === '2027-07-04T20:00:00.000Z' && G.etMoment('2027-01-04', '16:00').toISOString() === '2027-01-04T21:00:00.000Z', 'Eastern time handled');
})();
