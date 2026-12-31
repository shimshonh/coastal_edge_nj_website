// /api/guest-admin  Management dashboard data (page: /owners/guest-dashboard/). Password: GUEST_ADMIN_KEY.
// GET lists every stay on file. POST { ref, action: approve|reject, note } overrides a result.
const { dashboard, override, adminOk } = require('../lib/guest');
const { limited } = require('../lib/lead');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
  if (limited(req, 30, 10 * 60 * 1000, 'gadmin')) { res.statusCode = 429; return res.end(JSON.stringify({ ok: false, error: 'Too many tries. Please wait a few minutes.' })); }
  if (!adminOk(String(req.headers['x-guest-key'] || ''))) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, error: 'Wrong password.' })); }
  try {
    if (req.method === 'GET') return res.end(JSON.stringify({ ok: true, rows: await dashboard(), now: Date.now() }));
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      const out = await override(String(b.ref || ''), String(b.action || ''), b.note);
      res.statusCode = out.ok ? 200 : 400; return res.end(JSON.stringify(out));
    }
    res.statusCode = 405; res.end(JSON.stringify({ ok: false }));
  } catch (e) { console.error(e); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: 'Server error.' })); }
};
