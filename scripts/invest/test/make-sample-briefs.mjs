// Writes assets/invest-sample-briefs.js: the fake-mode (invest.html?fake=1) briefs, made by the real job (strategist-core.js)
// from seeded, made-up bars. Run when the rules change:  node scripts/invest/test/make-sample-briefs.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { ROOT, makeDb, seedStrategist, NOW } from './pglite-db.mjs';
const require = createRequire(import.meta.url), core = require(path.join(ROOT, 'scripts', 'invest', 'strategist-core.js'));
const cal = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const { pg, db } = await makeDb(); await seedStrategist(pg);
await core.run({ db, cal, now: NOW });
const rows = (await pg.query(`select market, kind, session_date::text as session_date, run, title, payload, created_at from public.inv_briefs order by kind, market`)).rows;
const out = rows.map((r, i) => ({ id: 'sample-' + (i + 1), market: r.market, kind: r.kind, session_date: r.session_date, run: r.run, title: r.title, payload: r.payload, source: 'facts-code', minutesAgo: 5 + i }));
fs.writeFileSync(path.join(ROOT, 'assets', 'invest-sample-briefs.js'), '/* Fake-mode briefs (invest.html?fake=1): made by scripts/invest/strategist-core.js from seeded, MADE-UP bars by\n   scripts/invest/test/make-sample-briefs.mjs. SAMPLE only: not the owner\'s data, not a live analysis. */\nwindow.INVEST_SAMPLE_BRIEFS = ' + JSON.stringify(out) + ';\n');
console.log('sample rows', out.length, out.map((r) => r.kind + ':' + r.market).join(' '));
