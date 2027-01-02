import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createLeague } from '../src/league.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createVenues } from '../src/venues.js';
import { createSignups } from '../src/signups.js';
import { createSettings } from '../src/settings.js';
import { createBoard } from '../src/board.js';
import { createApi } from '../src/api.js';
import { importLeague } from '../src/db/import-league.js';

const T = Date.UTC(2027, 1, 5, 20);
const HOUR = 3600_000;
let db, venues, board, league, hub, clock = T;

before(async () => {
  db = await freshDb();
  await importLeague(db, {
    league: { name: 'Flickball League', short: 'FBL', currentSeason: 1, starCap: 10 },
    teams: { DCP: { name: 'DC Phantoms', primary: '#6A2BE0' }, NYH: { name: 'New York Hammers' }, TOR: { name: 'Toronto' } },
    seasons: [{ n: 1, name: 'Season 1' }], rosters: { 1: {} },
  }, { log: () => {} });
  league = createLeague(db, { resolveNames: null });
  const linking = createLinking(db);
  const office = createOffice(db, league, linking);
  const now = () => clock;
  venues = createVenues({ db, league, now });
  board = createBoard({ db, league, venues, signups: createSignups({ db }), weeks: { hidden: async () => [{ week: 2, games: [], at: T + 50 * HOUR }] }, now });
  hub = createHub({ db, league, office, linking, venues });
  const g = (id, home, away, at, status = 'scheduled') => ({ id, season: 1, week: 1, home, away, status, starts_at: at, updated_at: T });
  await db('games').insert([
    g('old', 'DCP', 'TOR', T - 4 * HOUR), g('late', 'DCP', 'NYH', T - HOUR), g('later', 'DCP', 'NYH', T + 2 * HOUR),
    g('far', 'TOR', 'NYH', T + 48 * HOUR), g('secret', 'TOR', 'DCP', T + 72 * HOUR, 'planned'),
  ]);
});
after(() => db.destroy());

const look = () => { clock += 6000; return board(); };
const beat = (job, game, more = {}) => venues.beat({ job, kind: 'arena', place: '81668714713302', max: 40, players: [{ id: '5', name: 'Hank' }], game, ...more });

test('coming games in order, without old, played or hidden ones', async () => {
  const b = await look();
  assert.deepEqual(b.games.map((g) => g.id), ['late', 'later', 'far']);
  assert.equal(b.games[0].home.color, '#6A2BE0');
  assert.deepEqual([b.games[0].live, b.games[0].arena, b.games[0].homeScore], [false, null, null]);
  assert.deepEqual(b.season, { name: 'Season 1', started: true });
  assert.equal(b.nextRelease.week, 2);
});

test('an arena that says which game it hosts is used for that game, whatever the sides', async () => {
  await beat('a1', { live: true, home: 'New York Hammers', away: 'DC Phantoms', homeScore: 5, awayScore: 2, clock: '1st half', scheduleId: 'later' });
  const b = await look();
  const later = b.games.find((g) => g.id === 'later');
  assert.deepEqual([later.arena.job, later.live, later.homeScore, later.awayScore, later.clock], ['a1', true, 2, 5, '1st half']);
  assert.equal(b.games.find((g) => g.id === 'late').arena, null);
  assert.equal(later.opensAt, later.at - HOUR);
  assert.equal(b.arenas[0].gameId, 'later');
  assert.ok(!JSON.stringify(b).includes('Hank'));
});

test('without an ID the two teams decide, but not for a scrimmage or a game days away', async () => {
  await beat('a1', { live: false, home: 'DC Phantoms', away: 'New York Hammers' });
  await beat('a2', { live: true, home: 'Toronto', away: 'New York Hammers' });
  let b = await look();
  assert.deepEqual(b.games.map((g) => g.arena?.job ?? null), ['a1', null, null]);
  assert.equal(b.arenas.find((a) => a.job === 'a2').gameId, null);
  await beat('a1', { live: true, scrimmage: true, home: 'DC Phantoms', away: 'New York Hammers' });
  b = await look();
  assert.deepEqual(b.games.map((g) => g.arena?.job ?? null), [null, null, null]);
});

test('a test season shows no games or teams, and open arenas still', async () => {
  await db('seasons').update({ is_test: true });
  await beat('a1', { live: true, home: 'DC Phantoms', away: 'New York Hammers' });
  const b = await look();
  assert.deepEqual([b.games, b.season.started, b.nextRelease], [[], false, null]);
  assert.equal(b.arenas.length, 2);
  assert.ok(!JSON.stringify(b).includes('Phantoms'));
  await db('seasons').update({ is_test: false });
});

test("two games at once each have their own server, without its job ID, and the hub doesn't list them", async () => {
  await beat('a1', { live: true, home: 'DC Phantoms', away: 'New York Hammers', homeScore: 1, scheduleId: 'late', reserved: true });
  await beat('a2', { live: true, home: 'DC Phantoms', away: 'New York Hammers', homeScore: 4, scheduleId: 'later', reserved: true });
  const b = await look();
  assert.deepEqual(b.games.slice(0, 2).map((g) => [g.id, g.homeScore, g.arena]), [['late', 1, { job: null, online: 1, max: 40 }], ['later', 4, { job: null, online: 1, max: 40 }]]);
  assert.deepEqual(b.arenas.map((a) => a.job), [null, null]);
  assert.deepEqual((await venues.view('5')).arenas, []);
});

test('a live game nobody plays any more goes away, and one that is hosted or still updated stays', async () => {
  const live = (id, updated_at) => ({ id, season: 1, week: 1, home: 'TOR', away: 'DCP', status: 'live', starts_at: clock - 120 * HOUR, updated_at });
  await db('games').insert([...Array.from({ length: 25 }, (_, i) => live(`crash${i}`, clock - 119 * HOUR)), live('hosted', clock - 119 * HOUR), live('fresh', clock - HOUR)]);
  await beat('a3', { live: true, home: 'Toronto', away: 'DC Phantoms', scheduleId: 'hosted' });
  assert.deepEqual((await look()).games.map((g) => g.id), ['fresh', 'hosted', 'late', 'later', 'far']);
  await db('games').where({ status: 'live' }).del();
});

test('staff can change when games open', async () => {
  await createSettings(db).set('arena_games', { openMinutes: 15 });
  const g = (await look()).games[0];
  assert.equal(g.at - g.opensAt, HOUR / 4);
});

test('GET /public/board needs no key', async () => {
  const app = createApi({ linking: createLinking(db), league, hub, gameApiKey: 'k'.repeat(30), logger: { error() {} } });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const r = await fetch(`http://127.0.0.1:${server.address().port}/public/board`);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray((await r.json()).arenas));
  server.closeAllConnections();
  server.close();
});
