import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createLeague } from '../src/league.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createApi } from '../src/api.js';
import { createArenaGames, openMinutes, setOpenMinutes } from '../src/arena-games.js';
import { createSettings } from '../src/settings.js';
import { importLeague } from '../src/db/import-league.js';
import { handleSchedule } from '../src/bot/office-bot.js';
import { readGameReport } from '../src/game-report.js';

const KEY = 'test-key-0123456789abcdefghijkl';
const PLACE = '81668714713302';
const MIN = 60_000;
const START = Date.UTC(2027, 0, 10, 23);
const TIP = START + 120 * MIN; // both games are at the same time
let server, base, db, league, office, settings, one, two, clock;
const moved = [];

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 1, starCap: 20 },
  teams: { DCP: { name: 'DC Phantoms', primary: '#6A2BE0' }, NYH: { name: 'New York Hammers', primary: '#FF0000' }, EDM: { name: 'Edmonton Elders', primary: '#00FF00' }, KYO: { name: 'Kyoto', primary: '#0000FF' } },
  seasons: [{ n: 0, name: 'Test Season 0', test: true }, { n: 1, name: 'Season 1' }],
  rosters: { 0: {}, 1: {} },
};

before(async () => {
  clock = START;
  db = await freshDb();
  await importLeague(db, seed, { log: () => {} });
  const linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking, { now: () => clock });
  settings = createSettings(db);
  office.events.on('schedule', (e) => moved.push(e));
  const link = async (rid, name, did) => {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: did, discordUsername: name.toLowerCase(), code });
  };
  await link('500', 'Dana', '10000000000000500');
  await link('501', 'DanaAlt', '10000000000000500');
  await office.setOwner({ team: 'DCP', robloxUserId: '100' });
  await office.setOwner({ team: 'NYH', robloxUserId: '200' });
  await league.sign({ player: 'Dana', robloxUserId: '500', team: 'DCP', stars: 3, by: 'test' });
  await league.sign({ player: 'Hank', robloxUserId: '400', team: 'NYH', stars: 3, role: 'HC', by: 'test' });
  one = (await office.scheduleGame({ home: 'DCP', away: 'NYH', startsAt: TIP, actor: { staff: true } })).id;
  two = (await office.scheduleGame({ home: 'EDM', away: 'KYO', startsAt: TIP, actor: { staff: true } })).id;
  const arenaGames = createArenaGames({ db, league, office, settings, now: () => clock, aliases: { 'edmonton eiders': 'EDM' } });
  const app = createApi({ linking, league, hub: createHub({ db, league, office, linking, arenaGames }), gameApiKey: KEY, logger: console });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const post = async (what, body = {}, key = KEY) => {
  const r = await fetch(`${base}/v1/arena/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': key }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const enter = (gameId, more = {}) => post('enter', { gameId, place: PLACE, ...more });
const time = (user, action, more = {}) => post('time', { user, gameId: one, action, ...more });
const startsAt = async (id) => Number((await db('games').where({ id }).first()).starts_at);

test('the game key is required', async () => assert.equal((await post('games', {}, 'wrong')).status, 401));

test('the list has the games to play, with the arena names of the teams and the season', async () => {
  await db('games').insert({ id: 'secret', season: 1, home: 'DCP', away: 'KYO', status: 'planned', starts_at: TIP + 24 * 60 * MIN, home_score: 0, away_score: 0, updated_at: 0 });
  const r = await post('games');
  assert.deepEqual(r.games.map((g) => g.id).sort(), [one, two].sort());
  assert.equal(r.season.label, 'Season 1');
  assert.equal(r.games[0].opensAt, TIP - 60 * MIN);
  assert.deepEqual(r.games.find((g) => g.id === two).home.names, ['edmonton elders', 'edmonton eiders']);
  assert.equal((await post('game', { gameId: 'secret' })).status, 404);
});

test('a game comes with its people: the owner first, also when they are not on the roster, and alts', async () => {
  const { game } = await post('game', { gameId: one });
  assert.deepEqual(game.home.people.map((p) => [p.id, p.rank, p.alts]), [['100', 1, []], ['500', 4, ['501']]]);
  assert.deepEqual(game.away.people.map((p) => [p.id, p.rank]), [['200', 1], ['400', 2]]);
  assert.equal(game.move, null);
  assert.equal(game.over, false);
});

test('join opens an hour before, and staff can change that in Discord', async () => {
  const early = await enter(one);
  assert.equal(early.status, 409);
  assert.match(early.message, /opens in 1 hour/);
  assert.equal((await enter(one, { staff: true })).status, 200);
  const said = [];
  const press = (staff) => handleSchedule({ options: { getSubcommand: () => 'join-opens', getInteger: () => 120 }, user: { id: '1' }, member: { permissions: { has: () => staff }, roles: { cache: [] } }, reply: (m) => said.push(m.content) }, { office, league, settings });
  await press(false);
  assert.equal(await openMinutes(settings), 60);
  await press(true);
  assert.equal(await openMinutes(settings), 120);
  assert.match(said[1], /120 minutes/);
  assert.equal((await enter(one)).status, 200);
  await setOpenMinutes(settings, 60);
});

test('two games at the same time get two servers, and everybody for one game gets the same one', async () => {
  clock = TIP - 30 * MIN;
  const all = await Promise.all([...Array(8)].map((_, i) => enter(i % 2 ? one : two)));
  const ids = (k) => new Set(all.filter((_, i) => i % 2 === k).map((r) => r.serverId));
  assert.equal(ids(0).size, 1);
  assert.equal(ids(1).size, 1);
  assert.notEqual([...ids(0)][0], [...ids(1)][0]);
  assert.match(all[0].serverId, /^[0-9a-f-]{36}$/);
  assert.notEqual((await enter(one, { place: '5' })).serverId, all[1].serverId);
  assert.equal((await enter(one, { place: 'x' })).status, 400);
  // Each server finds its own game again by its ID.
  assert.equal((await post('claim', { psid: all[1].serverId })).game.id, one);
  assert.equal((await post('claim', { psid: all[0].serverId })).game.id, two);
  assert.equal((await post('claim', { psid: 'made-up' })).status, 404);
});

test('one team asks for a delay, the other accepts, and the schedule moves', async () => {
  assert.equal((await time('500', 'delay', { minutes: 10 })).status, 403, 'a player');
  assert.equal((await time('100', 'delay', { minutes: 7 })).status, 400);
  const asked = await time('100', 'delay', { minutes: 10 });
  assert.equal(asked.status, 200);
  assert.deepEqual([asked.game.move.by, asked.game.move.to, asked.game.move.at], ['DCP', 'NYH', TIP + 10 * MIN]);
  assert.equal(await startsAt(one), TIP);
  assert.equal((await time('100', 'accept', { offerId: asked.game.move.id })).status, 403, 'their own request');
  const yes = await time('400', 'accept', { offerId: asked.game.move.id });
  assert.equal(yes.game.at, TIP + 10 * MIN);
  assert.equal(yes.game.move, null);
  assert.equal(moved.at(-1).action, 'moved');
  assert.equal(await startsAt(two), TIP, 'the other game stays');
});

test('both owners pressing the same delay agree on it, and a request can be declined or taken back', async () => {
  await time('100', 'delay', { minutes: 5 });
  const both = await time('200', 'delay', { minutes: 5 });
  assert.equal(both.game.at, TIP + 15 * MIN);
  const no = await time('200', 'postpone');
  assert.equal((await time('100', 'decline', { offerId: no.game.move.id })).game.move, null);
  const back = await time('200', 'postpone');
  assert.equal((await time('200', 'withdraw', { offerId: back.game.move.id })).game.move, null);
  assert.equal(await startsAt(one), TIP + 15 * MIN);
});

test('a late game is delayed from now', async () => {
  clock = TIP + 20 * MIN + 1;
  const r = await time('100', 'delay', { minutes: 10 });
  assert.equal(r.game.move.at, TIP + 31 * MIN);
  await time('200', 'accept', { offerId: r.game.move.id });
  assert.equal(await startsAt(one), TIP + 31 * MIN);
});

test('staff decide alone, except for their own team, where they can answer as staff', async () => {
  const own = await time('100', 'delay', { minutes: 5, staff: true });
  assert.equal(own.game.move.by, 'DCP');
  assert.equal((await time('100', 'accept', { staff: true, offerId: own.game.move.id })).game.at, TIP + 36 * MIN);
  assert.equal((await time('999', 'postpone', { staff: true })).game.status, 'postponed');
  assert.match((await enter(one)).message, /postponed/);
});

test('a game that has been played is over', async () => {
  await db('games').insert({ id: 'played', season: 1, home: 'EDM', away: 'KYO', status: 'final', schedule_id: two, starts_at: TIP, home_score: 1, away_score: 0, updated_at: 0 });
  assert.equal((await enter(two, { staff: true })).error, 'game_final');
  assert.deepEqual((await post('games')).games, []);
  assert.equal((await post('game', { gameId: two })).game.over, true);
});

test('with the real history, "Season 1" is number 31, and its games are filed there and match the schedule', async () => {
  const real = await freshDb();
  try {
    await importLeague(real, JSON.parse(readFileSync(new URL('../seed/league.json', import.meta.url), 'utf8')), { log: () => {} });
    const lg = createLeague(real, { resolveNames: null });
    const off = createOffice(real, lg, createLinking(real));
    await lg.startSeason({ name: 'Season 1' });
    const { number } = await lg.currentSeason();
    assert.equal(number, 31);
    const arena = createArenaGames({ db: real, league: lg, office: off, settings: createSettings(real) });
    const pairs = [['PHI', 'TOR', 'Season 1'], ['PHX', 'NOR', '1']];
    for (const [i, [home, away, label]] of pairs.entries()) {
      const at = Date.now() + (i + 1) * 60 * MIN;
      const planned = await off.scheduleGame({ home, away, startsAt: at, actor: { staff: true } });
      const { season } = await arena.list();
      assert.equal(season.label, 'Season 1');
      const name = async (c) => (await lg.getTeam(c)).name;
      const team = async (c, score) => ({ name: await name(c), score });
      const report = readGameReport({ gameId: `20270110-20000${i}-abcdef`, season: label, home: await team(home, 5), away: await team(away, 3), winner: await name(home), players: [] });
      const saved = await lg.ingestResult({ ...report, postedAt: at }, { season: number, seasonName: report.seasonLabel, source: 'game' });
      assert.equal(saved.season, 31, label);
      assert.equal((await real('games').where({ id: saved.id }).first()).schedule_id, planned.id, label);
      assert.equal((await arena.game(planned.id)).game.over, true);
    }
  } finally {
    await real.destroy();
  }
});
