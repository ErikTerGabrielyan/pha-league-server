import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';

let db, league, clock;

beforeEach(async () => {
  db = await freshDb();
  clock = Date.UTC(2026, 11, 12, 18, 0, 0);
  league = createLeague(db, { now: () => clock++ });
  await db('seasons').insert({ number: 30, name: 'Season 30', is_current: true, team_star_cap: 25 });
  for (const [code, name, primary] of [['PHI', 'Philadelphia Phantoms', '#1E1E1E'], ['NYK', 'New York Knights', '#2D2D2D']]) {
    await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, primary_color: primary, active: true });
  }
  const add = (team, name, stars, role = 'P') =>
    db('roster').insert({ season: 30, team, player_name: name, player_key: name.toLowerCase(), stars, role, joined_at: 1 });
  await add('PHI', 'bobe_rt', 5, 'HC');
  await add('PHI', 'GoatedErik', 5);
  await add('PHI', 'plunga', 3);
  await add('NYK', 'EliteJdawgg', 5, 'HC');
  await add('NYK', 'lill4rd', 4.5);
});
afterEach(() => db.destroy());

test('sign adds to the roster, logs a transaction and shows on the website feed', async () => {
  const r = await league.sign({ player: 'NewGuy', team: 'phi', stars: 2, by: 'discord:1' });
  assert.equal(r.capUsed, 15);
  const live = await league.publicLive();
  assert.equal(live.transactions[0].type, 'SIGN');
  assert.equal(live.transactions[0].player, 'NewGuy');
  assert.equal(live.transactions[0].to, 'PHI');
  assert.match(live.transactions[0].note, /2★/);
  assert.ok(live.rosters.PHI.some((p) => p.name === 'NewGuy' && p.stars === 2 && p.role === 'P'));
  const lg = await league.publicLeague();
  assert.ok(lg.rosters[30].PHI.some((p) => p.name === 'NewGuy'));
  assert.equal(lg.league.starCap, 25);
});

test('cannot sign someone already on a team, or without a rating', async () => {
  await assert.rejects(league.sign({ player: 'lill4rd', team: 'PHI', stars: 1 }), { code: 'on_team' });
  await assert.rejects(league.sign({ player: 'Nobody', team: 'PHI' }), { code: 'need_stars' });
  await assert.rejects(league.sign({ player: 'Nobody', team: 'ZZZ', stars: 1 }), { code: 'no_team' });
  await assert.rejects(league.sign({ player: 'Nobody', team: 'PHI', stars: 1.3 }), { code: 'bad_stars' });
});

test('the star cap is enforced unless overridden', async () => {
  await league.sign({ player: 'A_one', team: 'PHI', stars: 5 });
  await league.sign({ player: 'B_two', team: 'PHI', stars: 5 }); // 23
  await assert.rejects(league.sign({ player: 'C_three', team: 'PHI', stars: 3 }), { code: 'over_cap' });
  const r = await league.sign({ player: 'C_three', team: 'PHI', stars: 3, override: true });
  assert.equal(r.capUsed, 26);
  assert.match(r.transaction.note, /override/);
});

test('release frees the player; re-signing reuses their rating', async () => {
  const r = await league.release({ player: 'PLUNGA', by: 'discord:1' });
  assert.equal(r.transaction.type, 'RELEASE');
  assert.equal(r.transaction.from_team, 'PHI');
  assert.equal((await league.activeRoster(30, 'PHI')).length, 2);
  const s = await league.sign({ player: 'plunga', team: 'NYK' });
  assert.equal(s.stars, 3);
  await assert.rejects(league.release({ player: 'ghost' }), { code: 'not_on_team' });
});

test('coaches are hired and fired', async () => {
  const h = await league.sign({ player: 'CoachK', team: 'NYK', stars: 1, role: 'AHC' });
  assert.equal(h.transaction.type, 'HIRE');
  const f = await league.release({ player: 'CoachK' });
  assert.equal(f.transaction.type, 'FIRE');
});

