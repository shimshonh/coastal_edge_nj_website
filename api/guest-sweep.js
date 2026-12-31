// GET /api/guest-sweep  Run once a day by Vercel (see "crons" in vercel.json): decides stays still waiting for an ID check.
const { sweep } = require('../lib/guest');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Not allowed.' })); }
  try { res.end(JSON.stringify(await sweep())); }
  catch (e) { console.error(e); res.statusCode = 500; res.end(JSON.stringify({ error: e.message })); }
};
