// POST /api/gift  Owner gift pick and shipping address from /owners/gift/ (see lib/gift.js).
const { pick, shipped } = require('../lib/gift');
const { limited } = require('../lib/lead');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('Method not allowed'); }
  res.setHeader('Content-Type', 'application/json');
  try {
    if (limited(req, 8, 10 * 60 * 1000, 'gift')) { res.statusCode = 429; return res.end(JSON.stringify({ ok: false, error: 'Too many tries. Please wait a few minutes.' })); }
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (body.website || !body.js) return res.end(JSON.stringify({ ok: true, ref: 'GIFT0' }));
    const out = body.action === 'shipped' ? await shipped(body) : await pick(body);
    res.statusCode = out.ok ? 200 : out.status || 500;
    res.end(JSON.stringify(out.ok ? { ok: true, ref: out.ref, name: out.name } : { ok: false, error: out.error }));
  } catch (err) {
    console.error(err);
    res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: 'Server error. Please try again.' }));
  }
};