test('trades swap players and check the cap on both sides', async () => {
  const r = await league.trade({ moves: [{ player: 'plunga', to: 'NYK' }, { player: 'lill4rd', to: 'PHI' }], by: 'discord:1' });
  assert.equal(r.transactions.length, 2);
  assert.deepEqual(r.capAfter, { PHI: 14.5, NYK: 8 });
  const phi = (await league.activeRoster(30, 'PHI')).map((p) => p.name);
  assert.ok(phi.includes('lill4rd') && !phi.includes('plunga'));
  const live = await league.publicLive();
  assert.equal(live.transactions.filter((t) => t.type === 'TRADE').length, 2);
  await league.sign({ player: 'Big_one', team: 'NYK', stars: 5 });
  await league.sign({ player: 'Big_two', team: 'NYK', stars: 5 });
  await league.sign({ player: 'Big_three', team: 'NYK', stars: 5 }); // NYK 23
  await assert.rejects(league.trade({ moves: [{ player: 'GoatedErik', to: 'NYK' }] }), { code: 'over_cap' });
});

test('official games feed the live page and add onto standings and player totals', async () => {
  await db('league_archive').insert({
    key: 'league',
    updated_at: 1,
    json: JSON.stringify({
      league: { name: 'Flickball League', short: 'FBL', currentSeason: 30, starCap: 25 },
      teams: { PHI: { name: 'Old', jerseys: { home: 'x.webp' } } },
      seasons: [{ n: 30, standings: [{ team: 'PHI', w: 3, l: 1, conf: null, gb: '-', pf: 20, pa: 10, pd: 10 }], teams: ['PHI'] }],
      players: [{ name: 'GoatedErik', f: [{ s: 30, t: 'PHI', pts: 10, ast: 5, tka: 1, int: 1, min: 40, gp: 2 }], gk: [] }],
      awards: {}, champions: [], hof: [], rosters: {}, draft: {}, transactions: [], avatars: {},
    }),
  });
  const g = await league.startGame({ id: 'S30W6G1', season: 30, week: 6, home: 'PHI', away: 'NYK', venue: 'FBL Server 1' });
  await league.updateLive(g.id, { homeScore: 1, awayScore: 0, period: 1, clock: 300 });
  let live = await league.publicLive();
  assert.equal(live.games[0].status, 'live');
  assert.deepEqual(live.games[0].score, { PHI: 1, NYK: 0 });
  await league.finishGame(g.id, {
    homeScore: 4,
    awayScore: 2,
    players: [
      { name: 'GoatedErik', team: 'PHI', pos: 'F', min: 20, pts: 3, ast: 1, sm: 3, sa: 5, tka: 2, int: 0, to: 1 },
      { name: 'EliteJdawgg', team: 'NYK', pos: 'GK', min: 20, sv: 9, ga: 4, ast: 0, int: 1, to: 0 },
    ],
  });
  live = await league.publicLive();
  assert.equal(live.games[0].status, 'final');
  assert.equal(live.games[0].box.PHI[0].pts, 3);
  assert.equal(live.games[0].box.NYK[0].sv, 9);
  assert.equal(live.games[0].date, '2026-12-12');
  const lg = await league.publicLeague();
  const st = lg.seasons.find((s) => s.n === 30).standings;
  assert.deepEqual(st.find((r) => r.team === 'PHI'), { team: 'PHI', w: 4, l: 1, conf: null, gb: '-', pf: 24, pa: 12, pd: 12 });
  assert.equal(st.find((r) => r.team === 'NYK').l, 1);
  const erik = lg.players.find((p) => p.name === 'GoatedErik').f.find((x) => x.s === 30);
  assert.equal(erik.pts, 13);
  assert.equal(erik.gp, 3);
  const gk = lg.players.find((p) => p.name === 'EliteJdawgg').gk[0];
  assert.deepEqual([gk.sv, gk.ga, gk.l, gk.gp], [9, 4, 1, 1]);
  assert.equal(lg.teams.PHI.name, 'Philadelphia Phantoms');
  assert.equal(lg.teams.PHI.jerseys.home, 'x.webp');
  await assert.rejects(league.updateLive(g.id, { homeScore: 9 }), { code: 'game_final' });
});

test('the real seed imports, and /public/league passes the history keys through unchanged', async () => {
  const fs = await import('node:fs');
  const { importLeague } = await import('../src/db/import-league.js');
  const data = JSON.parse(fs.readFileSync(new URL('../seed/league.json', import.meta.url), 'utf8'));
  await importLeague(db, data, { force: true, log: () => {} });
  const lg = await league.publicLeague();
  for (const k of ['records', 'allstars', 'champRosters', 'avatars', 'hof', 'awards', 'champions']) {
    if (k in data) assert.deepEqual(lg[k], data[k], k);
  }
  assert.equal(lg.league.historyFrom, data.league.historyFrom);
  assert.equal(lg.seasons.length, data.seasons.length);
  for (const [code, t] of Object.entries(data.teams)) if (t.hx) {
    assert.equal(lg.teams[code].hx, true);
    const row = await db('teams').where({ code }).first();
    assert.ok(!row.active);
  }
});

