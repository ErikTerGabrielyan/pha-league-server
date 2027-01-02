// A small league with a clock the test can move, for play-picks.test.js and play-fantasy.test.js.
import { after } from 'node:test';
import { freshDb } from './helpers.js';
import { migratePlay } from '../src/db/play-schema.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createPlay } from '../src/play/index.js';

export const HOUR = 3600_000;
export const DAY = 24 * HOUR;
export const MON = Date.UTC(2027, 1, 1, 5); // Monday 1 February 2027, midnight Eastern
export const CODES = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF'];
const NAME = { AAA: 'Alpha Aces', BBB: 'Bravo Bears', CCC: 'Coast Comets', DDD: 'Delta Dogs', EEE: 'Echo Eagles', FFF: 'Forest Foxes' };

const open = [];
after(() => Promise.all(open.map((db) => db.destroy()))); // also after a failed test, or the run never ends

export async function world({ start = MON } = {}) {
  const clock = { now: start };
  const now = () => clock.now;
  const db = await freshDb();
  open.push(db);
  await migratePlay(db);
  for (const t of ['play_people', 'play_picks', 'play_leagues', 'play_managers', 'play_roster', 'play_lineups', 'play_trades']) await db(t).del();
  await db('bot_settings').where({ key: 'play' }).del(); // on Postgres the tests share one database
  await importLeague(db, {
    league: { name: 'Flickball League', short: 'FBL', currentSeason: 31, starCap: 99 },
    teams: Object.fromEntries(CODES.map((c) => [c, { name: NAME[c], primary: '#123456' }])),
    seasons: [{ n: 31, name: 'Season 1' }],
    rosters: { 31: {} },
  }, { log: () => {} });
  const linking = createLinking(db, { now });
  const league = createLeague(db, { resolveNames: null, now, leagueTeamsOnly: true, teamAliases: {} });
  const office = createOffice(db, league, linking, { now });
  const play = createPlay({ db, league, linking, random: () => 0.999, now }); // 0.999: nobody is shuffled
  const link = async (id, discord = `1000000000000${id.padStart(4, '0')}`) => {
    const { code } = await linking.issueCode({ robloxUserId: id, robloxUsername: `User${id}` });
    await linking.redeemCode({ discordUserId: discord, discordUsername: `user${id}`, code });
  };
  const schedule = async (home, away, at) => (await office.scheduleGame({ home, away, startsAt: at, actor: { staff: true } })).id;
  let count = 0;
  /** box: { AAA: [{ name, id, pts, ... }], BBB: [...] } */
  const result = async ({ home, away, score, box = {}, at = clock.now, gameId = `G${++count}`, decided = null }) => {
    const line = (p) => ({ min: 10, pts: 0, ast: 0, sm: 0, sa: p.pts ? 1 : 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0, ...p });
    return league.ingestResult({ gameId, teams: [NAME[away], NAME[home]], score: { [NAME[home]]: score[0], [NAME[away]]: score[1] }, postedAt: at, seasonLabel: 'Season 1', decided: decided && (NAME[decided] ?? decided), box: Object.fromEntries([home, away].map((c) => [NAME[c], { players: (box[c] ?? []).map(line) }])) }, { source: 'game' });
  };
  return { clock, db, linking, league, office, play, link, schedule, result, act: (user, action, rest = {}) => play.act({ user, action, ...rest }) };
}
