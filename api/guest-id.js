// GET /api/guest-id/  Two jobs (see lib/guest.js):
//   ?cs=...         Stripe sends the owner here after paying. Starts the ID check and shows the owner the guest link.
//   ?back=REF&t=... Stripe sends the guest here after the ID check. Reads the result right away.
//   ?v=...&t=...    The guest's ID check link (www.coastaledgenj.com/id/?v=...). Sends them on to Stripe, or to a page that says where things stand.
const { afterPay, guestStart, guestBack } = require('../lib/guest');

module.exports = async function handler(req, res) {
  const q = new URL(req.url, 'https://x').searchParams;
  let to = '/owners/id-check/?s=bad';
  try {
    if (q.get('cs')) {
      const out = await afterPay(q.get('cs'));
      to = out ? `/owners/guest-registration/next/?ref=${encodeURIComponent(out.ref)}&v=${encodeURIComponent(out.vs)}&t=${out.t}` : '/owners/guest-registration/?paid=no';
    } else if (q.get('back')) {
      const out = await guestBack(q.get('back'), q.get('t') || '');
      to = `/owners/id-check/?s=${out.page}`;
    } else {
      const out = await guestStart(q.get('v') || '', q.get('t') || '');
      to = out.redirect || `/owners/id-check/?s=${out.page}`;
    }
  } catch (e) { console.error(e); to = q.get('cs') ? '/owners/guest-registration/next/?s=wait' : '/owners/id-check/?s=retry'; }
  res.statusCode = 302; res.setHeader('Location', to); res.setHeader('Cache-Control', 'no-store'); res.end();
};
