// GET/POST /api/vet  The buttons in the lead emails. GET shows a confirm page (mail scanners open links on
// their own, so nothing happens until the visitor presses the button). POST does the step.
const flow = require('../lib/flow');
const { readJson } = require('../lib/lead');

const LABEL = { tour: 'I would like a tour', call: 'Call me with questions', email: 'Email me with questions', browsing: 'Just browsing for now',
  yes: 'Yes, we connected', no: 'Not yet', great: 'Great', ok: 'Okay', bad: 'Not good' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Coastal Edge</title>
<style>body{margin:0;background:#f6f2ee;font-family:Arial,sans-serif;color:#22323b}main{max-width:460px;margin:48px auto;padding:28px 22px;background:#fff;border-radius:8px}
h1{font-size:22px;margin:0 0 14px}label{display:block;font-size:14px;margin:14px 0 6px}input,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:4px;font-size:15px}
button{margin-top:18px;width:100%;padding:13px;background:#a0654f;color:#fff;border:0;border-radius:4px;font-size:16px}a{color:#a0654f}</style></head>
<body><main><img src="/img/brand/logo-color.png" alt="Coastal Edge" width="220" style="display:block;margin-bottom:18px">${body}</main></body></html>`;

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex');
  try {
    const q = req.method === 'POST' ? await readJsonOrForm(req) : Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const { id, a, t } = q;
    if (!id || !LABEL[a] || !flow.verify(String(id), String(a), String(t))) { res.statusCode = 400; return res.end(page('<h1>This link does not work</h1><p>Please call <a href="tel:+17323306651">732-330-6651</a>.</p>')); }
    if (req.method === 'POST') {
      const msg = await flow.act(String(id), String(a), { best_time: q.best_time, comment: q.comment });
      return res.end(page(`<h1>Thank you</h1><p>${esc(msg)}</p><p><a href="/">Back to Coastal Edge</a></p>`));
    }
    const extra = flow.WANT[a] ? '<label for="bt">Best day and time to reach you (optional)</label><input id="bt" name="best_time" maxlength="80">'
      : ['great', 'ok', 'bad'].includes(a) ? '<label for="c">Anything you would like to tell us? (optional)</label><textarea id="c" name="comment" rows="4" maxlength="1500"></textarea>' : '';
    res.end(page(`<h1>${esc(LABEL[a])}</h1><form method="post"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="a" value="${esc(a)}"><input type="hidden" name="t" value="${esc(t)}">${extra}<button type="submit">Confirm</button></form>`));
  } catch (e) {
    console.error(e);
    res.statusCode = 500; res.end(page('<h1>Something went wrong</h1><p>Please call <a href="tel:+17323306651">732-330-6651</a>.</p>'));
  }
};

async function readJsonOrForm(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let data = typeof req.body === 'string' ? req.body : '';
  if (!data) for await (const c of req) { data += c; if (data.length > 20000) break; }
  try { return JSON.parse(data); } catch (e) { return Object.fromEntries(new URLSearchParams(data)); }
}
