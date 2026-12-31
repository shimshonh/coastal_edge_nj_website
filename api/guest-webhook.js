// POST /api/guest-webhook  Stripe events for the guest ID check (see lib/guest.js). Set STRIPE_WEBHOOK_SECRET.
// In Stripe: Developers > Webhooks > add https://www.coastaledgenj.com/api/guest-webhook/ for checkout.session.completed,
// identity.verification_session.verified and identity.verification_session.requires_input.
const { webhook } = require('../lib/guest');

function rawBody(req) {
  return new Promise((ok, fail) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => ok(Buffer.concat(parts).toString('utf8'))); req.on('error', fail); });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  try {
    // Do not touch req.body here: the signature is checked on the raw text.
    const out = await webhook(await rawBody(req), req.headers['stripe-signature']);
    res.statusCode = out.status; res.end();
  } catch (e) { console.error(e); res.statusCode = 500; res.end(); }
};
