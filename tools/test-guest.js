// Exercises api/guest.js (guest registration v2) with a stand-in for the email service. Run: node tools/test-guest.js  (nothing is sent)
const path = require('path');
const root = path.join(__dirname, '..');
const mails = [];
global.fetch = async (url, o) => { mails.push(JSON.parse(o.body)); return { ok: true, text: async () => '' }; };
process.env.RESEND_API_KEY = 'test';

const api = require(path.join(root, 'api/guest.js'));
const { check, etMoment, MANUAL } = require(path.join(root, 'lib/guest.js'));
const call = (body) => new Promise((resolve) => {
  const res = { statusCode: 200, setHeader() {}, end(s) { resolve({ status: this.statusCode, body: s && JSON.parse(s) }); } };
  api({ method: 'POST', headers: { 'x-forwarded-for': '9.9.9.' + Math.random() }, body }, res);
});
const ok = (c, label, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); if (!c) process.exitCode = 1; };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const good = () => ({ js: 1, unit: '306', checkin: day(5), checkout: day(8), arrival: '16:00',
  guests: [{ age: '40' }, { age: '38' }, { age: '12' }], id_vendor: 'Autohost (Checktiv)', id_ref: 'AH-12345',
  id_done: 'on', names_kept: 'on', guardian: 'on', rules_posted: 'on', no_pets: 'on', damage: 'on',
  parking: 'P12', vehicles: 'Gray Honda, NJ ABC123', owner_name: 'Pat Owner', owner_email: 'pat@example.com', platform: 'Airbnb' });

(async () => {
  let r = await call(good());
  ok(r.status === 200 && r.body.ok && r.body.approved && /^G306-/.test(r.body.ref) && !r.body.reasons.length, 'clean registration is approved', r.body.ref);
  ok(mails.length === 2 && mails[0].to.join() === 'general@townsmen.co' && /^Approved: guest registration Unit 306/.test(mails[0].subject), 'emails management first', mails[0].subject);
  ok(mails[1].to[0] === 'pat@example.com' && /^Approved/.test(mails[1].subject) && /door code/.test(mails[1].text), 'owner gets the approval');
  ok(/1\. 40 \(booked the stay\)/.test(mails[0].text) && /3 total: 2 age 21\+, 0 age 18 to 20, 1 under 18/.test(mails[0].text), 'ages and head count, no names');
  ok(/Autohost \(Checktiv\), reference AH-12345/.test(mails[0].text) && /Owner pays for any damage/.test(mails[0].text) && /posted in the unit/.test(mails[0].text), 'ID service, damage and house rules in email');

  mails.length = 0;
  r = await call({ ...good(), checkin: day(0), checkout: day(2), guests: [{ age: '20' }, { age: '19' }] });
  ok(r.status === 200 && !r.body.approved && r.body.reasons.length === 3 && /^Not approved/.test(mails[0].subject), 'under 25, short stay, no one 21+: not approved', r.body.reasons.join(' | '));

  mails.length = 0;
  const c = check({ ...good(), checkin: '2027-01-10', checkout: '2027-01-13' }, etMoment('2027-01-09', '17:00').getTime());
  ok(!c.error && !c.reasons.length && c.flags.some((f) => /^Late: filed 23 hours/.test(f)), '23 hours ahead: approved, marked late', c.flags.join('; '));
  r = await call({ ...good(), checkin: day(0), arrival: '23:00', checkout: day(3) });
  ok((r.body.flags || []).some((f) => /^Late/.test(f)) && / \(late\)/.test(mails[0].subject), 'late shows in subject');

  // Manual ID check
  mails.length = 0;
  r = await call({ ...good(), id_vendor: MANUAL, id_ref: '', id_who: 'Pat Owner', id_date: day(1), id_how: 'By video' });
  ok(r.body.approved && /manual ID check/.test(mails[0].subject) && /MANUAL CHECK, not an outside service\. Checked by video by Pat Owner/.test(mails[0].text), 'manual check allowed and marked', mails[0].subject);
  r = await call({ ...good(), id_vendor: MANUAL, id_ref: '', id_who: '', id_date: day(1), id_how: 'By video' });
  ok(r.status === 400 && r.body.field === 'id_who', 'manual check needs who');
  r = await call({ ...good(), id_vendor: MANUAL, id_who: 'Pat', id_date: day(1), id_how: '' });
  ok(r.status === 400 && r.body.field === 'id_how', 'manual check needs in person or video');

  // Required items
  for (const [k, v, f] of [['id_done', '', 'id_done'], ['id_vendor', 'Airbnb', 'id_vendor'], ['id_ref', '', 'id_ref'], ['names_kept', '', 'names_kept'], ['guardian', '', 'guardian'],
    ['rules_posted', '', 'rules_posted'], ['no_pets', '', 'no_pets'], ['damage', '', 'damage'], ['unit', '999', 'unit'], ['checkout', day(4), 'checkout'], ['owner_email', 'x', 'owner_email']]) {
    r = await call({ ...good(), [k]: v });
    ok(r.status === 400 && r.body.field === f, `${k} required`, r.body.error);
  }
  r = await call({ ...good(), guests: [{ age: '40' }, { age: '' }] });
  ok(r.status === 400 && /guest 2/.test(r.body.error), 'missing age named', r.body.error);
  r = await call({ ...good(), guests: [{ age: '40' }, { age: '30' }], guardian: '' });
  ok(r.status === 200, 'no guardian box needed with no one under 21');
  r = await call({ ...good(), names_on: 1 });
  ok(r.status === 400 && /name of the person who booked/.test(r.body.error), 'with names on, names required');

  mails.length = 0;
  r = await call({ ...good(), agreement: { name: 'lease.pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64') } });
  ok(r.status === 200 && mails[0].attachments && mails[0].attachments[0].filename === 'lease.pdf', 'agreement attached to email');
  r = await call({ ...good(), agreement: { name: 'x.exe', data: 'AAAA' } });
  ok(r.status === 400, 'bad file type refused');

  mails.length = 0;
  r = await call({ ...good(), website: 'spam' });
  ok(r.body.ok && mails.length === 0, 'bot honeypot drops silently');
  ok(etMoment('2027-07-04', '16:00').toISOString() === '2027-07-04T20:00:00.000Z' && etMoment('2027-01-04', '16:00').toISOString() === '2027-01-04T21:00:00.000Z', 'Eastern time handled');
})();
