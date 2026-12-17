'use strict';
// Investment Office price job, entry point (run by .github/workflows/invest-prices.yml; design §2).
//   node scripts/invest/sync.js        needs INV_DB_URL (the inv_price_writer login, Supavisor session mode, port 5432)
//                                      INV_DB_CA (Supabase's CA certificate, PEM: TLS is always verified) and the source
//                                      keys INV_SRC_FINNHUB_KEY, INV_SRC_EODHD_KEY, INV_SRC_MARKETSTACK_KEY
// Logs counts only (the repository's Actions logs are public). Exit codes: 1 only for a missing DB secret (the URL or
// the CA) or a missing
// package (that stops the chain, so the owner sees one failure); a database that is down is a warning and exit 0, so
// GitHub doesn't send a failure e-mail every few minutes.
const fs = require('fs');
const path = require('path');
const { run, category } = require('./sync-core.js');

(async () => {
  const cal = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'invest-markets.json'), 'utf8'));
  const url = process.env.INV_DB_URL || '';
  if (!url) { console.log('Missing secret INV_DB_URL: stopping (the chain stops too).'); process.exit(1); }
  // TLS is always verified against Supabase's CA: never connect unverified.
  const ca = process.env.INV_DB_CA || '';
  if (!/-----BEGIN CERTIFICATE-----/.test(ca)) { console.log('Missing secret INV_DB_CA (the database\'s CA certificate, needed to verify TLS): stopping (the chain stops too).'); process.exit(1); }
  let pg;
  try { pg = require('pg'); } catch { console.log('The pg package is missing: run "npm ci --ignore-scripts" in scripts/invest.'); process.exit(1); }
  const client = new pg.Client({
    connectionString: url.replace(/([?&])sslmode=[^&]*(&|$)/, '$1').replace(/[?&]$/, ''),
    ssl: { ca, rejectUnauthorized: true },
    connectionTimeoutMillis: 15000, application_name: 'invest-prices',
  });
  client.on('error', () => {});
  try { await client.connect(); } catch (e) {
    console.log('::warning::Database unreachable (' + category(e) + '): skipped this run.');
    return;
  }
  try {
    await run({ db: client, env: process.env, cal, log: (m) => console.log(m), backfill: true });   // with the daily back-fill top-up
  } catch (e) {
    // a query failed (database restarting, a timeout): no detail, which could name a holding
    console.log('::warning::The run stopped early (' + (e && e.code ? 'database ' + String(e.code).replace(/[^A-Z0-9]/g, '') : category(e)) + '): nothing half-written; the next run tries again.');
  } finally {
    await client.end().catch(() => {});
  }
})();
