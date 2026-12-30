// Exercises api/guest.js with a stand-in for the email service. Run: node tools/test-guest.js  (nothing is sent)
const path = require('path');
const root = path.join(__dirname, '..');
const mails = [];
global.fetch = async (url, o) => { mails.push({ url, body: JSON.parse(o.body) }); return { ok: true, text: async () => '' }; };
process.env.RESEND_API_KEY = 'test';

const api = require(path.join(root, 'api/guest.js'));
const { check, etMoment } = require(path.join(root, 'lib/guest.js'));
const call = (body) => new Promise((resolve) => {
  const res = { statusCode: 200, setHeader() {}, end(s) { resolve({ status: this.statusCode, body: s && JSON.parse(s) }); } };
  api({ method: 'POST', headers: { 'x-forwarded-for': '9.9.9.' + Math.random() }, body }, res);
});
const ok = (c, label, extra) => console.log((c ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : ''));
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const good = () => ({ js: 1, unit: '306', checkin: day(5), checkout: day(8), arrival: '16:00', booker_name: 'Dana Lee', booker_age: '40',
  adults_21: '2', adults_18: '0', minors: '0', parking: 'P12', vehicles: 'Gray Honda, NJ ABC123',
  id_checked: 'on', id_method: ['Checked photo IDs myself', 'Airbnb verified the booker'], rules_sent: 'on', no_pets: 'on', owner_name: 'Pat Owner', owner_email: 'pat@example.com', platform: 'Airbnb' });

(async () => {
  let r = await call(good());
  ok(r.status === 200 && r.body.ok && /^G306-/.test(r.body.ref) && r.body.review.length === 0, 'clean registration files', r.body.ref);
  ok(mails.length === 2 && mails[0].body.to.join() === 'general@townsmen.co' && /^Guest registration Unit 306/.test(mails[0].body.subject), 'emails only management, then owner copy', mails[0].body.to + ' | ' + mails[0].body.subject);
  ok(/Checked photo IDs myself, Airbnb verified the booker/.test(mails[0].body.text), 'ID methods listed in email');
  ok(!/Sam|names/.test(mails[0].body.text) && /2 age 21\+/.test(mails[0].body.text), 'head counts only, no guest names');
  ok(mails[1].body.to[0] === 'pat@example.com' && /door code/.test(mails[1].body.text), 'owner copy has door code note');

  mails.length = 0;
  r = await call({ ...good(), checkin: day(0), checkout: day(1), booker_age: '22', adults_21: '0', adults_18: '1', minors: '1' });
  const rv = (r.body.review || []).join(' | ');
  ok(r.status === 200 && /hours before arrival|after the guests arrived/.test(rv) && /minimum is 3/.test(rv) && /25 or older/.test(rv) && /No guest 21/.test(rv) && /under 21/.test(rv), 'rule problems flagged', rv);
  ok(/^NEEDS REVIEW/.test(mails[0].body.subject), 'subject says needs review');

  r = await call({ ...good(), id_checked: '' });
  ok(r.status === 400 && /photo ID/.test(r.body.error), 'ID confirmation required');
  r = await call({ ...good(), id_method: [] });
  ok(r.status === 400 && /how the IDs/.test(r.body.error), 'ID method required');
  r = await call({ ...good(), adults_21: '0', adults_18: '0' });
  ok(r.status === 400, 'adult count required');
  r = await call({ ...good(), unit: '999' });
  ok(r.status === 400, 'unit must be real');
  r = await call({ ...good(), checkout: day(4) });
  ok(r.status === 400, 'checkout after checkin');

  mails.length = 0;
  r = await call({ ...good(), agreement: { name: 'lease.pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64') } });
  ok(r.status === 200 && mails[0].body.attachments && mails[0].body.attachments[0].filename === 'lease.pdf', 'agreement attached to email');
  r = await call({ ...good(), agreement: { name: 'x.exe', data: 'AAAA' } });
  ok(r.status === 400, 'bad file type refused');

  mails.length = 0;
  r = await call({ ...good(), website: 'spam' });
  ok(r.body.ok && mails.length === 0, 'bot honeypot drops silently');

  // Daylight saving: 4 PM in July is 20:00 UTC, in January 21:00 UTC.
  ok(etMoment('2027-07-04', '16:00').toISOString() === '2027-07-04T20:00:00.000Z' && etMoment('2027-01-04', '16:00').toISOString() === '2027-01-04T21:00:00.000Z', 'Eastern time handled');
  const c = check({ ...good(), checkin: '2027-01-10', checkout: '2027-01-13' }, etMoment('2027-01-09', '17:00').getTime());
  ok(c.flags.some((f) => /23 hours/.test(f)), '23 hours ahead is late', c.flags.join('; '));
})();
