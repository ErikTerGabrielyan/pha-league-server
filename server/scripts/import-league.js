// Loads the website's league.json (seasons 1-30 from the spreadsheet) into the league server's database:
// teams, the current season's rosters and star cap, past transactions, and the full history for /public/league.
//
// Usage:  node scripts/import-league.js [path to league.json] [--force]
// Without a path it uses seed/league.json. --force replaces rosters and transactions that were imported before
// (moves made with the bot are kept).
import fs from 'node:fs';
import { openDb } from '../src/db/index.js';
import { importLeague } from '../src/db/import-league.js';

const file = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? new URL('../seed/league.json', import.meta.url);
const force = process.argv.includes('--force');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const liveFile = new URL('../seed/live.json', import.meta.url);
const live = fs.existsSync(liveFile) ? JSON.parse(fs.readFileSync(liveFile, 'utf8')) : null;
const db = await openDb();
await importLeague(db, data, { force, live });
await db.destroy();
