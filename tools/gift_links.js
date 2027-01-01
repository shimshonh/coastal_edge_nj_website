#!/usr/bin/env node
// Makes the personal gift links, one per unit. Use the same GIFT_SECRET that is set in Vercel.
//   GIFT_SECRET=... node tools/gift_links.js 2027-01-15            (last day to answer; default units = closed units)
//   GIFT_SECRET=... node tools/gift_links.js 2027-01-15 203 204     (only these units)
const { makeInvite } = require('../lib/gift');
const [lastDay, ...units] = process.argv.slice(2);
if (!process.env.GIFT_SECRET || !/^\d{4}-\d{2}-\d{2}$/.test(lastDay || '')) {
  console.error('Usage: GIFT_SECRET=... node tools/gift_links.js YYYY-MM-DD [units...]'); process.exit(1);
}
const CLOSED = ['203', '204', '205', '206', '208', '306', '307', '402', '403', '407', '505', '507', '508', '509']; // 1/1/2027
const site = (process.env.SITE_URL || 'https://www.coastaledgenj.com').replace(/\/$/, '');
for (const u of units.length ? units : CLOSED) console.log(`${u}\t${site}/owners/gift/?i=${makeInvite(u, lastDay)}`);
