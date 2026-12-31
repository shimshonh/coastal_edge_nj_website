// GET /api/guest-id/?ref=...&t=...  The ID check link the owner sends the person who booked (see lib/guest.js).
// Sends them on to Stripe's ID check, or to a page that says where things stand. back=1 is Stripe sending them back.
const { idStart } = require('../lib/guest');

const PAGES = { done: '/owners/id-check/?s=done', retry: '/owners/id-check/?s=retry', closed: '/owners/id-check/?s=closed', bad: '/owners/id-check/?s=bad' };

module.exports = async function handler(req, res) {
  const q = new URL(req.url, 'https://x').searchParams;
  let to = PAGES.bad;
  try {
    const out = await idStart(q.get('ref') || '', q.get('t') || '', q.get('back') === '1');
    to = out.page === 'retry' && out.redirect ? out.redirect : out.redirect || PAGES[out.page] || PAGES.bad;
    if (out.page === 'retry' && !out.redirect) to = PAGES.retry;
  } catch (e) { console.error(e); to = PAGES.retry; }
  res.statusCode = 302; res.setHeader('Location', to); res.setHeader('Cache-Control', 'no-store'); res.end();
};
