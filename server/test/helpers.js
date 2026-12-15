process.env.ROBLOX_LOOKUP = 'off'; // tests never call Roblox; ones that need names pass their own resolver
import { openDb } from '../src/db/index.js';

// SQLite in memory by default. Set TEST_DATABASE_URL to run the same tests against Postgres.
export async function freshDb() {
  const db = await openDb({ databaseUrl: process.env.TEST_DATABASE_URL || '', sqliteFile: ':memory:' });
  if (process.env.TEST_DATABASE_URL) {
    await db.raw('truncate roster, transactions, stat_lines, games, stories, league_archive, players, teams, seasons, audit_log, link_attempts, link_codes, account_links restart identity cascade');
  }
  return db;
}
