// Made-up games for the hub's test panel, for when the league has no finished game to show a recap of.
// They live in a small database in memory that is thrown away after the post, so the real recap code can read them
// like any other game and nothing reaches the league's own database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config.js';
import { importLeague } from '../db/import-league.js';
import { openDb } from '../db/index.js';
import { createLeague } from '../league.js';
import { createDesk } from '../media-desk.js';
import { createMedia } from '../media.js';

const HOUR = 3600_000;
const field = (name, pts, ast, sa, tka, int) => ({ name, pos: 'F', min: 20, pts, ast, sm: pts, sa, tka, int, to: 2 });
const keeper = (name, sv, ga) => ({ name, pos: 'GK', min: 20, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv, ga });
// Roblox doesn't allow two underscores in a name, so these are nobody's account.
const winners = (who) => [field(who, 9, 3, 15, 4, 3), field('builderman', 5, 4, 11, 2, 2), keeper('Test_Keeper_1', 11, 10)];
const losers = [field('Roblox', 7, 2, 14, 3, 1), field('Test_Player_2', 3, 3, 9, 1, 2), keeper('Test_Keeper_2', 8, 14)];

/** Runs fn with a media desk whose league is two teams that played each other twice this week. */
export async function withTestGames({ home, away, player, renderer = null, logger }, fn) {
  const db = await openDb({ databaseUrl: '', sqliteFile: ':memory:' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-games-'));
  try {
    const game = (n, at) => {
      const et = new Date(at - 5 * HOUR).toISOString(); // importLeague reads Eastern time
      return { id: `TEST-${n}`, season: 1, status: 'final', date: et.slice(0, 10), time: et.slice(11, 16), home: home.code, away: away.code, score: { [home.code]: 14, [away.code]: 10 }, box: { [home.code]: winners(player), [away.code]: losers } };
    };
    await importLeague(db, {
      league: { name: config.leagueName, short: config.leagueShort, currentSeason: 1, starCap: 25 },
      teams: Object.fromEntries([home, away].map((t) => [t.code, { name: t.name, city: t.city, nick: t.nick, primary: t.primary, secondary: t.secondary }])),
      seasons: [{ n: 1, name: 'Season 1', standings: [] }], rosters: { 1: {} }, players: [], awards: {}, champions: [], hof: [], draft: {}, transactions: [], avatars: {},
    }, { live: { games: [game(1, Date.now() - 50 * HOUR), game(2, Date.now() - HOUR)] }, log() {} });
    const league = createLeague(db, { resolveNames: null });
    const media = createMedia({ db, league, dir, renderer, logger });
    return await fn(createDesk({ db, league, media, logger }));
  } finally {
    await db.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
