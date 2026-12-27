// Lead vetting and follow-up. Off unless LEAD_FLOW=on.
//
// 1. A Medium or High lead (quality 5 or more) gets an email from info@ with buttons: tour, call me, email me, just browsing.
// 2. Tour or questions: the buyer gets an intro email to the agent, with the agent copied (the owner is not copied).
// 3. Two days later the buyer is asked "Did the agent reach you?". "Not yet", or no answer in two more days,
//    alerts the owner and the agent.
// 4. About twelve days after the intro the buyer is asked how it went. The answer goes to the owner.
// 5. Every Monday the owner gets a summary of the last 30 days.
//
// Environment (set in Vercel):
//   LEAD_FLOW=on                         turns it on (needs coastaledgenj.com verified in Resend)
//   KV_REST_API_URL, KV_REST_API_TOKEN   lead store (Vercel Storage, Upstash Redis). UPSTASH_REDIS_REST_* also work.
//   AGENT_NAME, AGENT_EMAIL, AGENT_PHONE the sales agent
//   OWNER_EMAIL                          gets alerts, feedback and the Monday summary; commas for more than one (never copied on buyer emails)
//   LEAD_SECRET                          any long random text; signs the buttons
//   CRON_SECRET                          any long random text; Vercel sends it with the daily run
const crypto = require('crypto');
const sheet = require('./sheet');

const SITE = process.env.SITE_URL || 'https://www.coastaledgenj.com';
const FROM = process.env.AUTO_REPLY_FROM || 'Coastal Edge <info@coastaledgenj.com>';
const FROM_ADDR = FROM.replace(/.*<|>.*/g, '');
const DAY = 24 * 60 * 60 * 1000;
const on = () => /^(on|1|true|yes)$/i.test(process.env.LEAD_FLOW || '');
const agent = () => ({ name: process.env.AGENT_NAME || 'our sales agent', email: process.env.AGENT_EMAIL || '', phone: process.env.AGENT_PHONE || '' });
const owner = () => String(process.env.OWNER_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean);
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- store (Upstash Redis REST) ---------- */
function kv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Lead store is not set up (KV_REST_API_URL / KV_REST_API_TOKEN).');
  return async (...cmd) => {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('Lead store error: ' + (j.error || r.status));
    return j.result;
  };
}
async function save(lead) {
  const db = kv();
  await db('SET', 'lead:' + lead.id, JSON.stringify(lead));
  await db('ZADD', 'leads', String(lead.created), lead.id);
}
async function load(id) {
  const raw = await kv()('GET', 'lead:' + id);
  return raw ? JSON.parse(raw) : null;
}
async function recent(days) {
  const ids = await kv()('ZRANGEBYSCORE', 'leads', String(Date.now() - days * DAY), '+inf');
  const out = [];
  for (const id of ids || []) { const l = await load(id); if (l) out.push(l); }
  return out;
}

/* ---------- signed buttons ---------- */
const secret = () => process.env.LEAD_SECRET || process.env.RESEND_API_KEY || '';
const sign = (id, a) => crypto.createHmac('sha256', secret()).update(id + ':' + a).digest('hex').slice(0, 24);
const verify = (id, a, t) => !!secret() && typeof t === 'string' && t.length === 24 && crypto.timingSafeEqual(Buffer.from(sign(id, a)), Buffer.from(t));
const link = (id, a) => `${SITE}/api/vet/?id=${encodeURIComponent(id)}&a=${a}&t=${sign(id, a)}`;

