// Exercises api/chat.js and api/lead.js with stand-ins for the Anthropic client and the email service.
// Run: node tools/test-api.js   (nothing is sent anywhere)
const path = require('path');
const root = path.join(__dirname, '..');
const calls = [];
let script = [];
class Fake {
  constructor() { this.beta = { messages: { create: async (p) => { calls.push(p); return script.shift(); } } }; }
}
require.cache[require.resolve(path.join(root, 'node_modules/@anthropic-ai/sdk'))] = { id: 'x', filename: 'x', loaded: true, exports: Fake };
const mails = [];
global.fetch = async (url, o) => { mails.push({ url, body: JSON.parse(o.body) }); return { ok: true, text: async () => '' }; };
process.env.RESEND_API_KEY = 'test';
// Stand-in for the mail server lookup: these domains take mail, nomail.test has no mail server, anything else does not exist.
const dns = require('dns').promises;
dns.resolveMx = async (d) => { if (d === 'gmail.com' || d === 'aol.com') return [{ exchange: 'mx.' + d, priority: 5 }]; if (d === 'nomail.test') return [{ exchange: '', priority: 0 }]; throw Object.assign(new Error('nx'), { code: 'ENOTFOUND' }); };

const chat = require(path.join(root, 'api/chat.js'));
const lead = require(path.join(root, 'api/lead.js'));
const call = (fn, body, ip) => new Promise((resolve) => {
  const res = { statusCode: 200, setHeader() {}, end(s) { resolve({ status: this.statusCode, body: s && JSON.parse(s) }); } };
  fn({ method: 'POST', headers: { 'x-forwarded-for': ip || '1.2.3.4', host: 'coastaledgenj.com', origin: 'https://coastaledgenj.com', ...(body && body._headers) }, body }, res);
});
const human = { js: 1, elapsed: 42000 };
const check = (ok, label, extra) => console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : ''));

