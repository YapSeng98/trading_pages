'use strict';
// The free, code-only Strategist brief (no AI, no spending): node scripts/invest/strategist.js [run]
// Needs INV_BRIEF_DB_URL (the inv_brief_writer login) and INV_DB_CA (TLS is always verified). Logs counts only.
const fs = require('fs'), path = require('path');
const { run } = require('./strategist-core.js'), { category } = require('./sync-core.js');
(async () => {
  const cal = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'invest-markets.json'), 'utf8'));
  const url = process.env.INV_BRIEF_DB_URL || '', ca = process.env.INV_DB_CA || '';
  if (!url) { console.log('Missing secret INV_BRIEF_DB_URL: stopping.'); process.exit(1); }
  if (!/-----BEGIN CERTIFICATE-----/.test(ca)) { console.log("Missing secret INV_DB_CA (the database's CA certificate, needed to verify TLS): stopping."); process.exit(1); }
  let pg; try { pg = require('pg'); } catch { console.log('The pg package is missing: run "npm ci --ignore-scripts" in scripts/invest.'); process.exit(1); }
  const client = new pg.Client({ connectionString: url.replace(/([?&])sslmode=[^&]*(&|$)/, '$1').replace(/[?&]$/, ''), ssl: { ca, rejectUnauthorized: true }, connectionTimeoutMillis: 15000, application_name: 'invest-strategist' });
  client.on('error', () => {});
  try { await client.connect(); } catch (e) { console.log('::warning::Database unreachable (' + category(e) + '): skipped this run.'); return; }
  try { await run({ db: client, cal, run: process.env.INV_RUN || process.argv[2] || undefined, log: (m) => console.log(m) }); }
  catch (e) { console.log('::warning::The brief stopped early (' + (e && e.code ? 'database ' + String(e.code).replace(/[^A-Z0-9]/g, '') : e && /forbidden/.test(e.message) ? 'wording check' : category(e)) + '): nothing written.'); }
  finally { await client.end().catch(() => {}); }
})();
