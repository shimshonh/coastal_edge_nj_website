// POST /api/guest  Short term rental guest registration from /owners/guest-registration/ (see lib/guest.js).
const { register } = require('../lib/guest');
const { limited } = require('../lib/lead');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('Method not allowed'); }
  res.setHeader('Content-Type', 'application/json');
  try {
    if (limited(req, 10, 10 * 60 * 1000, 'guest')) { res.statusCode = 429; return res.end(JSON.stringify({ ok: false, error: 'Too many tries. Please wait a few minutes.' })); }
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    // Bots fill the hidden field or post without the page script. They get "OK" and nothing is sent.
    if (body.website || !body.js) return res.end(JSON.stringify({ ok: true, ref: 'G0' }));
    const out = await register(body);
    res.statusCode = out.ok ? 200 : out.status || 500;
    res.end(JSON.stringify(out.ok ? { ok: true, ref: out.ref, approved: out.approved, reasons: out.reasons, flags: out.flags, pay: out.pay } : { ok: false, error: out.error, field: out.field }));
  } catch (err) {
    console.error(err);
    res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: 'Server error. Please try again.' }));
  }
};
