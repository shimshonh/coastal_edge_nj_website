// Exercises the lead vetting flow (lib/flow.js, api/vet.js, api/followup.js) with a fake store and fake email.
// Run: node tools/test-flow.js   (nothing is sent anywhere)
const path = require('path');
const root = path.join(__dirname, '..');
Object.assign(process.env, { LEAD_FLOW: 'on', KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 'x', RESEND_API_KEY: 'test', LEAD_SECRET: 's3cret',
  AGENT_NAME: 'Mike Loundy', AGENT_EMAIL: 'agent@example.org', AGENT_PHONE: '732-330-6651', OWNER_EMAIL: 'owner@example.org', CRON_SECRET: 'cron', SHEET_WEBHOOK_URL: 'https://sheet.test', SHEET_SECRET: 'sh' });
const rows = {};
let picks = [];
const store = {}, zset = {}, mails = [];
global.fetch = async (url, o) => {
  const body = JSON.parse(o.body);
  if (url.startsWith('https://kv.test')) {
    const [cmd, k, a, b] = body; let result = null;
    if (cmd === 'SET') { store[k] = a; result = 'OK'; } else if (cmd === 'GET') result = store[k] || null;
    else if (cmd === 'ZADD') { zset[b] = Number(a); result = 1; } else if (cmd === 'ZRANGEBYSCORE') result = Object.keys(zset).filter((id) => zset[id] >= Number(a));
    return { ok: true, json: async () => ({ result }) };
  }
  if (url.startsWith('https://sheet.test') && body.action === 'examples') return { ok: true, json: async () => picks };
  if (url.startsWith('https://sheet.test')) { if (body.secret === 'sh') Object.assign(rows[body.fields['Lead ID']] = rows[body.fields['Lead ID']] || {}, body.fields); return { ok: true }; }
  mails.push(body); return { ok: true, text: async () => '' };
};
const dns = require('dns').promises; dns.resolveMx = async () => [{ exchange: 'mx.gmail.com' }];
const flow = require(path.join(root, 'lib/flow'));
const vet = require(path.join(root, 'api/vet.js'));
const follow = require(path.join(root, 'api/followup.js'));
const lead = require(path.join(root, 'api/lead.js'));
const check = (ok, label, extra) => console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : ''));
const run = (fn, req) => new Promise((resolve) => { const res = { statusCode: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, end(s) { resolve({ status: this.statusCode, body: s }); } }; fn(req, res); });
const DAY = 864e5;
const last = () => mails[mails.length - 1];
const btn = (mail, label) => { const m = mail.text.match(new RegExp(label + ': (\\S+)')); return m && new URL(m[1]); };