/* ---------- email ---------- */
async function send({ to, cc, subject, text, buttons }) {
  to = [].concat(to).filter(Boolean); cc = [].concat(cc || []).filter((c) => c && !to.includes(c));
  if (!to.length) return false;
  const btn = (b) => `<a href="${esc(b.href)}" style="display:inline-block;margin:4px 6px 4px 0;padding:11px 18px;background:#a0654f;color:#fff;text-decoration:none;border-radius:4px;font-family:Arial,sans-serif;font-size:15px">${esc(b.label)}</a>`;
  const parts = text.split('\n\n');
  const html = parts.map((p) => p === '[buttons]' ? `<p>${(buttons || []).map(btn).join(' ')}</p>`
    : `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const plain = parts.map((p) => p === '[buttons]' ? (buttons || []).map((b) => `${b.label}: ${b.href}`).join('\n') : p).join('\n\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to, ...(cc.length ? { cc } : {}), reply_to: FROM_ADDR, subject, text: plain, html }),
  });
  if (!res.ok) { console.error('Flow email not sent', res.status, await res.text().catch(() => '')); return false; }
  return true;
}
const SIGN = '\n\nCoastal Edge\n401 Boulevard, Seaside Heights, NJ\nwww.coastaledgenj.com';
const WANT = { tour: 'a tour', call: 'a call with questions', email: 'an email with questions' };
const ANSWER = { tour: 'Tour', call: 'Call me', email: 'Email me' };

/* ---------- steps ---------- */
// Called by lib/lead.js for a Medium or High lead and a working email. Returns true if it took over.
async function start(lead, email, score, id) {
  if (!on()) return false;
  try {
    const l = { id: id || crypto.randomBytes(9).toString('base64url'), created: Date.now(), name: lead.name, email, phone: lead.phone,
      kind: lead.kind, unit: lead.unit, plan: lead.plan, interest: lead.interest, message: lead.message, score, status: 'asked' };
    await save(l);
    await send({ to: email, subject: 'Thanks for your interest in Coastal Edge', buttons: [
      { label: 'I would like a tour', href: link(l.id, 'tour') }, { label: 'Call me with questions', href: link(l.id, 'call') },
      { label: 'Email me with questions', href: link(l.id, 'email') }, { label: 'Just browsing for now', href: link(l.id, 'browsing') }],
      text: `Hi ${first(l.name)},\n\nThank you for your interest in Coastal Edge. So we can point you to the right person, tap the option that fits best:\n\n[buttons]\n\nOr just reply to this email.` + SIGN });
    await sheet.log(l.id, { Answer: 'Waiting for answer' });
    return true;
  } catch (e) { console.error('Lead flow could not start:', e.message); return false; }
}

async function intro(l) {
  const a = agent();
  const reach = [a.phone, a.email].filter(Boolean).join(' or ');
  const details = [['Name', l.name], ['Email', l.email], ['Phone', l.phone], ['Wants', WANT[l.status]], ['Best time', l.best_time],
    ['Residence', l.unit], ['Floor plan', l.plan], ['Message', l.message]].filter((r) => r[1]).map((r) => `${r[0]}: ${r[1]}`).join('\n');
  return send({ to: l.email, cc: [a.email], subject: `Coastal Edge: meet ${a.name}`,
    text: `Hi ${first(l.name)},\n\nThank you. I would like to introduce you to ${a.name}, the sales agent for Coastal Edge, copied here. ${first(a.name)} will be in touch soon${reach ? `, and you can also reach ${first(a.name)} directly at ${reach}` : ''}.\n\n${first(a.name)}, ${first(l.name)} would like ${WANT[l.status]}. Details:\n${details}` + SIGN });
}

// A button was confirmed. Returns the message to show the visitor.
async function act(id, a, extra = {}) {
  const l = await load(id);
  if (!l) return 'Sorry, we could not find that request. Please call 732-330-6651.';
  const clip = (v, n) => String(v || '').trim().slice(0, n);
  if (WANT[a]) {
    l.status = a; l.best_time = clip(extra.best_time, 80) || l.best_time;
    if (!l.handed) { if (await intro(l)) l.handed = Date.now(); }
    await save(l);
    await sheet.log(l.id, { Answer: ANSWER[a] + (l.best_time ? ` (${l.best_time})` : ''), 'Intro to Mike': l.handed ? sheet.when(l.handed) : 'Failed to send' });
    return `Thank you! ${agent().name} will be in touch soon. We sent you an email with the contact details.`;
  }
  if (a === 'browsing') { if (!l.handed) { l.status = 'browsing'; await sheet.log(l.id, { Answer: 'Just browsing' }); } await save(l); return 'Thank you. If you have any questions later, just reply to our email.'; }
  if (a === 'yes' || a === 'no') {
    const was = l.reached; l.reached = a; await save(l);
    await sheet.log(l.id, { 'Contact confirmed': a === 'yes' ? 'Yes' : 'No, alert sent' });
    if (a === 'no' && was !== 'no') await send({ to: owner(), cc: agent().email, subject: `Not reached yet: ${l.name}`,
      text: `${l.name} says ${agent().name} has not reached them yet.\n\nEmail: ${l.email}\nPhone: ${l.phone || ''}\nWanted: ${WANT[l.status] || l.status}\nBest time: ${l.best_time || ''}\nIntro sent: ${l.handed ? new Date(l.handed).toDateString() : ''}` });
    return a === 'yes' ? 'Great, thank you for letting us know.' : 'Thank you. We let the team know and someone will reach out shortly.';
  }
  if (['great', 'ok', 'bad'].includes(a)) {
    l.rating = a; l.comment = clip(extra.comment, 1500) || l.comment; await save(l);
    await sheet.log(l.id, { Rating: { great: 'Great', ok: 'Okay', bad: 'Not good' }[a], Comment: l.comment || '' });
    await send({ to: owner(), subject: `Buyer feedback (${a}): ${l.name}`, text: `${l.name} rated their experience: ${a}.\n\n${l.comment ? 'Comment: ' + l.comment + '\n\n' : ''}Email: ${l.email}\nPhone: ${l.phone || ''}` });
    return 'Thank you for the feedback.';
  }
  return 'Thank you.';
}

// Daily run (api/followup.js).
async function daily(now = Date.now()) {
  if (!on()) return { skipped: 'LEAD_FLOW is off' };
  const done = { check: 0, alert: 0, feedback: 0, summary: false };
  const a = agent();
  const leads = await recent(45);
  for (const l of leads) {
    if (!l.handed) continue;
    if (!l.check1 && now - l.handed >= 2 * DAY) {
      if (await send({ to: l.email, subject: `Did ${first(a.name)} reach you?`, buttons: [
        { label: 'Yes, we connected', href: link(l.id, 'yes') }, { label: 'Not yet', href: link(l.id, 'no') }],
        text: `Hi ${first(l.name)},\n\nJust checking that ${a.name} from Coastal Edge got in touch with you.\n\n[buttons]` + SIGN })) { l.check1 = now; done.check++; await save(l); await sheet.log(l.id, { 'Contact confirmed': 'Asked buyer' }); }
    } else if (l.check1 && !l.reached && !l.alerted && now - l.check1 >= 2 * DAY) {
      if (await send({ to: owner(), cc: a.email, subject: `No answer yet: ${l.name}`,
        text: `${l.name} did not answer whether ${a.name} reached them (intro sent ${new Date(l.handed).toDateString()}). Worth a call.\n\nEmail: ${l.email}\nPhone: ${l.phone || ''}\nWanted: ${WANT[l.status] || l.status}\nBest time: ${l.best_time || ''}` })) { l.alerted = now; done.alert++; await save(l); await sheet.log(l.id, { 'Contact confirmed': 'No answer, alert sent' }); }
    }
    if (!l.check2 && now - l.handed >= 12 * DAY) {
      if (await send({ to: l.email, subject: 'How was your experience with Coastal Edge?', buttons: [
        { label: 'Great', href: link(l.id, 'great') }, { label: 'Okay', href: link(l.id, 'ok') }, { label: 'Not good', href: link(l.id, 'bad') }],
        text: `Hi ${first(l.name)},\n\nThank you again for your interest in Coastal Edge. How was your experience with ${a.name} and our team?\n\n[buttons]\n\nAny comments are welcome. Just reply to this email.` + SIGN })) { l.check2 = now; done.feedback++; await save(l); }
    }
  }
  if (new Date(now).getUTCDay() === 1 && owner().length) {
    const month = leads.filter((l) => now - l.created <= 30 * DAY);
    const state = (l) => l.rating ? `rated ${l.rating}` : l.reached === 'yes' ? 'agent reached them' : l.reached === 'no' ? 'NOT reached' : l.handed ? 'intro sent' : l.status === 'browsing' ? 'just browsing' : 'no answer to first email';
    const rows = month.map((l) => `${new Date(l.created).toDateString()}  ${l.name}  (${l.email}${l.phone ? ', ' + l.phone : ''})  ${WANT[l.status] || ''}  ${state(l)}`);
    done.summary = await send({ to: owner(), subject: `Coastal Edge leads: ${month.length} in the last 30 days`,
      text: `Leads in the last 30 days: ${month.length}\nHanded to ${a.name}: ${month.filter((l) => l.handed).length}\nConfirmed reached: ${month.filter((l) => l.reached === 'yes').length}\n\n` + (rows.join('\n') || 'No leads yet.') });
  }
  return done;
}

module.exports = { on, start, act, daily, verify, link, sign, load, save, WANT };