test('a new season becomes current, shows on the feeds, and survives a re-import of the seed', async () => {
  const { importLeague } = await import('../src/db/import-league.js');
  await importLeague(db, { league: { currentSeason: 30, starCap: 25 }, teams: {}, seasons: [{ n: 30, standings: [] }] }, { log: () => {} });
  assert.equal(await league.nextSeasonNumber(), 31);
  const r = await league.startSeason({ name: 'Test Season', copyRostersFrom: 30 });
  assert.equal(r.number, 31);
  assert.equal(r.copied, 5);
  assert.equal((await league.currentSeason()).number, 31);
  assert.equal(await league.nextSeasonNumber(), 32);
  await importLeague(db, { league: { currentSeason: 30, starCap: 25 }, teams: {}, seasons: [{ n: 30, standings: [] }] }, { log: () => {} });
  assert.equal((await league.currentSeason()).number, 31);
  const lg = await league.publicLeague();
  assert.equal(lg.league.currentSeason, 31);
  assert.equal(lg.league.currentSeasonName, 'Test Season');
  assert.ok(lg.seasons.some((s) => s.n === 31 && s.name === 'Test Season'));
  assert.equal(lg.rosters[31].PHI.length, 3);
  const live = await league.publicLive();
  assert.equal(live.season, 31);
});

test('season 0 as a test season: imported from the seed, flagged, and its games are the live ones', async () => {
  const { importLeague } = await import('../src/db/import-league.js');
  const seed = {
    league: { currentSeason: 0, starCap: 25 },
    teams: {},
    seasons: [{ n: 30, standings: [] }, { n: 0, name: 'FBL Test Season 0', short: 'TS0', test: true, standings: [], teams: [] }],
    rosters: { 0: { PHI: [{ name: 'GoatedErik', stars: 5 }] } },
  };
  await importLeague(db, seed, { force: true, log: () => {} });
  assert.equal((await league.currentSeason()).number, 0);
  // Re-import (e.g. a changed seed on start) keeps season 0 current.
  await importLeague(db, seed, { log: () => {} });
  assert.equal((await league.currentSeason()).number, 0);
  const g = await league.startGame({ id: 'ts0-g1', home: 'PHI', away: 'NYK' });
  await league.finishGame(g.id, { homeScore: 12, awayScore: 9, players: [] });
  const lg = await league.publicLeague();
  assert.equal(lg.league.currentSeason, 0);
  assert.equal(lg.league.currentSeasonName, 'FBL Test Season 0');
  const s0 = lg.seasons.find((s) => s.n === 0);
  assert.equal(s0.short, 'TS0');
  assert.equal(s0.test, true);
  assert.equal(s0.standings.find((r) => r.team === 'PHI').w, 1);
  const live = await league.publicLive();
  assert.equal(live.season, 0);
  assert.ok(live.games.some((x) => x.id === 'ts0-g1'));
});

test('the real seed files load FBL Test Season 0 with its games and transactions', async () => {
  const fs = await import('node:fs');
  const { importLeague } = await import('../src/db/import-league.js');
  const read = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
  const data = read('league.json');
  const live = read('live.json');
  await importLeague(db, data, { force: true, live, log: () => {} });
  await importLeague(db, data, { live, log: () => {} }); // a second start changes nothing
  const feed = await league.publicLive();
  assert.equal(feed.season, 0);
  assert.equal(feed.games.length, live.games.length);
  const g = live.games[0];
  const mine = feed.games.find((x) => x.id === g.id);
  assert.equal(mine.home, g.home);
  assert.equal(mine.away, g.away);
  assert.deepEqual(mine.score, g.score);
  assert.equal(feed.transactions.filter((t) => t.season === 0).length, live.transactions.length);
  const lg = await league.publicLeague();
  assert.equal(lg.league.currentSeasonName, 'FBL Test Season 0');
  assert.ok(lg.rosters[0].KYO.length > 0);
  assert.ok(lg.rosters[0].PHI.some((p) => p.role === 'OWN'));
});