(async () => {
  await run(lead, { method: 'POST', headers: { host: 'www.coastaledgenj.com', origin: 'https://www.coastaledgenj.com', 'x-forwarded-for': '7.7.7.7' },
    body: { js: 1, elapsed: 30000, kind: 'tour', name: 'Ana Ortiz', email: 'ana@gmail.com', phone: '732-830-1234', unit: '502' } });
  const vetting = mails.find((m) => m.subject.startsWith('Thanks for your interest'));
  check(mails.length === 2 && vetting && vetting.to[0] === 'ana@gmail.com' && vetting.html.includes('I would like a tour') && vetting.html.includes('/api/vet/?id='), 'a clean lead goes to info@ and gets the vetting email with buttons');
  const id = Object.keys(zset)[0];
  const tour = btn(vetting, 'I would like a tour');
  let r = await run(vet, { method: 'GET', url: tour.pathname + tour.search, headers: {} });
  check(r.status === 200 && r.body.includes('method="post"') && mails.length === 2, 'opening a button link only shows a confirm page (safe from mail scanners)');
  const bad = await run(vet, { method: 'GET', url: tour.pathname + tour.search.replace(/t=\w+/, 't=000000000000000000000000'), headers: {} });
  check(bad.status === 400, 'a changed or fake link is refused');
  const q = Object.fromEntries(tour.searchParams);
  r = await run(vet, { method: 'POST', headers: {}, body: { ...q, best_time: 'Weekday evenings' } });
  const intro = last();
  check(r.body.includes('Mike Loundy will be in touch') && intro.subject === 'Coastal Edge: meet Mike Loundy' && intro.to[0] === 'ana@gmail.com'
    && intro.cc.includes('agent@example.org') && !intro.cc.includes('owner@example.org') && intro.text.includes('732-330-6651') && intro.text.includes('Weekday evenings'),
    'confirming a tour sends the intro to the buyer with only Mike copied', intro.subject);
  let n = mails.length;
  await run(vet, { method: 'POST', headers: {}, body: { ...q } });
  check(mails.length === n, 'pressing it twice does not send a second intro');

  const t0 = JSON.parse(store['lead:' + id]).handed;
  let d = await flow.daily(t0 + 1 * DAY); check(d.check === 0, 'no check-in on day 1');
  d = await flow.daily(t0 + 2 * DAY + 1000);
  check(d.check === 1 && last().subject === 'Did Mike reach you?' && last().to[0] === 'ana@gmail.com', 'day 2: buyer asked if Mike reached them');
  d = await flow.daily(t0 + 4 * DAY + 2000);
  check(d.alert === 1 && last().to[0] === 'owner@example.org' && last().cc.includes('agent@example.org') && last().subject.startsWith('No answer yet'), 'no answer 2 days later alerts the owner and Mike');
  d = await flow.daily(t0 + 5 * DAY); check(d.alert === 0, 'the alert is sent only once');
  const no = btn(mails.find((m) => m.subject === 'Did Mike reach you?'), 'Not yet');
  await run(vet, { method: 'POST', headers: {}, body: Object.fromEntries(no.searchParams) });
  check(last().subject === 'Not reached yet: Ana Ortiz' && last().to[0] === 'owner@example.org', '"Not yet" alerts the owner and Mike');
  const mon = (() => { let t = t0 + 12 * DAY; while (new Date(t).getUTCDay() !== 1) t += DAY; return t; })();
  d = await flow.daily(mon);
  const fb = mails.find((m) => m.subject.startsWith('How was your experience'));
  check(d.feedback === 1 && fb && fb.to[0] === 'ana@gmail.com', 'about 12 days after the intro the buyer is asked how it went');
  check(d.summary === true && last().subject.startsWith('Coastal Edge leads: 1') && last().text.includes('Ana Ortiz') && last().text.includes('NOT reached'), 'Monday summary goes to the owner', last().subject);
  const great = btn(fb, 'Great');
  await run(vet, { method: 'POST', headers: {}, body: { ...Object.fromEntries(great.searchParams), comment: 'Mike was very helpful' } });
  check(last().subject === 'Buyer feedback (great): Ana Ortiz' && last().text.includes('very helpful'), 'feedback and comments are emailed to the owner');
  r = await run(follow, { headers: {} }); check(r.status === 401, 'the daily job refuses calls without the cron secret');
  r = await run(follow, { headers: { authorization: 'Bearer cron' } }); check(r.status === 200, 'the daily job runs with the cron secret');
  const row = rows[id] || {};
  check(row.Name === 'Ana Ortiz' && row.Quality >= 5 && row.Result.endsWith(', emailed') && row.Answer === 'Tour (Weekday evenings)' && row['Intro to Mike'] && row['Contact confirmed'] === 'No, alert sent' && row.Rating === 'Great' && row.Comment.includes('helpful'),
    'the Google Sheet row follows the lead: score, answer, intro, contact, rating', JSON.stringify({ s: row.Quality, r: row.Result, a: row.Answer, c: row['Contact confirmed'] }));
  await run(lead, { method: 'POST', headers: { host: 'www.coastaledgenj.com', origin: 'https://www.coastaledgenj.com', 'x-forwarded-for': '7.7.7.8' },
    body: { js: 1, elapsed: 30000, name: 'Spam Co', email: 'sp@gmail.com', message: 'SEO and backlinks https://a.example www.b.example' } });
  const held = Object.values(rows).find((r) => r.Name === 'Spam Co');
  check(held && held.Result === 'Bad, held' && held.Quality <= 3, 'held spam is still logged in the sheet with its score', held && held.Quality);
  const sheet = require(path.join(root, 'lib/sheet'));
  const { scoreLead } = require(path.join(root, 'lib/lead'));
  picks = [{ pick: 'Spam', name: 'Joe', email: 'Pitch@Vendor.com', message: 'hi' }, { pick: 'Real', name: 'Pat', email: 'pat@gmail.com', message: 'SEO' }];
  sheet.resetExamples();
  let s = await scoreLead({ name: 'Joe', email: 'pitch@vendor.com', message: 'Interested in a unit' }, []);
  check(s.score === 1 && s.bucket === 'Bad' && s.level === 'hold' && s.why.join().includes('marked this sender as spam'), 'a sender marked Spam in the sheet is held next time', s.score);
  s = await scoreLead({ name: 'Pat', email: 'pat@gmail.com', message: 'SEO' }, ['pitch']);
  check(s.score >= 5 && s.level === 'ok', 'a sender marked Real in the sheet goes through', s.score);
  s = await scoreLead({ name: 'New', email: 'new@gmail.com', message: 'tour please' }, []);
  check(s.score === 5 && s.bucket === 'Medium', 'other senders are scored as usual', s.score);
  process.env.LEAD_FLOW = '';
  check((await flow.start({ name: 'X' }, 'x@gmail.com', 0)) === false, 'with LEAD_FLOW off nothing starts');
})();