(async () => {
  script = [{ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'There are 21 homes available. See /availability/.' }] }];
  let r = await call(chat, { ...human, messages: [{ role: 'user', content: 'What is available?' }] });
  check(r.status === 200 && r.body.reply.includes('21 homes'), 'plain answer comes back');
  const p = calls[0];
  check(p.model === 'claude-opus-5-5' && p.output_config.effort === 'low' && p.fallbacks === 'default', 'request settings', p.model + ' ' + p.betas);
  const sys = p.system[0].text;
  // The only prices allowed in the assistant are the listed ones (units with a listed_price in facts.json).
  const listed = require(path.join(root, 'lib/facts.json')).units.map((u) => u.listed_price).filter(Boolean);
  const stripped = listed.reduce((t, pr) => t.split(pr).join(''), sys);
  check(listed.length >= 1 && !/\$\d{3},\d{3}|\$1,\d{3},\d{3}/.test(stripped), 'only listed prices are in the assistant facts', listed.join(' ') + ' | prompt is ' + sys.length + ' characters');

  script = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'save_lead', input: { name: 'Dana Lee', email: 'dana@gmail.com', request: 'pricing', unit: '503', notes: 'Wants price for 503' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Thanks Dana, the sales team will send pricing for 503.' }] },
  ];
  r = await call(chat, { ...human, page: '/availability/', messages: [
    { role: 'user', content: 'Price of 503?' }, { role: 'assistant', content: 'Pricing is on request. Name and email?' }, { role: 'user', content: 'Dana Lee dana@gmail.com' }] });
  check(r.body.lead_saved === true && mails.length === 1, 'chat lead is emailed', mails[0] && (mails[0].body.to + ' | ' + mails[0].body.subject + ' | reply to ' + mails[0].body.reply_to));
  const last = calls[2].messages[calls[2].messages.length - 1];
  check(last.role === 'user' && last.content[0].type === 'tool_result' && last.content[0].tool_use_id === 't1', 'tool result goes back to the model');

  script = [{ stop_reason: 'refusal', content: [] }];
  r = await call(chat, { ...human, messages: [{ role: 'user', content: 'x' }] });
  check(r.body.reply.includes('/contact/') && r.body.reply.includes('732-330-6651'), 'a declined request points to the form and the sales phone number');
  check(sys.includes('732-330-6651') && !sys.includes('392-6688'), 'the assistant knows the sales phone number, and only that one');
  r = await call(chat, { ...human, messages: [] });
  check(r.status === 400, 'empty chat request is rejected');
  let before = calls.length;
  r = await call(chat, { messages: [{ role: 'user', content: 'hi' }] });
  const r2 = await call(chat, { ...human, messages: [{ role: 'user', content: 'hi' }], _headers: { origin: 'https://evil.example' } });
  check(r.status === 403 && r2.status === 403 && calls.length === before, 'chat requests from scripts or other sites are turned away before any cost');

  const last_ = () => mails[mails.length - 1].body;
  r = await call(lead, { ...human, kind: 'tour', name: 'Sam Rivera', email: 'Sam@Gmail.com', phone: '(732) 830-1234', date: '2026-11-20', unit: '207' }, '5.5.5.5');
  check(r.status === 200 && r.body.ok && last_().subject.startsWith('Lead quality 8/10: Tour request from Sam') && r.body.q === 'high' && last_().reply_to === 'sam@gmail.com' && last_().text.includes('Lead quality: 8 of 10, High'), 'a tour request with a date and phone is High and counts for Google Ads', last_().subject);
  check(!mails.some((m) => m.body.subject.startsWith('Thanks for your interest')), 'no thank-you email while AUTO_REPLY is off');
  const t9 = Date.now();
  r = await call(lead, { ...human, kind: 'tour', name: 'Vi Source', email: 'vi@gmail.com', phone: '(732) 830-1299', date: '2026-11-20', unit: '405',
    visit: { first: t9 - 864e5 * 3, visits: 2, src: { ref: 'https://www.google.com/', at: t9 - 864e5 * 3 }, last: { gclid: 'abc', utm_term: 'seaside condos', at: t9 - 400000 },
      start: t9 - 400000, now: t9, pages: [['/', t9 - 400000], ['/residences/405/', t9 - 300000], ['/contact/', t9 - 60000]] } }, '5.5.5.14');
  check(last_().text.includes('Source: Google Ads (searched "seaside condos")') && last_().text.includes('Time on site: 6 min 40 sec this visit, visit 2') && last_().text.includes('Pages viewed: Home (1 min 40 sec) > Residence 405 (4 min) > Contact'),
    'lead emails show the source, time on site and pages viewed', last_().text.split('\n').filter((l) => /Source|Time on|Pages/.test(l)).join(' | '));
  process.env.AUTO_REPLY = 'on';
  r = await call(lead, { ...human, kind: 'tour', name: 'Ana Ortiz', email: 'ana@gmail.com' }, '5.5.5.11');
  check(last_().subject.startsWith('Thanks for your interest') && last_().to[0] === 'ana@gmail.com' && last_().from.includes('info@coastaledgenj.com') && last_().text.startsWith('Hi Ana,'), 'with AUTO_REPLY on, a clean lead gets a thank-you from info@', last_().from);
  let nr = mails.length;
  r = await call(lead, { ...human, name: 'Rae Moss', email: 'rae@gmail.com', message: 'Hi, I am looking to rent a 2 bedroom, I have a Section 8 voucher' }, '5.5.5.13');
  check(r.body.ok && r.body.q === undefined && mails.length === nr + 1 && last_().subject === 'Thanks for reaching out to Coastal Edge' && last_().to[0] === 'rae@gmail.com' && last_().text.includes("don't have any homes for rent"), 'a rental ask is held and gets only the polite "not for rent" reply', last_().subject);
  nr = mails.length;
  r = await call(lead, { ...human, name: 'Ben Cole', email: 'ben@gmail.com', phone: '732-830-1234', unit: '502', message: 'Thinking of buying 502. Can I rent it out in the summer?' }, '5.5.5.13');
  check(mails.length === nr + 2 && mails[nr].body.subject.includes('Ben Cole') && last_().subject === 'Thanks for your interest in Coastal Edge', 'a buyer asking about renting it out is not treated as a rental ask', mails[nr].body.subject);
  r = await call(lead, { js: 1, elapsed: 400, name: 'Quick Quinn', email: 'quinn@aol.com' }, '5.5.5.11');
  check(!last_().subject.startsWith('Thanks') && last_().subject.startsWith('Lead quality 4/10:') && r.body.q === undefined, 'a Low lead gets no thank-you and is not a Google Ads conversion');
  process.env.AUTO_REPLY = '';
  // Claude scores 1 to 10 when ANTHROPIC_API_KEY is set. The rules can only lower its score.
  process.env.ANTHROPIC_API_KEY = 'test';
  script = [{ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 's1', name: 'score', input: { score: 2, reason: 'offers financing to the developer' } }] }];
  let nm = mails.length;
  r = await call(lead, { ...human, name: 'Lou Grant', email: 'lou@gmail.com', message: 'We fund condo projects fast, want to talk terms?' }, '5.5.5.12');
  check(r.body.ok && mails.length === nm && calls[calls.length - 1].model === 'claude-opus-5-5', 'a pitch the rules miss is held when Claude scores it 2');
  script = [{ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 's2', name: 'score', input: { score: 6, reason: 'buyer asking about a unit' } }] }];
  r = await call(lead, { ...human, name: 'Kim Park', email: 'kim@gmail.com', message: 'Is the top floor unit still for sale?' }, '5.5.5.12');
  check(last_().subject.startsWith('Lead quality 6/10: Website inquiry from Kim') && r.body.q === 'medium' && last_().text.includes('AI read: buyer asking'), 'Claude\'s score is used and shown with its bucket', last_().subject);
  script = [];
  r = await call(lead, { ...human, name: 'Lee Fox', email: 'lee@gmail.com', message: 'Hello' }, '5.5.5.12');
  check(r.body.ok && last_().subject.startsWith('Lead quality 4/10: Website inquiry from Lee'), 'if Claude does not answer, a score is guessed from the form');
  delete process.env.ANTHROPIC_API_KEY;
  let n = mails.length;
  r = await call(lead, { ...human, name: 'Bot', email: 'b@gmail.com', website: 'http://x.co' }, '5.5.5.6');
  check(r.body.ok && mails.length === n, 'hidden field stops bots without sending');
  r = await call(lead, { name: 'Direct Poster', email: 'd@gmail.com' }, '5.5.5.6');
  check(r.body.ok && mails.length === n, 'a post that did not come from the site script is dropped without sending');
  r = await call(lead, { ...human, name: '', email: 'nope' }, '5.5.5.7');
  check(r.status === 400 && mails.length === n, 'missing name or contact is rejected');
  r = await call(lead, { ...human, name: 'Pat Doe', email: 'pat@mailinator.com' }, '5.5.5.7');
  const r3 = await call(lead, { ...human, name: 'Pat Doe', email: 'pat@gmial-typo.co' }, '5.5.5.7');
  const r4 = await call(lead, { ...human, name: 'Pat Doe', email: 'pat@nomail.test' }, '5.5.5.7');
  check(r.status === 400 && r3.status === 400 && r4.status === 400 && mails.length === n, 'throwaway and dead email addresses are sent back to fix', r.body.error + ' | ' + r3.body.error);
  r = await call(lead, { ...human, name: 'Pat Doe', email: 'pat@gmial-typo.co', phone: '732-830-1234' }, '5.5.5.8');
  check(r.body.ok && mails.length === n + 1 && !last_().reply_to && last_().subject.includes('Website inquiry from Pat') && last_().text.includes('does not work'), 'bad email with a real phone still gets through, marked', last_().subject);
  r = await call(lead, { js: 1, elapsed: 400, name: 'Fast Fred', email: 'fred@aol.com' }, '5.5.5.9');
  check(r.body.ok && last_().subject.startsWith('Lead quality 4/10') && last_().text.includes('within 3 seconds'), 'a form sent in under 3 seconds is marked');
  n = mails.length;
  r = await call(lead, { ...human, name: 'Mark Agency', email: 'mark@gmail.com', message: 'We offer SEO and backlinks, see https://rank.example and www.more.example' }, '5.5.5.9');
  check(r.body.ok && mails.length === n && last_().subject.indexOf('Mark') < 0, 'a sales pitch with links is Bad and held, not emailed');
  r = await call(lead, { ...human, name: 'Mia Vendor', email: 'mia@gmail.com', message: 'We do digital marketing for builders, reply to learn more' }, '5.5.5.9');
  check(r.body.ok && mails.length === n && r.body.q === undefined, 'a sales pitch without links is also held', mails.length - n);
  r = await call(lead, { ...human, name: 'Al Ray', email: 'al@gmail.com', phone: '732-830-1234', unit: '405', message: 'Do you have affordable housing units?' }, '5.5.5.9');
  check(r.body.ok && last_().subject.startsWith('Lead quality 4/10:') && last_().text.includes('affordable housing'), 'anything about affordable housing is Low', last_().subject);
  r = await call(lead, { ...human, name: 'Jo Lee', email: 'jo@gmail.com', phone: '111-111-1111', message: 'Is 405 still available? We would like to see it Saturday.', _headers: { origin: 'https://other.example' } }, '5.5.5.10');
  check(r.body.ok && last_().text.includes('not a real number') && last_().text.includes('outside the website'), 'fake phone numbers and posts from other sites are marked');
  n = mails.length;
  for (let i = 0; i < 9; i++) r = await call(lead, { ...human, name: 'Flood Er', email: 'f@gmail.com' }, '9.9.9.9');
  check(r.status === 429 && mails.length === n + 8, 'the ninth form from one visitor in ten minutes is refused');

  // Chat report rows and contact preference
  delete process.env.ANTHROPIC_API_KEY;
  process.env.SHEET_WEBHOOK_URL = 'https://sheet.test';
  n = mails.length;
  script = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't9', name: 'save_lead', input: { name: 'Kim Park', phone: '732-830-5555', request: 'call back', contact_preference: 'text', preferred_time: 'after 6 pm' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Thanks Kim, we will text you after 6 pm.' }] },
  ];
  r = await call(chat, { ...human, page: '/faq/', session: 'abc123def456', n: 3, messages: [{ role: 'user', content: 'Text me, Kim 732-830-5555, after 6' }] }, '6.6.6.1');
  const sheetPosts = mails.slice(n).filter((m) => m.url === 'https://sheet.test').map((m) => m.body).filter((b) => b.fields);
  const leadRow = sheetPosts.find((b) => b.fields['Lead ID'] && b.fields.Name === 'Kim Park');
  const chatRow = sheetPosts.find((b) => b.tab === 'Chats');
  const mail = mails.slice(n).find((m) => m.url !== 'https://sheet.test');
  check(leadRow && leadRow.fields.Prefers === 'text, after 6 pm' && mail && mail.body.text.includes('Prefers: text'), 'chat lead keeps how they want to be reached', leadRow && leadRow.fields.Prefers);
  check(chatRow && chatRow.fields.Session === 'abc123def456' && chatRow.fields.Questions === 3 && chatRow.fields['Left contact'] === 'Yes' && chatRow.fields['Lead ID'] === leadRow.fields['Lead ID']
    && chatRow.append.Transcript.includes('Visitor: Text me') && chatRow.append.Transcript.includes('Assistant: Thanks Kim') && chatRow.keep.includes('Started'), 'each chat is logged to the Chats tab with its transcript');
  check(calls[calls.length - 1].system[0].text.includes('second question') && calls[calls.length - 1].tools[0].input_schema.properties.contact_preference, 'the assistant offers once to have the team follow up and asks call, text or email');
  delete process.env.SHEET_WEBHOOK_URL;
})();
